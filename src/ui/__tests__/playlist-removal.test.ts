/**
 * @vitest-environment jsdom
 */
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaylistItem, QueueItemId } from '../../types/index.ts';
import { setLanguageMode, t } from '../../i18n/index.ts';
import {
  createPlaylistRemovalController,
  type PlaylistRemovalController,
} from '../playlist-removal.ts';

/** Matches the controller's remote confirmation window. */
const REMOTE_CONFIRMATION_TIMEOUT_MS = 10_000;
/** Matches the controller's in-place exit of the pills. */
const BAR_EXIT_MS = 220;
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';

function item(queueItemId: QueueItemId, title: string): PlaylistItem {
  return {
    queueItemId,
    type: 'file',
    name: `${title}.mp3`,
    title,
    videoId: null,
    playlistId: null,
  };
}

function row(queueItemId: QueueItemId): string {
  return `<li class="playlist-entry" data-queue-item-id="${queueItemId}">
    <button type="button" class="btn-playlist-select" data-queue-item-id="${queueItemId}"></button>
  </li>`;
}

/** A row as the playlist view renders it: the title button and the named minus. */
function rowWithTitle(queueItemId: QueueItemId, title: string): string {
  return `<li class="playlist-entry" data-queue-item-id="${queueItemId}">
    <div class="track-item" data-queue-item-id="${queueItemId}">
      <button type="button" class="track-name" data-action="play" data-queue-item-id="${queueItemId}">${title}</button>
      <button type="button" class="btn-playlist-select" data-action="select"
        data-queue-item-id="${queueItemId}" aria-pressed="false"
        aria-label="${t('playlist.select_track', { title })}"></button>
    </div>
  </li>`;
}

describe('playlist removal controller', () => {
  let controller: PlaylistRemovalController | null = null;

  beforeEach(() => {
    document.body.innerHTML = `<button id="nav-play" class="nav-item" data-tab="play">Play</button>
      <section id="tab-playlist" class="tab-content active">
        <ul id="playlist-ui">${row(A)}${row(B)}</ul>
      </section>`;
    setLanguageMode('en');
  });

  afterEach(() => {
    controller?.destroy();
    controller = null;
  });

  it('keeps each minus named by its track and reports the selection only as pressed', () => {
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    const list = document.getElementById('playlist-ui')!;
    list.innerHTML = rowWithTitle(A, 'Alpha') + rowWithTitle(B, 'Beta');
    controller = createPlaylistRemovalController({
      list,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: vi.fn(),
    });
    const [first, second] = list.querySelectorAll<HTMLButtonElement>('.btn-playlist-select');
    const names = () => [first!, second!].map((button) => button.getAttribute('aria-label'));
    const hints = () => [first!, second!].map((button) => button.getAttribute('title'));
    const fixedNames = [
      t('playlist.select_track', { title: 'Alpha' }),
      t('playlist.select_track', { title: 'Beta' }),
    ];

    // Outside the mode the minus says what a press starts; the name never
    // changes with the state, which only aria-pressed reports.
    expect(names()).toEqual(fixedNames);
    expect(first!.getAttribute('aria-pressed')).toBe('false');
    expect(hints()).toEqual([t('playlist.select_mode_hint'), t('playlist.select_mode_hint')]);

    controller.toggle(A);
    expect(names()).toEqual(fixedNames);
    expect(first!.getAttribute('aria-pressed')).toBe('true');
    expect(second!.getAttribute('aria-pressed')).toBe('false');
    // Inside the mode a press only picks, so no hint is shown on any row.
    expect(hints()).toEqual([null, null]);

    controller.cancel();
    expect(names()).toEqual(fixedNames);
    expect(first!.getAttribute('aria-pressed')).toBe('false');
    expect(hints()).toEqual([t('playlist.select_mode_hint'), t('playlist.select_mode_hint')]);
  });

  it('lets the track title report the selection and leave the tab order only while selecting', () => {
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    const list = document.getElementById('playlist-ui')!;
    list.innerHTML = rowWithTitle(A, 'Alpha') + rowWithTitle(B, 'Beta');
    controller = createPlaylistRemovalController({
      list,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: vi.fn(),
    });
    const titles = [...list.querySelectorAll<HTMLButtonElement>('.track-name')];
    const state = () =>
      titles.map((title) => [title.getAttribute('aria-pressed'), title.getAttribute('tabindex')]);

    expect(state()).toEqual([
      [null, null],
      [null, null],
    ]);

    // A title press picks the row in the mode, so it carries the same state,
    // and keyboard users pass each row once, on its minus.
    controller.toggle(A);
    expect(state()).toEqual([
      ['true', '-1'],
      ['false', '-1'],
    ]);
    controller.toggle(B);
    expect(state()).toEqual([
      ['true', '-1'],
      ['true', '-1'],
    ]);

    controller.cancel();
    expect(state()).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it('announces the count in an always-present status cell and names the bar by the visible count', () => {
    document
      .getElementById('tab-playlist')!
      .insertAdjacentHTML(
        'afterbegin',
        '<div class="tab-header"><span class="tab-title">Playlist</span><div class="playlist-title-area"></div></div>',
      );
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    controller = createPlaylistRemovalController({
      list: document.getElementById('playlist-ui')!,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: vi.fn(),
    });
    const header = document.querySelector<HTMLElement>('.tab-header')!;
    const title = header.querySelector<HTMLElement>('.playlist-selection-title')!;
    const status = header.querySelector<HTMLElement>('.playlist-selection-status')!;
    const bar = document.querySelector<HTMLElement>('.playlist-selection-bar')!;

    // The status cell is in the accessibility tree before the first pick, so
    // a screen reader hears the first count instead of a region appearing.
    expect(status).not.toBeNull();
    expect(status.classList).toContain('sr-only');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-atomic')).toBe('true');
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe('');
    // The visible title is shown and hidden with the mode but never announces.
    expect(title.hasAttribute('aria-live')).toBe(false);
    expect(title.id).toBeTruthy();
    // A linear read meets the count once, in the status cell: the visible
    // title stays out of the tree and still names the bar by reference.
    expect(title.getAttribute('aria-hidden')).toBe('true');
    // The bar is named by the visible count, not by a delete-only label.
    expect(bar.getAttribute('aria-labelledby')).toBe(title.id);
    expect(bar.hasAttribute('aria-label')).toBe(false);

    controller.toggle(A);
    expect(status.textContent).toBe(t('playlist.selected_count', { count: 1 }));
    expect(title.textContent).toBe(t('playlist.selected_count', { count: 1 }));
    expect(bar.hasAttribute('aria-label')).toBe(false);
    controller.toggle(B);
    expect(status.textContent).toBe(t('playlist.selected_count', { count: 2 }));

    controller.cancel();
    expect(status.textContent).toBe('');
    expect(status.hidden).toBe(false);
    expect(status.isConnected).toBe(true);
  });

  it('names the selection bar actions without repeating their names as tooltips', () => {
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    const list = document.getElementById('playlist-ui')!;
    controller = createPlaylistRemovalController({
      list,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: vi.fn(),
      canMove: () => true,
      onMove: vi.fn(),
    });
    controller.toggle(A);

    const actions = [
      ...document.querySelectorAll<HTMLButtonElement>('.playlist-selection-bar button'),
    ];
    expect(actions.map((button) => button.getAttribute('aria-label'))).toEqual([
      t('playlist.move_action'),
      t('common.delete'),
      t('common.cancel'),
    ]);
    expect(actions.filter((button) => button.hasAttribute('title'))).toEqual([]);
  });

  it('moves focus out of a playlist hidden by current-track deletion and never restores it later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let items = [item(A, 'Alpha'), item(B, 'Beta')];
      let visible = true;
      const list = document.getElementById('playlist-ui')!;
      const playTab = document.getElementById('nav-play') as HTMLButtonElement;
      const onDelete = vi.fn((queueItemIds: QueueItemId[]) => {
        items = items.filter((entry) => !queueItemIds.includes(entry.queueItemId));
        visible = false;
        document.getElementById('tab-playlist')?.classList.remove('active');
        controller?.notifyPlaylistHidden(playTab);
      });
      controller = createPlaylistRemovalController({
        list,
        canRemove: () => true,
        isPlaylistVisible: () => visible,
        getItems: () => items,
        onDelete,
        isRemovalLocal: () => true,
      });

      controller.toggle(A);
      const deleteButton = document.querySelector<HTMLButtonElement>(
        '[data-selection-action="delete"]',
      )!;
      deleteButton.focus();
      deleteButton.click();

      expect(onDelete).toHaveBeenCalledWith([A]);
      expect(document.activeElement).toBe(playTab);

      list.innerHTML = row(B);
      controller.afterRender();
      await Promise.resolve();

      expect(document.activeElement).toBe(playTab);
      expect(document.querySelector<HTMLElement>('.playlist-selection-bar')!.hidden).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases playlist follow after visible deletion selection ends', async () => {
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    const list = document.getElementById('playlist-ui')!;
    const onSelectionEnd = vi.fn();
    controller = createPlaylistRemovalController({
      list,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: vi.fn(),
      onSelectionEnd,
    });

    controller.toggle(A);
    controller.cancel();
    expect(onSelectionEnd).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(onSelectionEnd).toHaveBeenCalledOnce();
  });

  function deleteFirstRow(
    extra: Partial<Parameters<typeof createPlaylistRemovalController>[0]> = {},
  ) {
    let items = [item(A, 'Alpha'), item(B, 'Beta')];
    const list = document.getElementById('playlist-ui')!;
    const onDelete = vi.fn();
    const onDeleted = vi.fn();
    const onHiddenChange = vi.fn();
    controller = createPlaylistRemovalController({
      list,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete,
      onDeleted,
      onHiddenChange,
      ...extra,
    });
    controller.toggle(A);
    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
    return {
      list,
      onDelete,
      onDeleted,
      onHiddenChange,
      /** The authoritative snapshot drops the rows. */
      confirm(queueItemIds: QueueItemId[]) {
        items = items.filter((entry) => !queueItemIds.includes(entry.queueItemId));
        controller!.afterRender();
      },
    };
  }

  /** Three rows of the list with a controller that deletes them at once. */
  function threeLocalRows(canRemove: () => boolean = () => true) {
    const C = '00000000-0000-4000-8000-000000000003';
    let items = [item(A, 'Alpha'), item(B, 'Beta'), item(C, 'Gamma')];
    const list = document.getElementById('playlist-ui')!;
    list.innerHTML = row(A) + row(B) + row(C);
    const onDelete = vi.fn((queueItemIds: QueueItemId[]) => {
      items = items.filter((entry) => !queueItemIds.includes(entry.queueItemId));
      list.innerHTML = items.map((entry) => row(entry.queueItemId)).join('');
      controller?.afterRender();
    });
    controller = createPlaylistRemovalController({
      list,
      canRemove,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete,
      isRemovalLocal: () => true,
    });
    const select = (id: string) =>
      list.querySelector<HTMLButtonElement>(`.btn-playlist-select[data-queue-item-id="${id}"]`)!;
    const pressed = () =>
      Array.from(
        list.querySelectorAll<HTMLElement>('.btn-playlist-select[aria-pressed="true"]'),
        (button) => button.dataset.queueItemId,
      );
    return { C, list, onDelete, select, pressed };
  }

  it.each(['cancel', 'delete'])(
    'keeps the view where it is when %s is pressed with a pointer, and shows the focused row to a key',
    (action) => {
      const { select } = threeLocalRows();
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      try {
        const press = (detail: number) => {
          const button = document.querySelector<HTMLButtonElement>(
            `[data-selection-action="${action}"]`,
          )!;
          button.focus();
          focus.mockClear();
          button.dispatchEvent(
            new MouseEvent('click', { bubbles: true, cancelable: true, detail }),
          );
        };
        controller!.toggle(A);
        press(1);
        expect(document.activeElement?.classList).toContain('btn-playlist-select');
        expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);

        controller!.toggle(B);
        press(0);
        expect(document.activeElement?.classList).toContain('btn-playlist-select');
        expect(focus.mock.calls).toEqual([[{ preventScroll: false }]]);

        controller!.toggle((document.activeElement as HTMLElement).dataset.queueItemId!);
        focus.mockClear();
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
        expect(focus.mock.calls.every(([options]) => options?.preventScroll === false)).toBe(true);
        expect(select(A) === null).toBe(action === 'delete');
      } finally {
        focus.mockRestore();
      }
    },
  );

  it('ends the selection with Escape wherever the row was pressed, after a window and a drag', () => {
    const { pressed } = threeLocalRows();
    const field = document.createElement('input');
    document.body.appendChild(field);
    const escape = (target: Element) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event;
    };
    expect(escape(document.body).defaultPrevented).toBe(false);

    // The number, the icon or the space beside the title takes no focus.
    controller!.toggle(A);
    expect(escape(document.body).defaultPrevented).toBe(true);
    expect(pressed()).toEqual([]);

    controller!.toggle(A);
    field.focus();
    expect(escape(field).defaultPrevented).toBe(false);
    field.blur();

    // An open window and a drag each use the key first.
    const wrapper = document.createElement('div');
    wrapper.className = 'video-wrapper fake-fullscreen';
    document.body.appendChild(wrapper);
    expect(escape(document.body).defaultPrevented).toBe(false);
    wrapper.remove();
    document.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    escape(document.body);
    expect(pressed()).toEqual([A]);
  });

  it('deletes the picked tracks with the Delete key, only from the list', () => {
    let canRemove = true;
    const { C, onDelete, select } = threeLocalRows(() => canRemove);
    const field = document.createElement('input');
    document.body.appendChild(field);
    const press = (target: Element, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Delete',
        bubbles: true,
        cancelable: true,
        ...init,
      });
      target.dispatchEvent(event);
      return event;
    };

    // Nothing picked, a field elsewhere, a modifier, a held key: not ours.
    expect(press(document.body).defaultPrevented).toBe(false);
    controller!.toggle(A);
    field.focus();
    expect(press(field).defaultPrevented).toBe(false);
    field.blur();
    press(document.body, { shiftKey: true });
    press(document.body, { repeat: true });
    canRemove = false;
    press(document.body);
    canRemove = true;
    expect(onDelete).not.toHaveBeenCalled();

    controller!.toggle(A);
    if (!controller!.isActive) controller!.toggle(A);
    select(A).focus();
    expect(press(select(A)).defaultPrevented).toBe(true);
    expect(onDelete).toHaveBeenCalledExactlyOnceWith([A]);
    // The focused row left; the next one takes the focus.
    expect(document.activeElement).toBe(select(B));

    controller!.toggle(C);
    (document.activeElement as HTMLElement).blur();
    press(document.body);
    expect(onDelete).toHaveBeenLastCalledWith([C]);
  });

  it('picks every row from the last picked one through a Shift press', () => {
    const { C, pressed } = threeLocalRows();
    controller!.selectThrough(C);
    expect(pressed()).toEqual([C]);
    controller!.selectThrough(A);
    expect(pressed()).toEqual([A, B, C]);
    // The start of the range stays, and a row already picked is not dropped.
    controller!.toggle(A);
    controller!.toggle(A);
    controller!.selectThrough(B);
    expect(pressed()).toEqual([A, B, C]);
  });

  it('keeps the number of picked tracks whole and lets the words around it give way', async () => {
    document
      .getElementById('tab-playlist')!
      .insertAdjacentHTML(
        'afterbegin',
        '<div class="tab-header"><span class="tab-title">Playlist</span><div class="playlist-title-area"></div></div>',
      );
    threeLocalRows();
    controller!.toggle(A);
    controller!.toggle(B);
    const title = document.querySelector<HTMLElement>('.playlist-selection-title')!;
    const toggle = document.querySelector<HTMLElement>('.playlist-selection-toggle')!;
    expect(title.textContent).toBe(t('playlist.selected_count', { count: 2 }));
    expect(
      Array.from(title.querySelectorAll('.playlist-selection-number'), (part) => part.textContent),
    ).toEqual(['2']);
    // The total is a part of its own, so it leaves before the label is cut.
    expect(toggle.textContent).toBe(`${t('playlist.select_all')} (3)`);
    expect(toggle.querySelector('.playlist-selection-toggle-total')?.textContent).toBe(' (3)');

    const stylesheet = await readFile('css/style.css', 'utf8');
    const rule = (selector: string) =>
      stylesheet.split(`\n  ${selector} {\n`).at(-1)!.split('\n  }')[0]!;
    expect(rule('.playlist-selection-title')).toContain('flex: 1 0 auto;');
    expect(rule('.playlist-selection-number')).toContain('flex: none;');
    expect(rule('.playlist-selection-words')).toContain('text-overflow: ellipsis;');
    expect(rule('.playlist-selection-toggle')).toContain('flex: 0 1 auto;');
  });

  it('sends a deletion at once and hides remote rows until the snapshot drops them', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { onDelete, onDeleted, onHiddenChange, confirm } = deleteFirstRow();
      expect(onDelete).toHaveBeenCalledOnce();
      expect(onDelete).toHaveBeenCalledWith([A]);
      expect(controller!.isActive).toBe(false);
      expect(controller!.isHidden(A)).toBe(true);
      expect(controller!.isHidden(B)).toBe(false);
      expect(onHiddenChange).toHaveBeenCalled();
      expect(document.querySelector('[data-selection-action="undo"]')).toBeNull();
      expect(onDeleted).not.toHaveBeenCalled();

      confirm([A]);
      expect(onDeleted).toHaveBeenCalledOnce();
      expect(onDeleted).toHaveBeenCalledWith(1);
      vi.advanceTimersByTime(REMOTE_CONFIRMATION_TIMEOUT_MS);
      expect(onDeleted).toHaveBeenCalledOnce();
      expect(onDelete).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives an unconfirmed remote deletion its rows back without reporting it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { onDeleted, onHiddenChange } = deleteFirstRow();
      onHiddenChange.mockClear();
      vi.advanceTimersByTime(REMOTE_CONFIRMATION_TIMEOUT_MS - 1);
      expect(controller!.isHidden(A)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(controller!.isHidden(A)).toBe(false);
      expect(onHiddenChange).toHaveBeenCalledOnce();
      expect(onDeleted).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a local deletion as soon as it applies and never hides its rows', () => {
    let items = [item(A, 'Alpha'), item(B, 'Beta')];
    const onDeleted = vi.fn();
    controller = createPlaylistRemovalController({
      list: document.getElementById('playlist-ui')!,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: (queueItemIds) => {
        items = items.filter((entry) => !queueItemIds.includes(entry.queueItemId));
      },
      onDeleted,
      isRemovalLocal: () => true,
    });
    controller.toggle(A);
    controller.toggle(B);
    document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
    expect(onDeleted).toHaveBeenCalledOnce();
    expect(onDeleted).toHaveBeenCalledWith(2);
  });

  it('does not report a local deletion the host refused', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { onDelete, onDeleted } = deleteFirstRow({ isRemovalLocal: () => true });
      expect(onDelete).toHaveBeenCalledWith([A]);
      expect(controller!.isHidden(A)).toBe(false);
      vi.advanceTimersByTime(REMOTE_CONFIRMATION_TIMEOUT_MS);
      controller!.afterRender();
      expect(onDeleted).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives the rows of a refused deletion back at once', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { onDeleted, onHiddenChange, confirm } = deleteFirstRow();
      onHiddenChange.mockClear();
      controller!.refuse([B]);
      expect(controller!.isHidden(A)).toBe(true);
      controller!.refuse([A]);
      expect(controller!.isHidden(A)).toBe(false);
      expect(onHiddenChange).toHaveBeenCalledOnce();
      // Someone else removing the track later is not this deletion.
      confirm([A]);
      expect(onDeleted).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not take a playlist switch for the end of a deletion', () => {
    let slot = 0;
    const { onDeleted, confirm } = deleteFirstRow({ getPlaylistSlot: () => slot });
    slot = 1;
    confirm([A, B]);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(controller!.isHidden(A)).toBe(false);
  });

  it('keeps the selection while the move dialog is pressed', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="playlist-transfer-overlay"><button>Copy</button></div>',
    );
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    controller = createPlaylistRemovalController({
      list: document.getElementById('playlist-ui')!,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: vi.fn(),
    });
    controller.toggle(A);
    document.querySelector<HTMLElement>('#playlist-transfer-overlay button')!.click();
    expect(controller.isActive).toBe(true);
    document.getElementById('nav-play')!.click();
    expect(controller.isActive).toBe(false);
  });

  it('does not report a deletion settled after edit authority is gone', () => {
    let allowed = true;
    const { onDeleted, confirm } = deleteFirstRow({ canRemove: () => allowed });
    allowed = false;
    // Leaving the room empties the list as well.
    confirm([A, B]);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  describe('bar exit', () => {
    let animate: ReturnType<typeof vi.fn>;
    let originalAnimate: typeof HTMLElement.prototype.animate | undefined;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      originalAnimate = HTMLElement.prototype.animate;
      animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
      HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    });

    afterEach(() => {
      vi.useRealTimers();
      if (originalAnimate) HTMLElement.prototype.animate = originalAnimate;
      else delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    });

    function bar(): HTMLElement {
      return document.querySelector<HTMLElement>('.playlist-selection-bar')!;
    }

    function barAnimations(): unknown[][] {
      return animate.mock.calls.filter((_call, index) => animate.mock.contexts[index] === bar());
    }

    function selectFirstRow(visible = () => true): void {
      const items = [item(A, 'Alpha'), item(B, 'Beta')];
      controller = createPlaylistRemovalController({
        list: document.getElementById('playlist-ui')!,
        canRemove: () => true,
        isPlaylistVisible: visible,
        getItems: () => items,
        onDelete: vi.fn(),
      });
      controller.toggle(A);
    }

    it('lets its owner finish other row motion before it copies the leaving rows', () => {
      const rects = vi
        .spyOn(Element.prototype, 'getClientRects')
        .mockReturnValue([{}] as unknown as DOMRectList);
      try {
        const settling = document.querySelector<HTMLElement>(
          `.playlist-entry[data-queue-item-id="${A}"]`,
        )!;
        settling.classList.add('is-reorder-settling-source');
        const calls: string[] = [];
        const onBeforeDelete = vi.fn(() => {
          calls.push('finish other motion');
          settling.classList.remove('is-reorder-settling-source');
        });
        deleteFirstRow({ onBeforeDelete, onDelete: () => calls.push('delete') });

        expect(calls).toEqual(['finish other motion', 'delete']);
        const ghost = document.querySelector<HTMLElement>('.playlist-exit-ghost')!;
        expect(ghost.dataset.queueItemId).toBe(A);
        expect(ghost.classList.contains('is-reorder-settling-source')).toBe(false);
      } finally {
        rects.mockRestore();
      }
    });

    it('shrinks the whole bar away in place after Delete without delaying the deletion', () => {
      const { onDelete, list } = deleteFirstRow();
      expect(onDelete).toHaveBeenCalledOnce();
      expect(bar().hidden).toBe(false);
      expect(bar().dataset.state).toBe('leaving');
      expect(list.classList.contains('has-removal-exit')).toBe(true);
      expect(barAnimations()).toHaveLength(1);
      const [keyframes, timing] = barAnimations()[0] as [Keyframe[], KeyframeAnimationOptions];
      expect(keyframes.map((frame) => frame.opacity)).toEqual([1, 0]);
      expect(keyframes.map((frame) => frame.transform)).toEqual([
        'translateY(0px) scale(1)',
        'translateY(0px) scale(0.72)',
      ]);
      expect(timing).toMatchObject({ duration: BAR_EXIT_MS, fill: 'forwards' });

      // Pills on their way out no longer act.
      document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
      expect(bar().dataset.state).toBe('leaving');

      vi.advanceTimersByTime(BAR_EXIT_MS);
      expect(bar().hidden).toBe(true);
      expect(list.classList.contains('has-removal-exit')).toBe(false);
    });

    it('shrinks the bar away where it was when Cancel ends the mode', () => {
      selectFirstRow();
      // Outside the mode the list stretches and the pills would sit at the
      // bottom; their start must be read while the mode still holds them.
      const list = document.getElementById('playlist-ui')!;
      const rect = vi.spyOn(bar(), 'getBoundingClientRect').mockImplementation(
        () =>
          ({
            top:
              list.classList.contains('has-removal-selection') ||
              list.classList.contains('has-removal-exit')
                ? 300
                : 600,
          }) as DOMRect,
      );
      document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
      expect(bar().dataset.state).toBe('leaving');
      expect(barAnimations()).toHaveLength(1);
      const [keyframes] = barAnimations()[0] as [Keyframe[]];
      expect(keyframes[0]!.transform).toBe('translateY(0px) scale(1)');
      vi.advanceTimersByTime(BAR_EXIT_MS);
      expect(bar().hidden).toBe(true);
      rect.mockRestore();
    });

    it('cancels the exit cleanly when a new selection starts during it', () => {
      deleteFirstRow();
      const exitIndex = animate.mock.contexts.lastIndexOf(bar());
      const exit = animate.mock.results[exitIndex]!.value as {
        cancel: ReturnType<typeof vi.fn>;
      };
      controller!.toggle(B);
      expect(exit.cancel).toHaveBeenCalled();
      expect(bar().dataset.state).toBe('select');
      expect(bar().hidden).toBe(false);
      vi.advanceTimersByTime(BAR_EXIT_MS);
      expect(bar().hidden).toBe(false);
      expect(bar().dataset.state).toBe('select');
    });

    it('hides at once when the playlist is off screen', () => {
      let visible = true;
      selectFirstRow(() => visible);
      visible = false;
      controller!.notifyPlaylistHidden();
      expect(bar().hidden).toBe(true);
      expect(barAnimations()).toHaveLength(0);
    });

    it('slides a frozen copy of each deleted row out to the right', () => {
      const rects = vi
        .spyOn(Element.prototype, 'getClientRects')
        .mockReturnValue([{}] as unknown as DOMRectList);
      try {
        const { list } = deleteFirstRow();
        const layer = document.querySelector<HTMLElement>('.playlist-exit-layer')!;
        expect(layer).not.toBeNull();
        expect(layer.getAttribute('aria-hidden')).toBe('true');
        // After the bar, outside the list that re-renders from scratch.
        expect(layer.previousElementSibling).toBe(bar());
        const runs = layer.querySelectorAll<HTMLElement>(':scope > .playlist-exit-run');
        expect(runs).toHaveLength(1);
        const ghosts = runs[0]!.querySelectorAll<HTMLElement>('.playlist-exit-ghost');
        expect(Array.from(ghosts, (ghost) => ghost.dataset.queueItemId)).toEqual([A]);
        // The copy carries the shape, not the class other rows' rules read.
        expect(ghosts[0]!.classList.contains('is-removal-selected')).toBe(false);
        expect(list.contains(ghosts[0]!)).toBe(false);

        // The run slides on for 260 ms and fades out within the first 200.
        const runCalls = animate.mock.calls.filter(
          (_call, index) => animate.mock.contexts[index] === runs[0],
        ) as [Keyframe[], KeyframeAnimationOptions][];
        expect(
          runCalls.map(([frames]) => frames.map((frame) => frame.transform ?? frame.opacity)),
        ).toEqual([
          ['translateX(0)', 'translateX(100%)'],
          [1, 0],
        ]);
        expect(runCalls.map(([, timing]) => timing.duration)).toEqual([260, 200]);

        vi.advanceTimersByTime(260);
        expect(document.querySelector('.playlist-exit-layer')).toBeNull();
      } finally {
        rects.mockRestore();
      }
    });

    it('leaves the rows of a deletion refused on the spot where they are', () => {
      const rects = vi
        .spyOn(Element.prototype, 'getClientRects')
        .mockReturnValue([{}] as unknown as DOMRectList);
      try {
        deleteFirstRow({
          isRemovalLocal: () => true,
          onDelete: (queueItemIds) => controller!.refuse(queueItemIds),
        });
        expect(document.querySelector('.playlist-exit-layer')).toBeNull();
      } finally {
        rects.mockRestore();
      }
    });

    it('moves a joined block out as one run', () => {
      const rects = vi
        .spyOn(Element.prototype, 'getClientRects')
        .mockReturnValue([{}] as unknown as DOMRectList);
      try {
        const items = [item(A, 'Alpha'), item(B, 'Beta')];
        controller = createPlaylistRemovalController({
          list: document.getElementById('playlist-ui')!,
          canRemove: () => true,
          isPlaylistVisible: () => true,
          getItems: () => items,
          onDelete: vi.fn(),
        });
        controller.toggle(A);
        controller.toggle(B);
        document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
        const runs = document.querySelectorAll<HTMLElement>(
          '.playlist-exit-layer > .playlist-exit-run',
        );
        expect(runs).toHaveLength(1);
        expect(
          Array.from(
            runs[0]!.querySelectorAll<HTMLElement>('.playlist-exit-ghost'),
            (ghost) => ghost.dataset.queueItemId,
          ),
        ).toEqual([A, B]);
        // The rows inside the run do not move on their own.
        for (const ghost of runs[0]!.querySelectorAll('.playlist-exit-ghost')) {
          expect(animate.mock.contexts).not.toContain(ghost);
        }
      } finally {
        rects.mockRestore();
      }
    });

    it('crossfades the header between its playlist and selection controls', () => {
      document
        .getElementById('tab-playlist')!
        .insertAdjacentHTML(
          'afterbegin',
          '<div class="tab-header"><span class="tab-title">Playlist</span><div class="playlist-title-area"><button class="tab-action-btn" id="btn-repeat"></button></div></div>',
        );
      const rects = vi
        .spyOn(Element.prototype, 'getClientRects')
        .mockReturnValue([{}] as unknown as DOMRectList);
      try {
        selectFirstRow();
        const header = document.querySelector<HTMLElement>('.tab-header')!;
        const title = header.querySelector<HTMLElement>('.playlist-selection-title')!;
        const toggle = header.querySelector<HTMLElement>('.playlist-selection-toggle')!;
        const fadedIn = (element: Element) =>
          animate.mock.calls.some(
            (call, index) =>
              animate.mock.contexts[index] === element &&
              (call[0] as Keyframe[]).map((frame) => frame.opacity).join() === '0,1',
          );
        let layer = header.querySelector<HTMLElement>('.playlist-header-fade')!;
        expect(layer.getAttribute('aria-hidden')).toBe('true');
        // The playlist title and its icon actions leave as copies without ids.
        expect(Array.from(layer.children, (copy) => copy.className)).toEqual([
          'tab-title',
          'tab-action-btn',
        ]);
        expect(layer.querySelector('[id]')).toBeNull();
        expect(fadedIn(title)).toBe(true);
        expect(fadedIn(toggle)).toBe(true);
        vi.advanceTimersByTime(180);
        expect(header.querySelector('.playlist-header-fade')).toBeNull();

        // Leaving copies the count title before the mode empties it.
        document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
        layer = header.querySelector<HTMLElement>('.playlist-header-fade')!;
        expect(layer.children[0]!.textContent).toBe(t('playlist.selected_count', { count: 1 }));
        expect(layer.children[0]!.hasAttribute('aria-live')).toBe(false);
        // The bar's name points at the live title, never at its frozen copy.
        expect(layer.querySelector('[id]')).toBeNull();
        expect(layer.querySelector('.playlist-selection-status')).toBeNull();
        expect(fadedIn(header.querySelector('.tab-action-btn')!)).toBe(true);
        // A count change inside the mode is not a crossfade.
        controller!.toggle(A);
        controller!.toggle(B);
        vi.advanceTimersByTime(180);
        controller!.toggle(A);
        expect(header.querySelector('.playlist-header-fade')).toBeNull();
        expect(title.textContent).toBe(t('playlist.selected_count', { count: 1 }));
      } finally {
        rects.mockRestore();
      }
    });
  });

  describe('room for the bar', () => {
    /** Matches the controller's longest room scroll, from its start. */
    const ROOM_SCROLL_LIMIT_MS = 600;
    let animate: ReturnType<typeof vi.fn>;
    let originalAnimate: typeof HTMLElement.prototype.animate | undefined;
    let rects: { mockRestore(): void };
    let scrollTop = 0;
    let scale = 1;
    /** The bar's top while it is still 18 px into its entrance slide. */
    let barTopAt = 716;
    let scrollTo: ReturnType<typeof vi.fn>;

    // A phone's playlist body, 696 px tall from 148 px down, at the end of its
    // tracks: B, the last, ends at 756 px. The arriving bar is 68 px tall and
    // still 18 px into its entrance slide, so it will rest at 698 px. Its
    // room makes the body scroll 84 px further, to 378. Rects come out
    // multiplied by `scale`, as the scaled wide desktop renders them.
    beforeEach(() => {
      vi.useFakeTimers({
        toFake: [
          'setTimeout',
          'clearTimeout',
          'requestAnimationFrame',
          'cancelAnimationFrame',
          'performance',
        ],
      });
      originalAnimate = HTMLElement.prototype.animate;
      animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
      HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
      vi.stubGlobal(
        'DOMMatrixReadOnly',
        class {
          readonly m42: number;
          constructor(transform: string) {
            this.m42 = Number(/translateY\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0);
          }
        },
      );
      document.body.innerHTML = `<section id="tab-playlist" class="tab-content active">
          <div class="tab-body" style="padding-bottom: 88px">
            <ul id="playlist-ui">${row(A)}${row(B)}</ul>
          </div>
        </section>`;
      const scroller = document.querySelector<HTMLElement>('.tab-body')!;
      scrollTop = 294;
      scale = 1;
      barTopAt = 716;
      Object.defineProperties(scroller, {
        scrollTop: {
          configurable: true,
          get: () => scrollTop,
          set: (value: number) => {
            scrollTop = value;
          },
        },
        scrollHeight: { configurable: true, value: 1074 },
        clientHeight: { configurable: true, value: 696 },
        clientTop: { configurable: true, value: 0 },
      });
      // A smooth scroll is on its way; each test says when it arrives.
      scrollTo = vi.fn();
      scroller.scrollTo = scrollTo as unknown as typeof scroller.scrollTo;
      rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        const at = (top: number, bottom: number) =>
          ({ top: top * scale, bottom: bottom * scale }) as DOMRect;
        // Rows and the list end move with the scroll position.
        const atEnd = (bottom: number, height: number) => {
          const shifted = bottom + 294 - scrollTop;
          return at(shifted - height, shifted);
        };
        if (this === scroller) return at(148, 844);
        if (this.id === 'playlist-ui') return atEnd(756, 700);
        if (this.classList.contains('playlist-selection-bar')) return at(barTopAt, barTopAt + 68);
        const id = (this as HTMLElement).dataset.queueItemId;
        if (id === A) return atEnd(691, 57);
        if (id === B) return atEnd(756, 57);
        return at(0, 0);
      });
    });

    afterEach(() => {
      rects.mockRestore();
      document.body.style.removeProperty('--desktop-ui-scale');
      vi.unstubAllGlobals();
      vi.useRealTimers();
      if (originalAnimate) HTMLElement.prototype.animate = originalAnimate;
      else delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    });

    function bar(): HTMLElement {
      return document.querySelector<HTMLElement>('.playlist-selection-bar')!;
    }

    function create(extra: Partial<Parameters<typeof createPlaylistRemovalController>[0]> = {}) {
      const items = [item(A, 'Alpha'), item(B, 'Beta')];
      const onDelete = vi.fn();
      controller = createPlaylistRemovalController({
        list: document.getElementById('playlist-ui')!,
        canRemove: () => true,
        isPlaylistVisible: () => true,
        getItems: () => items,
        onDelete,
        ...extra,
      });
      bar().style.marginTop = '16px';
      bar().style.transform = 'translateY(18px)';
      Object.defineProperty(bar(), 'offsetHeight', { configurable: true, value: 68 });
      return { removal: controller, onDelete };
    }

    /** A primary press; jsdom has no PointerEvent. */
    function press(
      type: 'pointerdown' | 'pointerup' | 'pointercancel',
      target: EventTarget,
      pointerId = 1,
    ): void {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
      Object.defineProperty(event, 'pointerId', { value: pointerId });
      target.dispatchEvent(event);
    }

    function list(): HTMLElement {
      return document.getElementById('playlist-ui')!;
    }

    function cancelButton(): HTMLButtonElement {
      return document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!;
    }

    /** Selects B at the end of the list, then scrolls to the end of the bar's room. */
    function selectLastTrackAndScrollIntoRoom(
      extra: Partial<Parameters<typeof createPlaylistRemovalController>[0]> = {},
    ) {
      const created = create(extra);
      created.removal.toggle(B);
      scrollTo.mockClear();
      scrollTop = 378;
      return created;
    }

    it('scrolls the last track up out from under the arriving bar, its top margin apart', () => {
      create().removal.toggle(B);
      // 756 + 16 - 698 = 74 px up, inside the 84 px of room.
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 368, behavior: 'smooth' });
    });

    it('takes the same room on the wide desktop that renders the body 1.5 times larger', () => {
      scale = 1.5;
      document.body.style.setProperty('--desktop-ui-scale', '1.5');
      create().removal.toggle(B);
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 368, behavior: 'smooth' });
      scrollTo.mockClear();
      scrollTop = 378;
      cancelButton().click();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 294, behavior: 'smooth' });
    });

    it('leaves a selected track the bar does not cover where it is', () => {
      create().removal.toggle(A);
      expect(bar().dataset.state).toBe('select');
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('makes room for a selection made under a held press only after it lets go', () => {
      const { removal } = create();
      press('pointerdown', list());
      // A long press selects while the finger is still down.
      removal.toggle(B);
      vi.advanceTimersToNextFrame();
      expect(scrollTo).not.toHaveBeenCalled();
      press('pointerup', document);
      // A frame later, past the click the release may send.
      expect(scrollTo).not.toHaveBeenCalled();
      vi.advanceTimersToNextFrame();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 368, behavior: 'smooth' });
    });

    it('keeps the rows still through the context menu event a long press sends on Android', () => {
      const { removal } = create();
      press('pointerdown', list());
      // Android sends contextmenu partway through a long press, finger still down.
      document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      removal.toggle(B);
      vi.advanceTimersToNextFrame();
      expect(scrollTo).not.toHaveBeenCalled();
      press('pointerup', document);
      vi.advanceTimersToNextFrame();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 368, behavior: 'smooth' });
    });

    it('leaves the rows to a press the browser takes for scrolling', () => {
      const { removal } = create();
      press('pointerdown', list());
      removal.toggle(B);
      press('pointercancel', document);
      vi.advanceTimersToNextFrame();
      expect(scrollTo).not.toHaveBeenCalled();
      // That press is over: a later tap's selection makes room at once.
      removal.cancel();
      vi.advanceTimersByTime(BAR_EXIT_MS);
      expect(bar().hidden).toBe(true);
      removal.toggle(B);
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 368, behavior: 'smooth' });
    });

    it('never lets the release of the press that started the mode act on the bar', () => {
      const { removal, onDelete } = create();
      press('pointerdown', list());
      removal.toggle(B);
      press('pointerup', document);
      // The release's click lands on the pill that slid in under the finger,
      // or on the body beside the bar.
      const remove = document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!;
      remove.click();
      expect(onDelete).not.toHaveBeenCalled();
      expect(bar().dataset.state).toBe('select');
      // A press of its own acts.
      press('pointerdown', remove);
      remove.click();
      expect(onDelete).toHaveBeenCalledOnce();
    });

    it('picks its scroll up after a render, until the user takes the list over', () => {
      const { removal } = create();
      removal.toggle(B);
      expect(scrollTo).toHaveBeenCalledOnce();
      // A render writes the scroll position back, which stops the scroll.
      removal.afterRender();
      expect(scrollTo).toHaveBeenCalledTimes(2);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 368, behavior: 'smooth' });
      // A wheel on the playlist leaves the list to the user.
      document.getElementById('tab-playlist')!.dispatchEvent(new Event('wheel'));
      removal.afterRender();
      expect(scrollTo).toHaveBeenCalledTimes(2);
    });

    it('scrolls out of the room as the pills fade and lets the room go once out of it', () => {
      selectLastTrackAndScrollIntoRoom();
      cancelButton().click();
      // Where the list ends without the room: 990 px of content in 696.
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 294, behavior: 'smooth' });
      vi.advanceTimersByTime(BAR_EXIT_MS);
      // The pills have faded, but the list is still on its way out.
      expect(bar().hidden).toBe(false);
      expect(bar().dataset.state).toBe('leaving');
      scrollTop = 294;
      vi.advanceTimersToNextFrame();
      expect(bar().hidden).toBe(true);
    });

    it('tells its owner the selection ended only once the leaving bar and its room are gone', async () => {
      const onSelectionEnd = vi.fn();
      const { removal } = selectLastTrackAndScrollIntoRoom({ onSelectionEnd });
      cancelButton().click();
      expect(removal.isLeaving).toBe(true);
      await Promise.resolve();
      expect(onSelectionEnd).not.toHaveBeenCalled();
      vi.advanceTimersByTime(BAR_EXIT_MS);
      await Promise.resolve();
      expect(onSelectionEnd).not.toHaveBeenCalled();
      scrollTop = 294;
      vi.advanceTimersToNextFrame();
      expect(removal.isLeaving).toBe(false);
      await Promise.resolve();
      expect(onSelectionEnd).toHaveBeenCalledOnce();
    });

    it('lets the room go at its limit when the list never leaves it', () => {
      selectLastTrackAndScrollIntoRoom();
      cancelButton().click();
      vi.advanceTimersByTime(ROOM_SCROLL_LIMIT_MS - 20);
      expect(bar().hidden).toBe(false);
      vi.advanceTimersByTime(40);
      expect(bar().hidden).toBe(true);
    });

    it('keeps the room through a selection made while the bar leaves', () => {
      const { removal } = selectLastTrackAndScrollIntoRoom();
      cancelButton().click();
      expect(bar().dataset.state).toBe('leaving');
      // Taking the bar out of flow to replay its entry would drop the room
      // and the list scrolled into it.
      const observer = new MutationObserver(() => {});
      observer.observe(bar(), { attributes: true, attributeFilter: ['hidden'] });
      removal.toggle(A);
      const hiddenChanges = observer.takeRecords();
      observer.disconnect();
      expect(hiddenChanges).toEqual([]);
      expect(bar().dataset.state).toBe('select');
      vi.advanceTimersByTime(ROOM_SCROLL_LIMIT_MS);
      expect(bar().hidden).toBe(false);
    });

    it('closes the room after a deletion as its survivors close up, through a render', () => {
      const { removal } = selectLastTrackAndScrollIntoRoom();
      document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
      // Not under the leaving rows.
      expect(scrollTo).not.toHaveBeenCalled();
      vi.advanceTimersByTime(BAR_EXIT_MS);
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 294, behavior: 'smooth' });
      // A render writes the scroll position back, which stops the scroll.
      removal.afterRender();
      expect(scrollTo).toHaveBeenCalledTimes(2);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 294, behavior: 'smooth' });
      scrollTop = 294;
      vi.advanceTimersToNextFrame();
      expect(bar().hidden).toBe(true);
      removal.afterRender();
      expect(scrollTo).toHaveBeenCalledTimes(2);
    });

    describe('a toast keeps clear of the bar', () => {
      // An 844 px tall phone: a one-line toast's usual place is 110 px above
      // the bottom, 686 to 734 px down. The bar rests at 698 to 766 px.
      let observed: Element[];
      let notify: (() => void) | null;

      beforeEach(() => {
        vi.stubGlobal('innerHeight', 844);
        observed = [];
        notify = null;
        vi.stubGlobal(
          'ResizeObserver',
          class {
            constructor(callback: () => void) {
              notify = callback;
            }
            observe(target: Element) {
              observed.push(target);
            }
            disconnect() {
              observed = [];
            }
          },
        );
        // The pill's padding and line: three lines of it are 88.9 px tall.
        document.body.insertAdjacentHTML(
          'beforeend',
          `<div class="toast" id="toast" role="status">
            <span id="toast-msg" style="padding: 14px 28px; line-height: 20.3px"></span>
          </div>`,
        );
        toast().style.setProperty('--toast-rest-bottom', '110px');
        Object.defineProperty(toast(), 'offsetHeight', { configurable: true, value: 48 });
      });

      function toast(): HTMLElement {
        return document.getElementById('toast')!;
      }

      function place(): string {
        return toast().style.getPropertyValue('--toast-clear-bottom');
      }

      it('sits 16 px above the bar when the bar reaches its usual place', () => {
        create().removal.toggle(B);
        expect(place()).toBe('calc(100% - 682px)');
        expect(observed).toEqual([toast(), list(), document.querySelector('.tab-body')]);
      });

      it('stays at its usual place while the bar is clear of it, until a long message reaches the bar', () => {
        // A short list: the bar rests at 546 to 614 px, 72 px above the toast.
        barTopAt = 564;
        create().removal.toggle(B);
        expect(place()).toBe('var(--toast-rest-bottom)');
        // A four-line message, 110 px tall, reaches up to 624 px: within 16 px of the bar.
        Object.defineProperty(toast(), 'offsetHeight', { configurable: true, value: 110 });
        notify?.();
        expect(place()).toBe('calc(100% - 530px)');
      });

      it('follows the bar up the end of a long list and goes when the bar does', () => {
        const { removal } = create();
        removal.toggle(B);
        // The bar leaves its floating place with the last track, 10 px up.
        barTopAt = 706;
        document.querySelector('.tab-body')!.dispatchEvent(new Event('scroll'));
        expect(place()).toBe('calc(100% - 672px)');
        cancelButton().click();
        expect(place()).toBe('');
        expect(observed).toEqual([]);
        // Scrolling no longer moves it.
        document.querySelector('.tab-body')!.dispatchEvent(new Event('scroll'));
        expect(place()).toBe('');
      });

      it('decides alike for an empty toast and a one-line message, so neither crosses the bar', () => {
        // The bar rests at 572 to 640 px: a one-line toast at its usual place
        // would clear it, but a three-line one would not.
        barTopAt = 590;
        Object.defineProperty(toast(), 'offsetHeight', { configurable: true, value: 28 });
        create().removal.toggle(B);
        expect(place()).toBe('calc(100% - 556px)');
        // The first message lays out one line tall: the place stays.
        Object.defineProperty(toast(), 'offsetHeight', { configurable: true, value: 48 });
        notify?.();
        expect(place()).toBe('calc(100% - 556px)');
      });

      it('places the toast again in a later selection, and after the view resizes', () => {
        const { removal } = create();
        removal.toggle(B);
        cancelButton().click();
        vi.advanceTimersByTime(BAR_EXIT_MS);
        expect(bar().hidden).toBe(true);
        expect(place()).toBe('');
        // Selecting again watches the toast, the list and the body afresh.
        removal.toggle(B);
        expect(place()).toBe('calc(100% - 682px)');
        expect(observed).toEqual([toast(), list(), document.querySelector('.tab-body')]);
        // After a resize the bar rests 40 px lower, and the toast follows it.
        barTopAt = 756;
        window.dispatchEvent(new Event('resize'));
        expect(place()).toBe('calc(100% - 722px)');
      });

      it('leaves the toast to CSS once the controller goes', () => {
        create().removal.toggle(B);
        expect(place()).not.toBe('');
        controller?.destroy();
        controller = null;
        expect(place()).toBe('');
      });
    });
  });

  it('builds and removes its header controls with the controller', () => {
    document
      .getElementById('tab-playlist')!
      .insertAdjacentHTML(
        'afterbegin',
        '<div class="tab-header"><span class="tab-title">Playlist</span><div class="playlist-title-area"></div></div>',
      );
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    controller = createPlaylistRemovalController({
      list: document.getElementById('playlist-ui')!,
      canRemove: () => true,
      isPlaylistVisible: () => true,
      getItems: () => items,
      onDelete: vi.fn(),
    });
    const header = document.querySelector<HTMLElement>('.tab-header')!;
    controller.toggle(A);
    expect(header.querySelector('.playlist-selection-title')?.textContent).toBe(
      t('playlist.selected_count', { count: 1 }),
    );
    expect(header.querySelector('.playlist-title-area .playlist-selection-toggle')).not.toBeNull();
    expect(header.querySelector('.playlist-selection-status')?.textContent).toBe(
      t('playlist.selected_count', { count: 1 }),
    );

    controller.destroy();
    controller = null;
    expect(header.querySelector('.playlist-selection-title')).toBeNull();
    expect(header.querySelector('.playlist-selection-toggle')).toBeNull();
    expect(header.querySelector('.playlist-selection-status')).toBeNull();
    expect(header.classList.contains('is-removal-selecting')).toBe(false);
    expect(document.querySelector('.playlist-selection-bar')).toBeNull();
  });

  it('does not resume playlist follow when the view hides before the release microtask', async () => {
    const items = [item(A, 'Alpha'), item(B, 'Beta')];
    const list = document.getElementById('playlist-ui')!;
    const onSelectionEnd = vi.fn();
    let visible = true;
    controller = createPlaylistRemovalController({
      list,
      canRemove: () => true,
      isPlaylistVisible: () => visible,
      getItems: () => items,
      onDelete: vi.fn(),
      onSelectionEnd,
    });

    controller.toggle(A);
    controller.cancel();
    visible = false;
    await Promise.resolve();

    expect(onSelectionEnd).not.toHaveBeenCalled();
  });

  it('loads the drag selection and the block motion again at the next pick after a failed load', async () => {
    const loads = { gestures: 0, morph: 0 };
    const install = vi.fn(() => () => {});
    const morph = { capture: vi.fn(), afterRender: vi.fn(), stop: vi.fn(), destroy: vi.fn() };
    const create = vi.fn(() => morph);
    const missing = () => new TypeError('Failed to fetch dynamically imported module');
    vi.doMock('../playlist-selection-gestures.ts', () => {
      if (++loads.gestures === 1) throw missing();
      return { installPlaylistSelectionGestures: install };
    });
    vi.doMock('../playlist-selection-morph.ts', () => {
      if (++loads.morph === 1) throw missing();
      return { createPlaylistSelectionMorph: create };
    });
    try {
      vi.resetModules();
      const fresh = await import('../playlist-removal.ts');
      controller = fresh.createPlaylistRemovalController({
        list: document.getElementById('playlist-ui')!,
        canRemove: () => true,
        isPlaylistVisible: () => true,
        getItems: () => [item(A, 'Alpha'), item(B, 'Beta')],
        onDelete: vi.fn(),
      });
      await vi.waitFor(() => expect(loads).toEqual({ gestures: 1, morph: 1 }));
      await vi.dynamicImportSettled();
      expect(install).not.toHaveBeenCalled();

      controller.toggle(A);
      controller.toggle(B);
      await vi.waitFor(() => {
        expect(install).toHaveBeenCalledOnce();
        expect(create).toHaveBeenCalledOnce();
      });
      controller.toggle(A);
      await vi.dynamicImportSettled();
      expect(loads).toEqual({ gestures: 2, morph: 2 });
      expect(install).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock('../playlist-selection-gestures.ts');
      vi.doUnmock('../playlist-selection-morph.ts');
    }
  });
});
