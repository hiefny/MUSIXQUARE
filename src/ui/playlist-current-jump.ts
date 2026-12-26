import { t } from '../i18n/index.ts';
import type { QueueItemId } from '../types/index.ts';
import { getEffectiveScrollViewport, visibleScrollBounds } from './scroll-viewport.ts';
import { isInsideCollapsedReveal } from './reveal-panel.ts';

/** The row counts as gone once more than this share of it is out of view. */
const HIDDEN_SHARE_LIMIT = 0.5;

export interface PlaylistCurrentSelection {
  queueItemId: QueueItemId | null;
  subIndex: number;
}

interface PlaylistCurrentJumpOptions {
  panel: HTMLElement;
  list: HTMLElement;
  scrollContainer: HTMLElement;
  getSelection: () => PlaylistCurrentSelection;
  isVisible: () => boolean;
  isBlocked?: () => boolean;
  onActivate: (selection: Readonly<PlaylistCurrentSelection>) => void;
}

export interface PlaylistCurrentJumpController {
  afterRender: () => void;
  refresh: () => void;
  destroy: () => void;
}

function normalizeSubIndex(subIndex: number): number {
  return Number.isSafeInteger(subIndex) && subIndex >= 0 ? subIndex : -1;
}

function entryForQueueItem(list: HTMLElement, queueItemId: QueueItemId): HTMLElement | null {
  for (const child of list.children) {
    if (child instanceof HTMLElement && child.dataset.queueItemId === queueItemId) return child;
  }
  return null;
}

function targetForSelection(
  list: HTMLElement,
  selection: Readonly<PlaylistCurrentSelection>,
  allowParentFallback: boolean,
): HTMLElement | null {
  if (!selection.queueItemId) return null;
  const entry = entryForQueueItem(list, selection.queueItemId);
  if (!entry) return null;

  const subIndex = normalizeSubIndex(selection.subIndex);
  if (subIndex >= 0) {
    for (const subItem of entry.querySelectorAll<HTMLElement>('.sub-track-item[data-sub-index]')) {
      // A row in a folding list counts as gone: the locator uses the parent.
      if (Number(subItem.dataset.subIndex) === subIndex && !isInsideCollapsedReveal(subItem)) {
        return subItem;
      }
    }
    if (!allowParentFallback) return null;
  }

  return entry.querySelector<HTMLElement>('.track-item') ?? entry;
}

function createButton(panel: HTMLElement): HTMLButtonElement {
  panel.querySelector('#btn-playlist-current-track')?.remove();
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'btn-playlist-current-track';
  button.className = 'chat-scroll-down-btn playlist-current-jump-btn';
  button.setAttribute('aria-label', t('playlist.jump_to_current'));
  button.setAttribute('data-i18n-aria-label', 'playlist.jump_to_current');
  button.setAttribute('aria-controls', 'playlist-ui');
  button.setAttribute('aria-hidden', 'true');
  button.tabIndex = -1;
  button.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z"/></svg>';
  panel.appendChild(button);
  return button;
}

/**
 * Shows a chat-style locator only while more than half of the active queue
 * occurrence is outside the playlist viewport. The actual centering remains owned by
 * PlaylistFollowController so both automatic follow and explicit follow use the
 * same scaled-coordinate and reduced-motion policy.
 */
export function createPlaylistCurrentJumpController(
  options: PlaylistCurrentJumpOptions,
): PlaylistCurrentJumpController {
  const button = createButton(options.panel);
  const abortController = new AbortController();
  const { signal } = abortController;
  let frame = 0;
  let destroyed = false;

  function hideButton(): void {
    // Keep the current direction until the opacity/translate transition ends.
    // Removing `is-above` here would teleport an exiting top button to its
    // bottom anchor before the user can see the exit animation.
    button.classList.remove('show');
    button.setAttribute('aria-hidden', 'true');
    button.tabIndex = -1;
    if (document.activeElement === button) {
      options.panel.focus({ preventScroll: true });
    }
  }

  function showButton(direction: 'above' | 'below'): void {
    const shouldBeAbove = direction === 'above';
    const directionChanged = button.classList.contains('is-above') !== shouldBeAbove;
    button.classList.toggle('is-above', shouldBeAbove);
    if (!button.classList.contains('show') && directionChanged) {
      // Establish the new hidden anchor before starting its entrance. Without
      // this flush, a top-to-bottom direction change can collapse into one
      // style update and skip the translate portion of the entrance.
      void button.offsetWidth;
    }
    button.classList.add('show');
    button.setAttribute('aria-hidden', 'false');
    button.tabIndex = 0;
  }

  function refreshNow(): void {
    frame = 0;
    if (destroyed || !options.isVisible() || options.isBlocked?.()) {
      hideButton();
      return;
    }

    const selection = options.getSelection();
    if (!selection.queueItemId) {
      hideButton();
      return;
    }

    // Prefer the exact expanded sub-track. While its metadata row is still
    // loading, use the parent only to decide whether a locator is useful; the
    // click still asks the follow controller for the exact sub-index and remains
    // pending until that row exists.
    const target =
      targetForSelection(options.list, selection, false) ??
      targetForSelection(options.list, selection, true);
    if (!target) {
      hideButton();
      return;
    }

    const targetRect = target.getBoundingClientRect();
    const viewport = getEffectiveScrollViewport(options.scrollContainer);

    if (
      targetRect.height <= 0 ||
      viewport.heightCss <= 0 ||
      !Number.isFinite(viewport.top) ||
      !Number.isFinite(viewport.bottom)
    ) {
      hideButton();
      return;
    }

    const panelRect = options.panel.getBoundingClientRect();
    const topWithinPanel = (viewport.top - panelRect.top) / viewport.renderedScale + 16;
    button.style.setProperty('--playlist-current-jump-top', `${Math.max(16, topWithinPanel)}px`);

    // A share, not a length: a sub-track row is shorter than a track row. Less
    // than half cut, the row still shows its title, which the button would cover.
    // On phones the scroll padding also holds free space above the bottom
    // navigation, where a row still shows, so there its real edge counts.
    const pane = options.scrollContainer.getBoundingClientRect();
    const { bottom: uncovered } = visibleScrollBounds(options.scrollContainer);
    const bottom = uncovered < pane.bottom ? uncovered : viewport.bottom;
    const hiddenAbove = Math.max(0, viewport.top - targetRect.top);
    const hiddenBelow = Math.max(0, targetRect.bottom - bottom);
    if (hiddenAbove + hiddenBelow <= targetRect.height * HIDDEN_SHARE_LIMIT) {
      hideButton();
      return;
    }

    showButton(hiddenAbove > hiddenBelow ? 'above' : 'below');
  }

  function scheduleRefresh(): void {
    if (destroyed || frame) return;
    frame = window.requestAnimationFrame(refreshNow);
  }

  options.scrollContainer.addEventListener('scroll', scheduleRefresh, {
    passive: true,
    signal,
  });
  window.addEventListener('resize', scheduleRefresh, { passive: true, signal });
  window.addEventListener('orientationchange', scheduleRefresh, {
    passive: true,
    signal,
  });
  button.addEventListener(
    'click',
    () => {
      if (!button.classList.contains('show') || options.isBlocked?.()) return;
      const selection = options.getSelection();
      if (!selection.queueItemId) return;
      hideButton();
      options.onActivate(selection);
      scheduleRefresh();
    },
    { signal },
  );

  const resizeObserver =
    typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleRefresh) : null;
  resizeObserver?.observe(options.scrollContainer);
  resizeObserver?.observe(options.list);
  scheduleRefresh();

  return {
    afterRender: scheduleRefresh,
    refresh: scheduleRefresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      abortController.abort();
      resizeObserver?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      button.remove();
    },
  };
}
