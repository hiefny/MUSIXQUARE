/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlaylistReorderController } from '../playlist-reorder.ts';

const PLAYLIST_LONG_PRESS_MS = 700;
const PLAYLIST_REORDER_HINT_MS = 2000;

const IDS = {
  a: '00000000-0000-4000-8000-000000000001',
  b: '00000000-0000-4000-8000-000000000002',
  c: '00000000-0000-4000-8000-000000000003',
} as const;

function domRect(top: number, height = 48): DOMRect {
  return domRectAt(0, top, 300, height);
}

function domRectAt(left: number, top: number, width = 300, height = 48): DOMRect {
  return {
    x: left,
    y: top,
    top,
    bottom: top + height,
    left,
    right: left + width,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function setupList(): { list: HTMLElement; scroller: HTMLElement; rows: HTMLElement[] } {
  document.body.innerHTML = `
    <div class="tab-body">
      <ul id="playlist-ui">
        ${Object.values(IDS)
          .map(
            (id, index) => `<li class="playlist-entry" data-queue-item-id="${id}">
              <div class="track-item" data-queue-item-id="${id}">
                <button class="playlist-reorder-handle" data-queue-item-id="${id}"><span class="track-idx">${index + 1}</span></button>
                <button class="track-name" data-action="play" data-queue-item-id="${id}"><span class="track-name-text">${id.slice(-1)}</span></button>
              </div>
            </li>`,
          )
          .join('')}
      </ul>
    </div>`;
  const list = document.getElementById('playlist-ui')!;
  const scroller = document.querySelector<HTMLElement>('.tab-body')!;
  const rows = Array.from(document.querySelectorAll<HTMLElement>('.track-item'));
  rows.forEach((row, index) => {
    row.getBoundingClientRect = () => domRect(index * 56);
  });
  scroller.getBoundingClientRect = () => domRect(0, 200);
  Object.defineProperties(scroller, {
    clientHeight: { configurable: true, value: 200 },
    scrollHeight: { configurable: true, value: 800 },
  });
  return { list, scroller, rows };
}

interface PointerOptions {
  pointerType?: string;
  button?: number;
  buttons?: number;
  clientX?: number;
}

function dispatchPointer(
  target: Element,
  type: string,
  clientY: number,
  pointerId = 1,
  options: PointerOptions = {},
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: options.button ?? 0,
    buttons: options.buttons ?? (type === 'pointerup' ? 0 : 1),
    clientX: options.clientX ?? 20,
    clientY,
  });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    isPrimary: { value: true },
    pointerType: { value: options.pointerType ?? 'mouse' },
  });
  target.dispatchEvent(event);
  return event;
}

interface TestTouch {
  identifier: number;
  clientX: number;
  clientY: number;
}

function touchList(touches: TestTouch[]): TouchList {
  const list = [...touches] as unknown as TouchList & { item(index: number): Touch | null };
  Object.defineProperty(list, 'item', {
    value: (index: number) => (list[index] as Touch | undefined) ?? null,
  });
  return list;
}

function dispatchTouch(
  target: Element,
  type: string,
  touches: TestTouch[],
  changedTouches: TestTouch[] = touches,
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    touches: { value: touchList(touches) },
    changedTouches: { value: touchList(changedTouches) },
  });
  target.dispatchEvent(event);
  return event;
}

describe('playlist reorder interaction controller', () => {
  const controllers: Array<{ destroy(): void }> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) =>
      window.setTimeout(() => callback(performance.now()), 16),
    );
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => window.clearTimeout(id));
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    controllers.splice(0).forEach((controller) => controller.destroy());
    document.body.style.removeProperty('--desktop-ui-scale');
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function create(
    canReorder = true,
    initiallyVisible = true,
    extra: Pick<
      Parameters<typeof createPlaylistReorderController>[0],
      'canUseHandle' | 'onLongPress' | 'canTakeLongPress'
    > = {},
  ) {
    const commit = vi.fn();
    const interactionEnd = vi.fn();
    let visible = initiallyVisible;
    const { list, scroller, rows } = setupList();
    const controller = createPlaylistReorderController({
      ...extra,
      list,
      canReorder: () => canReorder,
      isPlaylistVisible: () => visible,
      onCommit: commit,
      onInteractionEnd: interactionEnd,
      getAnnouncement: (step, id, position, total) => `${step} ${id}:${position}/${total}`,
      getHandleLabel: (id, position) => `${id}:position-${position}`,
      getMoveLabel: (direction) => `move ${direction}`,
    });
    controllers.push(controller);
    return {
      controller,
      commit,
      interactionEnd,
      list,
      scroller,
      rows,
      setVisible(next: boolean) {
        visible = next;
      },
    };
  }

  it.each(['tab', 'hidden', 'blur'])(
    'preserves focus after %s retires keyboard reorder',
    (reason) => {
      const { controller, list, setVisible } = create();
      const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      handle.focus();
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      if (reason === 'tab')
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      else if (reason === 'hidden') {
        setVisible(false);
        controller.notifyPlaylistHidden();
      } else window.dispatchEvent(new Event('blur'));
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      outside.focus();
      vi.advanceTimersByTime(500);
      controller.afterRender();
      expect(document.activeElement).toBe(outside);
    },
  );

  it.each(['focus', 'pointer'])(
    'retires completed reorder focus after a new %s intent',
    (intent) => {
      const { controller, list } = create();
      const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      handle.focus();
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      if (intent === 'focus') outside.focus();
      else document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      list.replaceChildren(...Array.from(list.children, (child) => child.cloneNode(true)));
      vi.advanceTimersByTime(500);
      controller.afterRender();
      expect(document.activeElement).toBe(intent === 'focus' ? outside : document.body);
    },
  );

  it.each(['Enter', 'Escape'])(
    'restores the current handle after keyboard %s and a render',
    (key) => {
      const { controller, list } = create();
      const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      handle.focus();
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      list.replaceChildren(...Array.from(list.children, (child) => child.cloneNode(true)));
      vi.advanceTimersByTime(500);
      controller.afterRender();
      expect(document.activeElement).toBe(
        list.querySelector(`[data-queue-item-id="${IDS.a}"] .playlist-reorder-handle`),
      );
    },
  );

  it.each(['handle', 'move button'])(
    'keeps focus on the handle when Escape cancels from the %s',
    (from) => {
      // A cancel renders nothing, so no later step gives the focus back.
      const { list } = create();
      const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      handle.focus();
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      if (from === 'move button') {
        list.querySelector<HTMLElement>('.playlist-reorder-move')!.focus();
      }
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      expect(document.activeElement).toBe(handle);
      expect(list.querySelector('.playlist-entry')?.contains(handle)).toBe(true);
    },
  );

  it('commits a direct handle drag once using source and before IDs', () => {
    const { commit, controller, list } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;

    dispatchPointer(handle, 'pointerdown', 20);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
    dispatchPointer(handle, 'pointermove', 190);
    expect(
      Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry')).map(
        (entry) => entry.dataset.queueItemId,
      ),
    ).toEqual([IDS.b, IDS.c, IDS.a]);
    expect(
      Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry')).map((entry) => ({
        index: entry.dataset.playlistIndex,
        number: entry.querySelector('.track-idx')?.textContent,
        name: entry.querySelector('.playlist-reorder-handle')?.getAttribute('aria-label'),
      })),
    ).toEqual([
      { index: '0', number: '1', name: `${IDS.b}:position-1` },
      { index: '1', number: '2', name: `${IDS.c}:position-2` },
      { index: '2', number: '3', name: `${IDS.a}:position-3` },
    ]);
    dispatchPointer(handle, 'pointerup', 190);

    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(IDS.a, null);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    expect(document.querySelector('.playlist-reorder-settle')).not.toBeNull();
    expect(controller.isSettling).toBe(true);
    vi.advanceTimersByTime(600);
    expect(document.querySelector('.playlist-reorder-settle')).toBeNull();
    expect(controller.isSettling).toBe(false);
  });

  it('settles from the exact release box with transform-only motion and a source handoff', () => {
    const { commit, controller, interactionEnd, list, rows } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    const sourceEntry = handle.closest<HTMLElement>('.playlist-entry')!;

    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 190);
    const ghost = document.querySelector<HTMLElement>('.playlist-reorder-ghost')!;
    const releaseRect = domRectAt(37.25, 143.5, 304.5, 48.75);
    ghost.getBoundingClientRect = vi.fn(() => releaseRect);
    rows[0].getBoundingClientRect = () => domRectAt(12.5, 112.25, 300, 48);

    dispatchPointer(handle, 'pointerup', 190);

    expect(commit).toHaveBeenCalledTimes(1);
    expect(ghost.classList.contains('playlist-reorder-ghost')).toBe(false);
    expect(ghost.classList.contains('playlist-reorder-settle')).toBe(true);
    expect(ghost.style.left).toBe('37.25px');
    expect(ghost.style.top).toBe('143.5px');
    expect(ghost.style.transformOrigin).toBe('0 0');
    expect(ghost.style.transform).toBe('translate3d(0px, 0px, 0px) scale(1.015)');
    expect(sourceEntry.classList.contains('is-reorder-source')).toBe(true);
    expect(sourceEntry.classList.contains('is-reorder-settling-source')).toBe(true);
    expect(sourceEntry.classList.contains('is-reorder-handoff')).toBe(false);
    expect(interactionEnd).not.toHaveBeenCalled();

    vi.advanceTimersByTime(16);
    expect(ghost.style.left).toBe('37.25px');
    expect(ghost.style.top).toBe('143.5px');
    expect(ghost.style.transform).toBe('translate3d(0px, 0px, 0px) scale(1.015)');
    expect(sourceEntry.classList.contains('is-reorder-handoff')).toBe(false);

    vi.advanceTimersByTime(16);
    expect(ghost.style.left).toBe('37.25px');
    expect(ghost.style.top).toBe('143.5px');
    expect(ghost.style.transform).toBe('translate3d(-24.75px, -31.25px, 0px) scale(1)');
    expect(ghost.style.opacity).toBe('0');
    expect(sourceEntry.classList.contains('is-reorder-handoff')).toBe(true);
    expect(controller.isSettling).toBe(true);

    vi.advanceTimersByTime(301);
    expect(ghost.isConnected).toBe(true);
    expect(sourceEntry.classList.contains('is-reorder-settling-source')).toBe(true);
    expect(interactionEnd).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(ghost.isConnected).toBe(false);
    expect(sourceEntry.classList.contains('is-reorder-source')).toBe(false);
    expect(sourceEntry.classList.contains('is-reorder-settling-source')).toBe(false);
    expect(sourceEntry.classList.contains('is-reorder-handoff')).toBe(false);
    expect(sourceEntry.isConnected).toBe(true);
    expect(controller.isSettling).toBe(true);
    expect(interactionEnd).not.toHaveBeenCalled();

    vi.advanceTimersByTime(171);
    expect(sourceEntry.isConnected).toBe(true);
    expect(controller.isSettling).toBe(true);
    expect(interactionEnd).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(controller.isSettling).toBe(false);
    expect(interactionEnd).toHaveBeenCalledOnce();
    expect(interactionEnd).toHaveBeenCalledWith(true);
  });

  it('keeps fixed ghosts, FLIP motion, and drop settling in body-local pixels at 1.5x', () => {
    document.body.style.setProperty('--desktop-ui-scale', '1.5');
    const { commit, list } = create();
    const entries = Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry'));
    const handle = entries[0].querySelector<HTMLElement>('.playlist-reorder-handle')!;
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(domRectAt(30, 45, 1200, 900));

    const renderedTop = (entry: HTMLElement): number =>
      Array.from(list.children).indexOf(entry) * 84 + 150;
    entries.forEach((entry) => {
      entry.getBoundingClientRect = () => domRectAt(150, renderedTop(entry), 450, 72);
      entry.querySelector<HTMLElement>('.track-item')!.getBoundingClientRect = () =>
        domRectAt(150, renderedTop(entry), 450, 72);
    });
    list.getBoundingClientRect = () => domRectAt(150, 150, 450, 400);

    dispatchPointer(handle, 'pointerdown', 180);
    const ghost = document.querySelector<HTMLElement>('.playlist-reorder-ghost')!;
    expect(ghost.style.left).toBe('80px');
    expect(ghost.style.top).toBe('70px');
    expect(ghost.style.width).toBe('300px');

    dispatchPointer(handle, 'pointermove', 390);
    expect(ghost.style.transform).toBe('translate3d(0, 140px, 0) scale(1.015)');
    expect(entries[1].style.transform).toBe('translate3d(0px, 56px, 0)');
    expect(entries[2].style.transform).toBe('translate3d(0px, 56px, 0)');
    expect(entries[0].style.transform).toBe('translate3d(0px, -112px, 0)');

    ghost.getBoundingClientRect = () => domRectAt(180, 360, 450, 72);
    dispatchPointer(handle, 'pointerup', 390);
    expect(commit).toHaveBeenCalledWith(IDS.a, null);
    expect(ghost.style.left).toBe('100px');
    expect(ghost.style.top).toBe('210px');

    vi.advanceTimersByTime(32);
    expect(ghost.style.transform).toBe('translate3d(-20px, -28px, 0px) scale(1)');
  });

  it('keeps offset-based reorder thresholds in viewport coordinates at 1.5x', () => {
    document.body.style.setProperty('--desktop-ui-scale', '1.5');
    const { list } = create();
    const entries = Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry'));
    const rows = entries.map((entry) => entry.querySelector<HTMLElement>('.track-item')!);
    const handle = entries[0].querySelector<HTMLElement>('.playlist-reorder-handle')!;
    list.getBoundingClientRect = () => domRectAt(0, 150, 450, 400);

    entries.forEach((entry, index) => {
      Object.defineProperties(entry, {
        offsetTop: { configurable: true, value: index * 56 },
        offsetHeight: { configurable: true, value: 48 },
      });
      Object.defineProperty(rows[index], 'offsetHeight', { configurable: true, value: 48 });
      rows[index].getBoundingClientRect = () => domRectAt(0, 150 + index * 84, 450, 72);
    });

    dispatchPointer(handle, 'pointerdown', 180);
    // B's rendered midpoint is 270 and C's is 354. A viewport Y of 300 must
    // therefore insert before C; mixing unscaled offsets would append A.
    dispatchPointer(handle, 'pointermove', 300);
    expect(
      Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry')).map(
        (entry) => entry.dataset.queueItemId,
      ),
    ).toEqual([IDS.b, IDS.a, IDS.c]);
  });

  it('finishes reduced-motion settling after commit without leaking visual state', () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    const order: string[] = [];
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      const { commit, controller, interactionEnd, list } = create();
      commit.mockImplementation(() => order.push('commit'));
      interactionEnd.mockImplementation(() => order.push('end'));
      const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      const sourceEntry = handle.closest<HTMLElement>('.playlist-entry')!;

      dispatchPointer(handle, 'pointerdown', 20);
      dispatchPointer(handle, 'pointermove', 190);
      dispatchPointer(handle, 'pointerup', 190);

      expect(order).toEqual(['commit']);
      expect(controller.isSettling).toBe(true);
      expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
      expect(document.querySelector('.playlist-reorder-settle')).toBeNull();
      expect(sourceEntry.classList.contains('is-reorder-source')).toBe(false);
      expect(sourceEntry.classList.contains('is-reorder-settling-source')).toBe(false);
      expect(sourceEntry.classList.contains('is-reorder-handoff')).toBe(false);

      vi.advanceTimersByTime(0);
      expect(order).toEqual(['commit', 'end']);
      expect(controller.isSettling).toBe(false);

      vi.advanceTimersByTime(1_000);
      expect(order).toEqual(['commit', 'end']);
      expect(document.querySelector('.playlist-reorder-settle')).toBeNull();
    } finally {
      if (originalMatchMedia) {
        Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      } else {
        Reflect.deleteProperty(window, 'matchMedia');
      }
    }
  });

  it('lifts the current row with only its grip, never its playback state icon', () => {
    const { list } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    handle.classList.add('playlist-current-leading', 'is-current-playing');
    handle.insertAdjacentHTML(
      'beforeend',
      `<svg class="track-playback-state-icon track-playing-indicator"></svg>
      <span class="track-playback-state-icon track-playback-loading-indicator"><svg></svg></span>
      <svg class="playlist-reorder-grip"></svg>`,
    );

    dispatchPointer(handle, 'pointerdown', 20);
    const ghost = document.querySelector<HTMLElement>('.playlist-reorder-ghost')!;
    const ghostHandle = ghost.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    expect(ghost.querySelector('.track-playback-state-icon')).toBeNull();
    expect(ghostHandle.classList.contains('playlist-current-leading')).toBe(false);
    expect(ghostHandle.classList.contains('is-current-playing')).toBe(false);
    expect(ghostHandle.querySelector('.playlist-reorder-grip')).not.toBeNull();
    // The live row keeps its state for the authoritative indicator sync.
    expect(handle.classList.contains('is-current-playing')).toBe(true);
    expect(handle.querySelectorAll('.track-playback-state-icon')).toHaveLength(2);

    dispatchPointer(handle, 'pointermove', 190);
    dispatchPointer(handle, 'pointerup', 190);
    const settle = document.querySelector<HTMLElement>('.playlist-reorder-settle')!;
    expect(settle.querySelector('.track-playback-state-icon')).toBeNull();
  });

  it('lifts the row of an arriving track with its note, never its ring', () => {
    const { list, rows } = create();
    const slot = document.createElement('span');
    slot.className = 'track-type-slot is-arriving';
    slot.innerHTML =
      '<svg class="type-icon"></svg><span class="playlist-row-spinner track-transfer-ring"></span>';
    rows[0].prepend(slot);

    dispatchPointer(list.querySelector('.playlist-reorder-handle')!, 'pointerdown', 20);
    const lifted = document.querySelector<HTMLElement>('.playlist-reorder-ghost .track-type-slot')!;
    expect(lifted.children).toHaveLength(1);
    expect(lifted.querySelector('.type-icon')).not.toBeNull();
    expect(lifted.classList).not.toContain('is-arriving');
    // The file goes on arriving in the row itself.
    expect(slot.classList).toContain('is-arriving');
    expect(slot.querySelector('.track-transfer-ring')).not.toBeNull();
  });

  it('starts a mouse reorder after a stationary 700 ms hold anywhere on the row', () => {
    const { commit, list, rows } = create();
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const titleText = rows[0].querySelector<HTMLElement>('.track-name-text')!;

    const down = dispatchPointer(titleText, 'pointerdown', 20, 3, { clientX: 140 });
    // The press keeps its native defaults (focus, :active) until it becomes
    // a drag, so a short click is untouched.
    expect(down.defaultPrevented).toBe(false);
    dispatchPointer(titleText, 'pointermove', 24, 3, { clientX: 142 });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS - 1);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    vi.advanceTimersByTime(1);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
    expect(document.body.classList.contains('playlist-reorder-active')).toBe(true);

    const selection = new Event('selectstart', { bubbles: true, cancelable: true });
    titleText.dispatchEvent(selection);
    expect(selection.defaultPrevented).toBe(true);

    dispatchPointer(list, 'pointermove', 190, 3);
    expect(
      Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry')).map(
        (entry) => entry.dataset.queueItemId,
      ),
    ).toEqual([IDS.b, IDS.c, IDS.a]);
    dispatchPointer(list, 'pointerup', 190, 3);
    expect(commit).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith(IDS.a, null);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    list.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('hands a held row to onLongPress instead of moving it, and swallows its release click', () => {
    let controller: ReturnType<typeof createPlaylistReorderController> | null = null;
    // Taking the hold starts edit mode, which cancels any reorder in progress.
    const onLongPress = vi.fn(() => {
      controller?.cancel();
      return true;
    });
    const created = create(true, true, { onLongPress });
    controller = created.controller;
    const { commit, list, rows } = created;
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const title = rows[0].querySelector<HTMLElement>('.track-name')!;

    dispatchPointer(title, 'pointerdown', 20, 3, { clientX: 140 });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledExactlyOnceWith(IDS.a);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    // Holding longer than the click suppression window still swallows it.
    vi.advanceTimersByTime(2_000);
    dispatchPointer(title, 'pointerup', 20, 3, { clientX: 140 });
    const mouseClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    title.dispatchEvent(mouseClick);
    expect(mouseClick.defaultPrevented).toBe(true);

    const hold = { identifier: 41, clientX: 140, clientY: 20 };
    dispatchTouch(title, 'touchstart', [hold]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchTouch(title, 'touchend', [], [hold]);
    const touchClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    title.dispatchEvent(touchClick);
    expect(touchClick.defaultPrevented).toBe(true);

    expect(rowClick).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();

    // Declining the hold moves the row as before.
    onLongPress.mockReturnValue(false);
    dispatchPointer(title, 'pointerdown', 20, 4, { clientX: 140 });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
    dispatchPointer(list, 'pointerup', 20, 4);
  });

  it('lets onLongPress take a hold on a list that cannot reorder', () => {
    const onLongPress = vi.fn(() => true);
    const { list, rows } = create(false, true, { onLongPress, canTakeLongPress: () => true });
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const title = rows[0].querySelector<HTMLElement>('.track-name')!;

    const hold = { identifier: 51, clientX: 140, clientY: 20 };
    dispatchTouch(title, 'touchstart', [hold]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledExactlyOnceWith(IDS.a);
    dispatchTouch(title, 'touchend', [], [hold]);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    title.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(rowClick).not.toHaveBeenCalled();

    dispatchPointer(title, 'pointerdown', 20, 6, { clientX: 140 });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchPointer(title, 'pointerup', 20, 6, { clientX: 140 });
  });

  it('keeps the handle out of reordering while canUseHandle is false, but a hold still moves', () => {
    const { commit, list, rows } = create(true, true, { canUseHandle: () => false });
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;

    dispatchPointer(handle, 'pointerdown', 20);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchPointer(handle, 'pointerup', 20);
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(list.classList.contains('is-keyboard-reordering')).toBe(false);

    const title = rows[0].querySelector<HTMLElement>('.track-name')!;
    dispatchPointer(title, 'pointerdown', 20, 5, { clientX: 140 });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
    dispatchPointer(list, 'pointermove', 190, 5);
    dispatchPointer(list, 'pointerup', 190, 5);
    expect(commit).toHaveBeenCalledWith(IDS.a, null);
  });

  it('keeps a short mouse click on the title as an ordinary play click', () => {
    const { list, rows } = create();
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const title = rows[1].querySelector<HTMLElement>('.track-name')!;

    dispatchPointer(title, 'pointerdown', 80, 4);
    vi.advanceTimersByTime(300);
    dispatchPointer(title, 'pointerup', 80, 4);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    title.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(rowClick).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    expect(document.body.classList.contains('playlist-reorder-active')).toBe(false);
  });

  it.each([
    ['moves past the tolerance', 'move'],
    ['presses another button', 'chord'],
    ['leaves the list', 'leave'],
    ['scrolls the list', 'scroll'],
    ['opens a context menu', 'contextmenu'],
  ])('cancels an armed mouse hold when the pointer %s', (_label, interruption) => {
    const { commit, list, rows, scroller } = create();
    const row = rows[0];
    dispatchPointer(row, 'pointerdown', 20, 5);
    vi.advanceTimersByTime(300);
    if (interruption === 'move') dispatchPointer(row, 'pointermove', 29, 5);
    else if (interruption === 'chord') dispatchPointer(row, 'pointermove', 20, 5, { buttons: 3 });
    else if (interruption === 'leave') dispatchPointer(list, 'pointerleave', 20, 5);
    else if (interruption === 'scroll') {
      scroller.scrollTop = 30;
      scroller.dispatchEvent(new Event('scroll'));
    } else row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchPointer(row, 'pointerup', 20, 5);
    expect(commit).not.toHaveBeenCalled();
  });

  it('arms a mouse hold only on row-body surfaces with the primary button', () => {
    const { list, rows } = create();
    const remove = document.createElement('button');
    remove.className = 'pro-upload-cancel';
    rows[0].appendChild(remove);

    dispatchPointer(remove, 'pointerdown', 20, 6);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchPointer(remove, 'pointerup', 20, 6);

    // Touch contacts are owned by the touch probe, never by the pointer hold.
    dispatchPointer(rows[0], 'pointerdown', 20, 7, { pointerType: 'touch' });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchPointer(rows[0], 'pointerup', 20, 7, { pointerType: 'touch' });

    dispatchPointer(rows[0], 'pointerdown', 20, 8, { button: 2, buttons: 2 });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    expect(list.classList.contains('is-reordering')).toBe(false);
  });

  it('does not start a mouse-hold reorder without mutation authority', () => {
    const { commit, rows } = create(false);
    dispatchPointer(rows[0], 'pointerdown', 20, 9);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS + 100);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchPointer(rows[0], 'pointerup', 20, 9);
    expect(commit).not.toHaveBeenCalled();
  });

  it('cancels pointer drag without committing', () => {
    const { commit, list } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;

    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 190);
    dispatchPointer(handle, 'pointercancel', 190);

    expect(commit).not.toHaveBeenCalled();
    expect(document.body.classList.contains('playlist-reorder-active')).toBe(false);
    expect(
      Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry')).map(
        (entry) => entry.dataset.queueItemId,
      ),
    ).toEqual([IDS.a, IDS.b, IDS.c]);
  });

  it('cancels an active drag on Escape without changing order', () => {
    const { commit, list } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 190);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(commit).not.toHaveBeenCalled();
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
  });

  it('previews the last place above the upload rows that follow the tracks', () => {
    const { list } = create();
    const upload = document.createElement('li');
    upload.className = 'playlist-entry pro-upload-entry';
    list.appendChild(upload);
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 190);
    expect(
      Array.from(list.children).map((entry) => (entry as HTMLElement).dataset.queueItemId),
    ).toEqual([IDS.b, IDS.c, IDS.a, undefined]);
    dispatchPointer(handle, 'pointercancel', 190);
  });

  it('drops nothing once a resize takes the list off the screen, and keeps a drag it leaves shown', () => {
    const { commit, list, setVisible } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 80);
    window.dispatchEvent(new Event('resize'));
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();

    setVisible(false);
    window.dispatchEvent(new Event('resize'));
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    dispatchPointer(handle, 'pointerup', 80);
    expect(commit).not.toHaveBeenCalled();
  });

  it("keeps a pen's drag when the browser sends its touch moves as well", () => {
    const { commit, rows } = create();
    const title = rows[0]!.querySelector<HTMLElement>('.track-name')!;
    dispatchPointer(title, 'pointerdown', 20, 5, { pointerType: 'pen' });
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
    // Left to the browser, this move scrolls the list and cancels the pointer.
    const move = dispatchTouch(title, 'touchmove', [{ identifier: 5, clientX: 20, clientY: 190 }]);
    expect(move.defaultPrevented).toBe(true);
    dispatchPointer(title, 'pointermove', 190, 5, { pointerType: 'pen' });
    dispatchPointer(title, 'pointerup', 190, 5, { pointerType: 'pen' });
    expect(commit).toHaveBeenCalledWith(IDS.a, null);
  });

  it('hears a new long press after a render took the last touched row away', () => {
    const { controller, list, rows } = create();
    const first = { identifier: 30, clientX: 140, clientY: 20 };
    const second = { identifier: 31, clientX: 180, clientY: 20 };
    dispatchTouch(rows[0]!, 'touchstart', [first]);
    dispatchTouch(rows[0]!, 'touchstart', [first, second], [second]);
    const entry = rows[0]!.closest('.playlist-entry')!;
    controller.beforeRender();
    const fresh = entry.cloneNode(true) as HTMLElement;
    entry.replaceWith(fresh);
    controller.afterRender();
    // Both fingers lift on the row that is no longer in the page.
    dispatchTouch(rows[0]!, 'touchend', [], [first, second]);

    const title = list.querySelector<HTMLElement>('.track-name')!;
    dispatchTouch(title, 'touchstart', [{ identifier: 32, clientX: 140, clientY: 20 }]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
  });

  it.each([' ', 'Enter'])('grabs once while %j is held down on the handle', (key) => {
    const { commit, list } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    handle.focus();
    const press = (repeat: boolean) => {
      const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
      handle.dispatchEvent(event);
      return event;
    };
    press(false);
    expect(press(true).defaultPrevented).toBe(true);
    press(true);
    press(true);
    expect(list.classList.contains('is-keyboard-reordering')).toBe(true);
    expect(commit).not.toHaveBeenCalled();
  });

  it('supports keyboard pickup, target movement, drop, and live position feedback', () => {
    const { commit, list } = create();
    const handles = list.querySelectorAll<HTMLElement>('.playlist-reorder-handle');
    const middle = handles[1];
    middle.focus();

    middle.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
    );
    middle.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(middle);
    middle.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
    );

    expect(commit).toHaveBeenCalledWith(IDS.b, IDS.a);
    vi.advanceTimersByTime(16);
    expect(document.querySelector('.playlist-reorder-live')?.textContent).toContain('1/3');
  });

  it.each([false, true])(
    'keeps the lifted row in view while the rows still glide (reduced motion: %s)',
    (reduced) => {
      const { list } = create();
      const scroller = document.querySelector<HTMLElement>('.tab-body')!;
      const entries = [...list.querySelectorAll<HTMLElement>('.playlist-entry')];
      vi.stubGlobal(
        'matchMedia',
        vi.fn((query: string) => ({ matches: reduced && query.includes('reduced-motion') })),
      );
      scroller.style.overflowY = 'auto';
      Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 100 });
      scroller.getBoundingClientRect = () => domRect(0, 100);
      // Rows of 56px at their place in the list; a glide shows them elsewhere.
      const gliding = new Map<HTMLElement, number>();
      for (const entry of entries) {
        const top = () =>
          [...list.querySelectorAll('.playlist-entry')].indexOf(entry) * 56 -
          scroller.scrollTop +
          (gliding.get(entry) ?? 0);
        entry.getBoundingClientRect = () => domRect(top());
        entry.querySelector<HTMLElement>('.track-item')!.getBoundingClientRect = () =>
          domRect(top());
        entry.animate = vi.fn((frames: Keyframe[]) => {
          const from = /, (-?[\d.]+)px, 0\)/.exec(String(frames[0]!.transform));
          gliding.set(entry, Number(from![1]));
          return { cancel: () => gliding.delete(entry) } as unknown as Animation;
        }) as unknown as HTMLElement['animate'];
      }
      const handle = entries[0]!.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      const press = (key: string) =>
        handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      const settledTop = () =>
        [...list.querySelectorAll('.playlist-entry')].indexOf(entries[0]!) * 56 -
        scroller.scrollTop;
      const seenTop = () => entries[0]!.getBoundingClientRect().top;
      const expectInView = () => {
        for (const top of [settledTop(), seenTop()]) {
          expect(top).toBeGreaterThanOrEqual(0);
          expect(top + 48).toBeLessThanOrEqual(100);
        }
      };
      handle.focus();
      press(' ');
      // The next press comes before the last glide has ended.
      for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'End', 'Home']) {
        press(key);
        expectInView();
      }
      // The list is scrolled away from the first place, which no key leaves upward.
      for (const key of ['ArrowUp', 'Home']) {
        scroller.scrollTop = 68;
        press(key);
        expectInView();
      }
      vi.unstubAllGlobals();
    },
  );

  it('tells picking up, moving, dropping and cancelling apart', () => {
    const { list } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    const said = (key: string) => {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(16);
      return document.querySelector('.playlist-reorder-live')?.textContent;
    };
    handle.focus();
    expect(said('Enter')).toBe(`lifted ${IDS.a}:1/3`);
    expect(said('ArrowDown')).toBe(`moved ${IDS.a}:2/3`);
    expect(said('Escape')).toBe(`cancelled ${IDS.a}:1/3`);
    vi.advanceTimersByTime(500);
    expect(said('Enter')).toBe(`lifted ${IDS.a}:1/3`);
    // Put down where it was: still a drop, not a cancel.
    expect(said('Enter')).toBe(`dropped ${IDS.a}:1/3`);
    vi.advanceTimersByTime(500);
    said('Enter');
    said('ArrowDown');
    expect(said('Enter')).toBe(`dropped ${IDS.a}:2/3`);
  });

  describe('pressed by a screen reader, with a click and no key', () => {
    const press = (element: Element) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      element.dispatchEvent(event);
      return event;
    };
    const handleOf = (list: HTMLElement, id: string) =>
      list.querySelector<HTMLElement>(`[data-queue-item-id="${id}"] .playlist-reorder-handle`)!;
    const moveButton = (list: HTMLElement, direction: 'up' | 'down') =>
      list.querySelector<HTMLElement>(`.playlist-reorder-move[data-direction="${direction}"]`)!;

    it('lifts the row, moves it with the up and down buttons and drops it', () => {
      const { commit, list } = create();
      const handle = handleOf(list, IDS.b);

      press(handle);
      expect(list.classList.contains('is-keyboard-reordering')).toBe(true);
      expect(document.activeElement).toBe(handle);
      expect(moveButton(list, 'up').textContent).toBe('move up');
      expect(moveButton(list, 'down').textContent).toBe('move down');

      press(moveButton(list, 'up'));
      expect(document.activeElement).toBe(moveButton(list, 'up'));
      vi.advanceTimersByTime(16);
      expect(document.querySelector('.playlist-reorder-live')?.textContent).toContain('1/3');
      press(moveButton(list, 'down'));
      press(moveButton(list, 'down'));
      expect(commit).not.toHaveBeenCalled();

      press(handle);
      expect(commit).toHaveBeenCalledExactlyOnceWith(IDS.b, null);
      expect(list.querySelector('.playlist-reorder-move')).toBeNull();
      expect(document.activeElement).toBe(handle);
    });

    it('takes the click after the pointer press some phone readers send first', () => {
      const { commit, list } = create();
      const handle = handleOf(list, IDS.a);
      const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
      Object.defineProperties(down, {
        pointerId: { value: 1 },
        isPrimary: { value: true },
        pointerType: { value: 'touch' },
        width: { value: 0 },
        height: { value: 0 },
      });

      handle.dispatchEvent(down);
      expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
      dispatchPointer(handle, 'pointerup', 20);
      press(handle);
      press(moveButton(list, 'down'));
      press(handle);

      expect(commit).toHaveBeenCalledExactlyOnceWith(IDS.a, IDS.c);
    });

    it.each([
      { name: 'waits for the click of an Android reader press', detail: 0, drags: false },
      { name: 'drags with a mouse in a Safari that reports no pressure', detail: 1, drags: true },
    ])('$name', ({ detail, drags }) => {
      const { list } = create();
      const handle = handleOf(list, IDS.a);
      const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, detail });
      Object.defineProperties(down, {
        pointerId: { value: 1 },
        isPrimary: { value: true },
        pointerType: { value: 'mouse' },
        pressure: { value: 0 },
        width: { value: 1 },
        height: { value: 1 },
      });

      handle.dispatchEvent(down);

      expect(document.querySelector('.playlist-reorder-ghost') !== null).toBe(drags);
      dispatchPointer(list, 'pointerup', 20);
      press(handle);
      expect(list.classList.contains('is-keyboard-reordering')).toBe(!drags);
    });

    it('does not lift the row again with the click that ends a drag', () => {
      const { list } = create();
      const handle = handleOf(list, IDS.a);
      dispatchPointer(handle, 'pointerdown', 20);
      dispatchPointer(list, 'pointerup', 20);

      press(handle);

      expect(list.classList.contains('is-keyboard-reordering')).toBe(false);
    });

    it('puts the row back when something else is pressed, which still works', () => {
      const { commit, list } = create();
      const played = vi.fn();
      list.addEventListener('click', played);
      press(handleOf(list, IDS.a));
      press(moveButton(list, 'down'));

      press(list.querySelector(`.track-name[data-queue-item-id="${IDS.c}"]`)!);

      expect(list.classList.contains('is-keyboard-reordering')).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      expect(played).toHaveBeenCalledOnce();
      expect(list.querySelector('.playlist-entry')?.getAttribute('data-queue-item-id')).toBe(IDS.a);
    });

    it('keeps the row lifted when Space comes up again', () => {
      const { list } = create();
      const handle = handleOf(list, IDS.a);
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));

      const up = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
      handle.dispatchEvent(up);

      // Firefox clicks the button unless its keyup is handled as well.
      expect(up.defaultPrevented).toBe(true);
    });
  });

  it('activates row-body reorder only after a stationary 700 ms touch', () => {
    const { commit, list, rows } = create();
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const touch = { identifier: 7, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [touch]);

    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS - 1);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    vi.advanceTimersByTime(1);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();

    const moved = { ...touch, clientY: 190 };
    const moveEvent = dispatchTouch(rows[0], 'touchmove', [moved]);
    expect(moveEvent.defaultPrevented).toBe(true);
    dispatchTouch(rows[0], 'touchend', [], [moved]);
    expect(commit).toHaveBeenCalledWith(IDS.a, null);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    rows[0].dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('lets the title play button double as the mobile long-press surface', () => {
    const { list } = create();
    const title = list.querySelector<HTMLElement>('.track-name')!;
    const titleText = title.querySelector<HTMLElement>('.track-name-text')!;
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);

    const tap = { identifier: 28, clientX: 140, clientY: 20 };
    dispatchTouch(titleText, 'touchstart', [tap]);
    dispatchTouch(titleText, 'touchend', [], [tap]);
    const ordinaryClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    titleText.dispatchEvent(ordinaryClick);
    expect(ordinaryClick.defaultPrevented).toBe(false);
    expect(rowClick).toHaveBeenCalledTimes(1);

    const hold = { identifier: 29, clientX: 140, clientY: 20 };
    dispatchTouch(titleText, 'touchstart', [hold]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
    dispatchTouch(titleText, 'touchend', [], [hold]);

    const suppressedClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    titleText.dispatchEvent(suppressedClick);
    expect(suppressedClick.defaultPrevented).toBe(true);
    expect(rowClick).toHaveBeenCalledTimes(1);
  });

  it('cancels an armed probe when another touch starts anywhere and waits for all fingers to lift', () => {
    const { list, rows } = create();
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const first = { identifier: 20, clientX: 140, clientY: 20 };
    const second = { identifier: 21, clientX: 20, clientY: 300 };
    dispatchTouch(rows[0], 'touchstart', [first]);
    vi.advanceTimersByTime(300);

    dispatchTouch(document.body, 'touchstart', [first, second], [second]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS + 500);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();

    dispatchTouch(document.body, 'touchend', [first], [second]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS + 500);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();

    dispatchTouch(rows[0], 'touchend', [], [first]);
    const syntheticClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    rows[0].dispatchEvent(syntheticClick);
    expect(syntheticClick.defaultPrevented).toBe(true);
    expect(rowClick).not.toHaveBeenCalled();

    const fresh = { identifier: 22, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [fresh]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();
    dispatchTouch(rows[0], 'touchcancel', [], [fresh]);
  });

  it('cancels an active touch drag immediately when another touch starts outside the list', () => {
    const { commit, rows } = create();
    const first = { identifier: 23, clientX: 140, clientY: 20 };
    const second = { identifier: 24, clientX: 20, clientY: 300 };
    dispatchTouch(rows[0], 'touchstart', [first]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();

    dispatchTouch(document.body, 'touchstart', [first, second], [second]);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    expect(document.body.classList.contains('playlist-reorder-active')).toBe(false);
    expect(commit).not.toHaveBeenCalled();

    dispatchTouch(document.body, 'touchend', [first], [second]);
    dispatchTouch(rows[0], 'touchend', [], [first]);
  });

  it('permanently disqualifies long-press after native scroll and hints only the row under finger', () => {
    const { rows, scroller } = create();
    const touch = { identifier: 9, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [touch]);
    const moved = { ...touch, clientY: 90 };
    dispatchTouch(rows[0], 'touchmove', [moved]);

    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn((_x: number, y: number) => (y > 100 ? rows[2] : rows[1])),
    });
    scroller.scrollTop = 20;
    scroller.dispatchEvent(new Event('scroll'));
    const latestMove = { ...touch, clientY: 130 };
    dispatchTouch(rows[0], 'touchmove', [latestMove]);
    vi.advanceTimersByTime(16);

    expect(rows[2].closest('.playlist-entry')?.classList.contains('is-touch-scroll-hint')).toBe(
      true,
    );
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS + 200);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();

    dispatchTouch(rows[0], 'touchend', [], [latestMove]);
    expect(document.querySelector('.is-touch-scroll-hint')).toBeNull();
  });

  it('does not re-arm long-press after the finger crosses the movement threshold and stops', () => {
    const { list, rows } = create();
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const touch = { identifier: 10, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [touch]);
    const moved = { ...touch, clientY: 29 };
    dispatchTouch(rows[0], 'touchmove', [moved]);

    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS + 500);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();

    dispatchTouch(rows[0], 'touchend', [], [moved]);

    const syntheticClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    rows[0].dispatchEvent(syntheticClick);
    expect(syntheticClick.defaultPrevented).toBe(true);
    expect(rowClick).not.toHaveBeenCalled();

    const ordinaryClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    rows[0].dispatchEvent(ordinaryClick);
    expect(ordinaryClick.defaultPrevented).toBe(false);
    expect(rowClick).toHaveBeenCalledTimes(1);
  });

  it('never arms a contact that starts while scroll momentum is settling', () => {
    const { list, rows, scroller } = create();
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    scroller.scrollTop = 20;
    scroller.dispatchEvent(new Event('scroll'));

    const touch = { identifier: 25, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [touch]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS + 500);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();

    dispatchTouch(rows[0], 'touchend', [], [touch]);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    rows[0].dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('removes an active touch drag on touchcancel without committing', () => {
    const { commit, rows } = create();
    const touch = { identifier: 26, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [touch]);
    vi.advanceTimersByTime(PLAYLIST_LONG_PRESS_MS);
    expect(document.querySelector('.playlist-reorder-ghost')).not.toBeNull();

    dispatchTouch(rows[0], 'touchcancel', [], [touch]);
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    expect(document.body.classList.contains('playlist-reorder-active')).toBe(false);
    expect(commit).not.toHaveBeenCalled();
  });

  it('keeps an ordinary row tap unsuppressed', () => {
    const { list, rows } = create();
    const rowClick = vi.fn();
    list.addEventListener('click', rowClick);
    const touch = { identifier: 27, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [touch]);
    dispatchTouch(rows[0], 'touchend', [], [touch]);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    rows[0].dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(rowClick).toHaveBeenCalledTimes(1);
  });

  it('does not reveal a touch-scroll hint for a tap without actual scrolling', () => {
    const { rows } = create();
    const touch = { identifier: 11, clientX: 140, clientY: 20 };
    dispatchTouch(rows[0], 'touchstart', [touch]);
    dispatchTouch(rows[0], 'touchend', [], [touch]);
    vi.advanceTimersByTime(32);

    expect(document.querySelector('.is-touch-scroll-hint')).toBeNull();
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
  });

  it('shows all handles for exactly two seconds after an add notification', () => {
    const { controller, list } = create();
    controller.notifyItemsAdded();
    expect(list.classList.contains('show-reorder-hints')).toBe(true);

    vi.advanceTimersByTime(PLAYLIST_REORDER_HINT_MS - 1);
    expect(list.classList.contains('show-reorder-hints')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(list.classList.contains('show-reorder-hints')).toBe(false);
  });

  it('shows the two-second hint on every visible playlist-tab entry', () => {
    const { controller, list } = create();

    controller.notifyPlaylistEntered();
    expect(list.classList.contains('show-reorder-hints')).toBe(true);

    vi.advanceTimersByTime(PLAYLIST_REORDER_HINT_MS);
    expect(list.classList.contains('show-reorder-hints')).toBe(false);
  });

  it('defers an add hint while hidden and shows it on the next playlist entry', () => {
    const { controller, list, setVisible } = create(true, false);
    controller.notifyItemsAdded();
    expect(list.classList.contains('show-reorder-hints')).toBe(false);

    setVisible(true);
    controller.notifyPlaylistEntered();
    expect(list.classList.contains('show-reorder-hints')).toBe(true);
  });

  it('auto-scrolls the tab body near the visible bottom edge', () => {
    const { list, scroller } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 198);

    vi.advanceTimersByTime(64);
    expect(scroller.scrollTop).toBeGreaterThan(0);
    dispatchPointer(handle, 'pointerup', 198);
  });

  it('stops auto-scrolling on the first frame after the pointer returns to the middle', () => {
    const { list, scroller } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 198);
    vi.advanceTimersByTime(160);
    const scrolled = scroller.scrollTop;
    expect(scrolled).toBeGreaterThan(0);

    dispatchPointer(handle, 'pointermove', 100);
    vi.advanceTimersByTime(1_000);
    expect(scroller.scrollTop).toBe(scrolled);

    // Re-entering an already armed edge resumes immediately.
    dispatchPointer(handle, 'pointermove', 198);
    vi.advanceTimersByTime(64);
    expect(scroller.scrollTop).toBeGreaterThan(scrolled);
    dispatchPointer(handle, 'pointerup', 198);
  });

  it.each([
    ['bottom', 190, 194, 120, 198],
    ['top', 6, 2, 100, 1],
  ])(
    'never auto-scrolls just because the drag began on the %s visible row',
    (_edge, grabY, jitterY, middleY, edgeY) => {
      const { list, scroller } = create();
      scroller.scrollTop = 300;
      const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
      dispatchPointer(handle, 'pointerdown', grabY);
      vi.advanceTimersByTime(500);
      expect(scroller.scrollTop).toBe(300);

      // Hand tremor inside the zone is not a request to scroll.
      dispatchPointer(handle, 'pointermove', jitterY);
      vi.advanceTimersByTime(500);
      expect(scroller.scrollTop).toBe(300);

      // Leaving the zone arms it; coming back is a deliberate edge request.
      dispatchPointer(handle, 'pointermove', middleY);
      dispatchPointer(handle, 'pointermove', edgeY);
      vi.advanceTimersByTime(64);
      expect(scroller.scrollTop).not.toBe(300);
      dispatchPointer(handle, 'pointerup', edgeY);
    },
  );

  it('arms an edge-row grab once the pointer travels toward that edge', () => {
    const { list, scroller } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 182);
    vi.advanceTimersByTime(64);
    expect(scroller.scrollTop).toBe(0);
    dispatchPointer(handle, 'pointermove', 190);
    vi.advanceTimersByTime(64);
    expect(scroller.scrollTop).toBeGreaterThan(0);
    dispatchPointer(handle, 'pointerup', 190);
  });

  it('keeps the drop slot under a stationary pointer while the list scrolls', () => {
    const { list, rows, scroller } = create();
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    rows.forEach((row) => {
      const top = row.getBoundingClientRect().top;
      row.getBoundingClientRect = () => domRect(top - 200);
    });
    scroller.scrollTop = 200;
    scroller.dispatchEvent(new Event('scroll'));
    expect(
      Array.from(list.querySelectorAll<HTMLElement>('.playlist-entry')).map(
        (entry) => entry.dataset.queueItemId,
      ),
    ).toEqual([IDS.b, IDS.c, IDS.a]);
    dispatchPointer(handle, 'pointerup', 20);
  });

  it('does not treat a non-overlapping compact side navigation as a bottom obstruction', () => {
    const { list, scroller } = create();
    const sideNav = document.createElement('nav');
    sideNav.className = 'bottom-nav';
    sideNav.getBoundingClientRect = () =>
      ({
        top: 50,
        bottom: 400,
        left: 320,
        right: 420,
        width: 100,
        height: 350,
        x: 320,
        y: 50,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(sideNav);

    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    dispatchPointer(handle, 'pointermove', 120);

    vi.advanceTimersByTime(64);
    expect(scroller.scrollTop).toBe(0);
    dispatchPointer(handle, 'pointerup', 120);
  });

  it('does not start any reorder affordance without mutation authority', () => {
    const { commit, list, controller } = create(false);
    const handle = list.querySelector<HTMLElement>('.playlist-reorder-handle')!;
    dispatchPointer(handle, 'pointerdown', 20);
    controller.notifyItemsAdded();

    expect(commit).not.toHaveBeenCalled();
    expect(document.querySelector('.playlist-reorder-ghost')).toBeNull();
    expect(list.classList.contains('show-reorder-hints')).toBe(false);
  });
});
