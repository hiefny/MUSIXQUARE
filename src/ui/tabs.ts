/**
 * MUSIXQUARE — Tab Navigation
 *
 * Manages: Tab switching (mobile bottom nav & desktop grid).
 */

import { log } from '../core/log.ts';
import { DESKTOP_LAYOUT_QUERY, isDesktopLayout } from '../core/layout-breakpoints.ts';
import { bus } from '../core/events.ts';
import { getFullscreenElement } from '../core/fullscreen.ts';
import { setElementInertForOwner } from '../core/inert-ownership.ts';
import { isPlaybackModeYouTube } from '../player/ownership.ts';
import { setManagedTimer } from '../core/timers.ts';
import { animateTransition, refreshTitleMarquee, runWithoutViewTransitions } from './dom.ts';
import { scrollToWithPreferredMotion } from './scroll-motion.ts';

// ─── Tab Switching ───────────────────────────────────────────────

/**
 * The compact sidebar's icon row (360px tall and below) hides the Help tab and
 * shows Help beside the role badge instead, so keyboard navigation counts
 * only the tabs the layout shows.
 */
function isShownTab(tab: Element): boolean {
  return getComputedStyle(tab).display !== 'none';
}

/** Whether the layout stacks the tabs: the compact sidebar, except its icon row. */
function isTabListVertical(tabList: Element): boolean {
  return getComputedStyle(tabList).flexDirection === 'column';
}

/** The tab list is horizontal by default, so only the sidebar needs saying. */
function syncTabListOrientation(): void {
  const tabList = document.querySelector('.bottom-nav');
  if (!tabList) return;
  if (isTabListVertical(tabList)) tabList.setAttribute('aria-orientation', 'vertical');
  else tabList.removeAttribute('aria-orientation');
}

/**
 * YouTube mode keeps the Play panel rendered behind the other tabs so the video
 * goes on (css/style.css), and there its fullscreen button and the player still
 * took Tab. Inert only stops focus and assistive technology, not playback. The
 * wide dashboard shows the panel beside every tab, so it stays reachable there.
 */
function syncPlayPanelReach(): void {
  const panel = document.getElementById('tab-play');
  if (!panel) return;
  const hidden = !panel.classList.contains('active') && !isDesktopLayout();
  setElementInertForOwner(panel, 'hidden-tab', hidden, { ariaHidden: false });
}

/** The settings pill chosen on the wide dashboard, until a tab is chosen after it. */
let _dashboardSubtab: string | null = null;

export function switchTab(tabId: string, options: { keepChatDrawer?: boolean } = {}): void {
  _dashboardSubtab = null;
  animateTransition(
    () => {
      document.querySelectorAll('.tab-content').forEach((el) => el.classList.remove('active'));
      document.querySelectorAll('.nav-item').forEach((el) => {
        el.classList.remove('active');
        el.setAttribute('aria-selected', 'false');
        el.setAttribute('tabindex', '-1');
      });
      const tabEl = document.getElementById(`tab-${tabId}`);
      if (tabEl) tabEl.classList.add('active');
      syncPlayPanelReach();
      const skipLink = document.querySelector<HTMLAnchorElement>('.skip-link');
      if (skipLink && tabEl) skipLink.href = `#${tabEl.id}`;
      // Select nav item by data-tab attribute instead of index to avoid
      // DOM-order coupling with the hardcoded array.
      const navItem = document.querySelector(`.nav-item[data-tab="${tabId}"]`);
      if (navItem) {
        navItem.classList.add('active');
        navItem.setAttribute('aria-selected', 'true');
        navItem.setAttribute('tabindex', '0');
        // A selected tab the layout hides (Help in the icon row) cannot take
        // focus, so the first shown tab keeps the tab list in the Tab order.
        if (!isShownTab(navItem)) {
          Array.from(document.querySelectorAll('.bottom-nav .nav-item[data-tab]'))
            .find(isShownTab)
            ?.setAttribute('tabindex', '0');
        }
      }

      // Help in the icon row is a plain button that shows only by its colour
      // that its view is the one on screen.
      const compactHelp = document.getElementById('btn-help-compact');
      if (tabId === 'guide') compactHelp?.setAttribute('aria-current', 'true');
      else compactHelp?.removeAttribute('aria-current');

      // Gesture-owning views use this generic lifecycle signal to cancel input
      // immediately when their mobile/tablet panel becomes inactive.
      bus.emit('ui:tab-changed', tabId);

      if (tabId === 'settings') {
        bus.emit('ui:settings-tab-opened');
      }

      if (tabId === 'connect') {
        bus.emit('ui:connect-tab-opened');
      }

      if (tabId === 'playlist') {
        bus.emit('ui:playlist-tab-opened');
      }

      if (tabId === 'play') {
        refreshTitleMarquee();
        setManagedTimer(
          'tab-play-check',
          () => {
            if (isPlaybackModeYouTube()) {
              bus.emit('youtube:refresh-display');
            }
            bus.emit('ui:visualizer-check');
          },
          50,
        );
      }

      if (tabEl) bus.emit('ui:scrollbar-reveal', tabEl);

      if (!options.keepChatDrawer) bus.emit('ui:close-chat-drawer');
    },
    { preserveHeader: true },
  );
}

/**
 * Pressing the tab already open returns it to its top. The panel scrolls in the
 * compact layout and its body in the others and in the playlist, so both are
 * asked; the one that does not scroll stays as it is.
 */
function returnTabToTop(tabId: string): void {
  const panel = document.getElementById(`tab-${tabId}`);
  for (const scroller of [panel, panel?.querySelector<HTMLElement>('.tab-body')]) {
    if (scroller) scrollToWithPreferredMotion(scroller, 0);
  }
}

// ─── Layout Change ───────────────────────────────────────────────

/**
 * Connect and Help are tabs in the narrow layouts and settings subtabs on the
 * wide dashboard. Whichever was open stays open when a turned tablet or a
 * resized window changes the layout.
 */
function carryTabIntoDashboard(): void {
  _dashboardSubtab = null;
  const subtab = document.querySelector<HTMLElement>('.subtab-pill.active')?.dataset.subtab;
  switch (document.querySelector('.tab-content.active')?.id) {
    case 'tab-connect':
      bus.emit('ui:show-settings-subtab', 'connect');
      break;
    case 'tab-guide':
      bus.emit('ui:show-settings-subtab', 'help');
      break;
    case 'tab-settings':
      // Its narrow panel holds General and Audio, so either of them stays.
      if (subtab === 'connect' || subtab === 'help') {
        bus.emit('ui:show-settings-subtab', 'general');
      }
      break;
  }
}

/**
 * The dashboard shows everything at once, so only what the person last chose
 * there moves the tab: tracks being selected, or a settings pill.
 */
function carryDashboardIntoTab(): void {
  const subtab = _dashboardSubtab;
  _dashboardSubtab = null;
  // A fullscreen video lives in the Play panel, which another tab would hide.
  if (getFullscreenElement() || document.body.classList.contains('has-fake-fullscreen')) return;

  let tabId: string;
  if (document.querySelector('#tab-playlist .has-removal-selection')) tabId = 'playlist';
  else if (subtab === 'connect') tabId = 'connect';
  else if (subtab === 'help') tabId = 'guide';
  else if (subtab) tabId = 'settings';
  else return;
  if (document.getElementById(`tab-${tabId}`)?.classList.contains('active')) return;
  runWithoutViewTransitions(() => switchTab(tabId, { keepChatDrawer: true }));
}

// ─── Init ────────────────────────────────────────────────────────

export function initTabs(): void {
  const navItems = Array.from(
    document.querySelectorAll<HTMLElement>('.bottom-nav .nav-item[data-tab]'),
  );

  syncPlayPanelReach();
  syncTabListOrientation();
  window.addEventListener('resize', syncTabListOrientation);

  const skipLink = document.querySelector<HTMLAnchorElement>('.skip-link');
  if (skipLink && skipLink.dataset.skipLinkBound !== '1') {
    skipLink.dataset.skipLinkBound = '1';
    skipLink.addEventListener('click', (event) => {
      const target =
        document.querySelector<HTMLElement>('.tab-content.active') ||
        document.getElementById('tab-play');
      if (!target) return;

      event.preventDefault();
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus();
    });
  }

  // The wide dashboard's links past the playlist (css/style.css shows them
  // only there). Each names the column's element that takes focus.
  document.querySelectorAll<HTMLAnchorElement>('.skip-link-column').forEach((link) => {
    if (link.dataset.skipLinkBound === '1') return;
    link.dataset.skipLinkBound = '1';
    link.addEventListener('click', (event) => {
      event.preventDefault();
      document.querySelector<HTMLElement>(link.hash)?.focus();
    });
  });

  const activePanel = document.querySelector<HTMLElement>('.tab-content.active');
  if (skipLink && activePanel?.id) skipLink.href = `#${activePanel.id}`;

  // Maintain the roving tabindex required by the WAI-ARIA tabs pattern.
  navItems.forEach((el) => {
    el.setAttribute('role', 'tab');
    if (el.classList.contains('active')) {
      el.setAttribute('tabindex', '0');
      el.setAttribute('aria-selected', 'true');
    } else {
      el.setAttribute('tabindex', '-1');
      el.setAttribute('aria-selected', 'false');
    }
  });

  navItems.forEach((el) => {
    el.addEventListener('click', (event) => {
      // Pointer activation should not leave a persistent focus ring, while
      // keyboard/assistive-tech click activation must retain focus on the tab.
      if (event.detail > 0) {
        try {
          el.blur();
        } catch {
          /* ignore */
        }
      }
      if (el.classList.contains('active')) {
        if (el.dataset.tab) returnTabToTop(el.dataset.tab);
      } else {
        if (el.dataset.tab) switchTab(el.dataset.tab);
      }
    });

    // Arrow key navigation following WAI-ARIA tabs pattern, over the tabs the
    // layout shows. An arrow goes to the tab on its side of the screen, so a
    // right-to-left row runs the other way. Up and Down move only through the
    // stacked tabs; beside a row they go on scrolling the page. Past either end
    // of the stack the key stays with the browser, to leave the tabs on a TV.
    el.addEventListener('keydown', (e: KeyboardEvent) => {
      const shown = navItems.filter(isShownTab);
      const idx = shown.indexOf(el);
      if (idx === -1) return;
      const len = shown.length;
      let targetIdx: number;

      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowLeft': {
          const forward = (e.key === 'ArrowRight') === (getComputedStyle(el).direction !== 'rtl');
          targetIdx = (idx + (forward ? 1 : -1) + len) % len;
          break;
        }
        case 'ArrowDown':
        case 'ArrowUp':
          if (!el.parentElement || !isTabListVertical(el.parentElement)) return;
          targetIdx = idx + (e.key === 'ArrowDown' ? 1 : -1);
          if (targetIdx < 0 || targetIdx >= len) return;
          break;
        case 'Home':
          targetIdx = 0;
          break;
        case 'End':
          targetIdx = len - 1;
          break;
        default:
          return;
      }

      e.preventDefault();
      const target = shown[targetIdx]!;
      target.focus();
      if (target.dataset.tab) switchTab(target.dataset.tab);
    });
  });

  // The compact sidebar's icon row (360px tall and below) shows Help beside the role badge.
  const compactHelpBtn = document.getElementById('btn-help-compact');
  if (compactHelpBtn) {
    compactHelpBtn.addEventListener('click', () => {
      if (document.getElementById('tab-guide')?.classList.contains('active')) {
        returnTabToTop('guide');
      } else {
        switchTab('guide');
      }
    });
  }

  bus.on('ui:switch-tab', (tabId) => {
    switchTab(tabId);
  });
  bus.on('ui:settings-subtab-chosen', (subtab) => {
    _dashboardSubtab = subtab;
  });

  try {
    const desktopMql = window.matchMedia(DESKTOP_LAYOUT_QUERY);
    const refreshDesktopPanels = () => {
      syncPlayPanelReach();
      if (!desktopMql.matches) {
        carryDashboardIntoTab();
        return;
      }
      carryTabIntoDashboard();
      setManagedTimer(
        'tabs-desktop-panel-refresh',
        () => {
          if (isPlaybackModeYouTube()) {
            bus.emit('youtube:refresh-display');
          }
          bus.emit('ui:player-panel-visible');
          bus.emit('ui:visualizer-check');
          bus.emit('ui:scrollbar-relayout');
        },
        80,
      );
    };
    desktopMql.addEventListener('change', refreshDesktopPanels);
  } catch {
    /* matchMedia may be unavailable in tests or very old browsers. */
  }

  log.info('[Tabs] Initialized');
}
