/**
 * MUSIXQUARE — Setup Shared State & Helpers
 *
 * Shared module-level state, UI helper functions, onboarding slider,
 * desktop left-panel sync, and button rendering used by setup-host,
 * setup-guest, and setup (orchestrator).
 *
 * IMPORTANT: This file must NOT import from setup.ts, setup-host.ts,
 * or setup-guest.ts to avoid circular dependencies.
 */

import { t, type I18nKey } from '../i18n/index.ts';
import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { isCompactLandscape, viewportLengthToBodyCssPixels } from '../core/platform.ts';
import { DESKTOP_LAYOUT_QUERY } from '../core/layout-breakpoints.ts';
import { animateTransition, syncOverlayState, updateOverlayOpenClass } from './dom.ts';
import { isFocusLost } from './focus-target.ts';
import { hasHoverPointer, isHovered } from './hover-pointer.ts';
import { showToast } from './toast.ts';
import {
  updateRoleBadge,
  updateInviteCodeUI,
  showPlacementToastForChannel,
} from './player-controls.ts';
import { activateNoSleep } from '../core/wake-lock.ts';
import { selectStandardChannelButton } from './settings.ts';
import { setGuestQrScanBusy } from './setup-qr-spinner.ts';
import { setCurrentState } from '../core/aria-state.ts';

// ─── Constants ───────────────────────────────────────────────────
const TOTAL_OB_SLIDES = 4;
const OB_CAROUSEL_AUTOPLAY_DELAY_MS = 6000;
const OB_CAROUSEL_FIRST_DWELL_MS = 3000;
const OB_CAROUSEL_AUTOPLAY_TIMER = 'setup-ob-carousel-autoplay';
const OB_CAROUSEL_SWIPE_THRESHOLD_PX = 50;
/** What the slides give up first, one after the other (css/style.css). */
const OB_FIT_CLASSES = ['is-wide', 'is-tight'] as const;
const OB_NO_TEXT_ROOM_CLASS = 'has-no-text-room';
/** Space left under an error line that a short screen scrolls into view. */
const INLINE_ERROR_REVEAL_GAP_PX = 8;

export const BACK_SVG =
  '<svg viewBox="0 0 24 24"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z"/></svg>';

// ─── Shared State ────────────────────────────────────────────────

let _currentObSlide = 0;
let _setupOverlayEverShown = false;
let _pendingGuestRoleMode: number | null = null;
let _hostCodeFlowId = 0;
let _setupOverlayAbort: AbortController | null = null;
let _pendingAutoJoinCode: string | null = null;
let _obCarouselInitialized = false;
let _obCarouselUserStopped = false;
let _obCarouselHoverPaused = false;
let _obCarouselReducedMotion = false;
let _obCarouselHasAutoAdvanced = false;

// ─── State Accessors ─────────────────────────────────────────────

export function setCurrentObSlide(v: number): void {
  _currentObSlide = v;
}

export function getSetupOverlayEverShown(): boolean {
  return _setupOverlayEverShown;
}

export function getPendingGuestRoleMode(): number | null {
  return _pendingGuestRoleMode;
}
export function setPendingGuestRoleMode(v: number | null): void {
  _pendingGuestRoleMode = v;
}

export function getHostCodeFlowId(): number {
  return _hostCodeFlowId;
}
export function incrementHostCodeFlowId(): number {
  return ++_hostCodeFlowId;
}

export function getSetupOverlayAbort(): AbortController | null {
  return _setupOverlayAbort;
}
export function setSetupOverlayAbort(v: AbortController | null): void {
  _setupOverlayAbort = v;
}

export function getPendingAutoJoinCode(): string | null {
  return _pendingAutoJoinCode;
}
export function setPendingAutoJoinCode(v: string | null): void {
  _pendingAutoJoinCode = v;
}

/** Callback invoked when a role card is tapped in invite-link mode (set by setup-guest.ts) */
let _onInviteLinkRoleSelected: (() => void) | null = null;
export function setOnInviteLinkRoleSelected(fn: (() => void) | null): void {
  _onInviteLinkRoleSelected = fn;
}

// ─── Desktop Left Panel Sync ─────────────────────────────────────

let _desktopSyncedDiagram: HTMLElement | null = null;
let _desktopSyncedDiagramParent: HTMLElement | null = null;
let _desktopSyncedDiagramNextSibling: Node | null = null;
/** What the panel's header was last copied from. */
let _desktopHeaderHtml = '';

/** The setup screens stand side by side on a desktop and on a phone held sideways. */
function isWideSetupLayout(): boolean {
  return window.matchMedia(DESKTOP_LAYOUT_QUERY).matches || isCompactLandscape();
}

function _restoreDesktopDiagram(): void {
  if (_desktopSyncedDiagram && _desktopSyncedDiagramParent) {
    try {
      _desktopSyncedDiagramParent.insertBefore(
        _desktopSyncedDiagram,
        _desktopSyncedDiagramNextSibling || null,
      );
    } catch {
      /* ignore */
    }
  }
  _desktopSyncedDiagram = null;
  _desktopSyncedDiagramParent = null;
  _desktopSyncedDiagramNextSibling = null;
  const hc = document.getElementById('desktop-step-header');
  const dc = document.getElementById('desktop-diagram-area');
  if (hc) hc.replaceChildren();
  if (dc) dc.replaceChildren();
  _desktopHeaderHtml = '';
}

export function syncDesktopLeftPanel(): void {
  const headerContainer = document.getElementById('desktop-step-header');
  const diagramContainer = document.getElementById('desktop-diagram-area');
  if (!headerContainer || !diagramContainer) return;

  if (!isWideSetupLayout()) {
    _restoreDesktopDiagram();
    return;
  }

  const areas: Array<{ id: string; diagram: (el: HTMLElement) => HTMLElement | null }> = [
    { id: 'setup-welcome-area', diagram: () => document.getElementById('ob-slider-area') },
    {
      id: 'setup-role-area',
      diagram: (el) => el.querySelector('.setup-graphic-container') as HTMLElement | null,
    },
    {
      id: 'setup-join-area',
      diagram: (el) => el.querySelector('.setup-guest-qr-stage') as HTMLElement | null,
    },
    { id: 'setup-auto-join-area', diagram: () => document.getElementById('ob-slider-area') },
    {
      id: 'setup-code-area',
      diagram: (el) => el.querySelector('.setup-host-invite-stage') as HTMLElement | null,
    },
  ];

  let visibleArea: (typeof areas)[number] | null = null;
  let areaEl: HTMLElement | null = null;
  for (const area of areas) {
    const el = document.getElementById(area.id) as HTMLElement | null;
    if (!el || el.style.display === 'none') continue;
    visibleArea = area;
    areaEl = el;
    break;
  }

  // Moving a node out and back restarts its CSS animations and cancels its
  // transitions, e.g. the host QR spinner and crossfade when the code
  // arrives. While the same area stays visible, keep its diagram mounted.
  const keepDiagram =
    areaEl !== null &&
    _desktopSyncedDiagram !== null &&
    _desktopSyncedDiagramParent !== null &&
    _desktopSyncedDiagram.parentElement === diagramContainer &&
    areaEl.contains(_desktopSyncedDiagramParent);

  if (!keepDiagram) {
    if (_desktopSyncedDiagram && _desktopSyncedDiagramParent) {
      try {
        _desktopSyncedDiagramParent.insertBefore(
          _desktopSyncedDiagram,
          _desktopSyncedDiagramNextSibling || null,
        );
      } catch {
        /* ignore */
      }
      _desktopSyncedDiagram = null;
      _desktopSyncedDiagramParent = null;
      _desktopSyncedDiagramNextSibling = null;
    }
    diagramContainer.replaceChildren();
  }
  // An unchanged header stays, with the keyboard focus its title may hold.
  const headerHtml = areaEl?.querySelector('.setup-header-text')?.innerHTML ?? '';
  if (headerHtml !== _desktopHeaderHtml || !headerContainer.firstChild) {
    _desktopHeaderHtml = headerHtml;
    headerContainer.innerHTML = headerHtml;
    // An id belongs to the original alone; the copy only names its source.
    for (const el of headerContainer.querySelectorAll('[id]')) {
      el.setAttribute('data-copy-of', el.id);
      el.removeAttribute('id');
    }
  }
  if (!visibleArea || !areaEl) return;

  if (keepDiagram) return;
  const diagramEl = visibleArea.diagram(areaEl);
  if (diagramEl) {
    _desktopSyncedDiagramParent = diagramEl.parentElement as HTMLElement | null;
    _desktopSyncedDiagramNextSibling = diagramEl.nextSibling;
    _desktopSyncedDiagram = diagramEl;
    diagramContainer.appendChild(diagramEl);
  }
}

// ─── Setup Helpers ───────────────────────────────────────────────

export function setupEl(id: string): HTMLElement | null {
  return document.getElementById(id);
}

function scheduleSetupScrollbarReveal(): void {
  setManagedTimer(
    'setup-scrollbar-reveal',
    () => {
      const overlay = setupEl('setup-overlay');
      if (overlay?.classList.contains('active')) bus.emit('ui:scrollbar-reveal', overlay);
    },
    0,
  );
}

function hasTerminalSetupBootFailure(): boolean {
  const root = document.documentElement;
  if (root.classList.contains('setup-boot-failed')) {
    // A failed boot is terminal for this document. Lift a guard left with it:
    // the guard's rules outrank the failure surface's and would hide Retry.
    document.body?.classList.add('fouc-loaded');
    root.classList.remove('setup-boot-block');
    return true;
  }
  if (!root.classList.contains('setup-boot-block')) return false;

  const failure = setupEl('bootstrap-failure');
  if (!failure) return false;
  try {
    const style = getComputedStyle(failure);
    if (
      style.display === 'none' ||
      style.visibility !== 'visible' ||
      Number.parseFloat(style.opacity || '0') <= 0
    ) {
      return false;
    }
  } catch {
    return false;
  }

  // Promote the parser/CSS-only timeout into the same terminal ownership used
  // by the current runtime. Keep the body visible when removing the animation
  // owner so a late bootstrap cannot turn the retry surface blank or inert.
  document.body?.classList.add('fouc-loaded');
  root.classList.add('setup-boot-failed');
  root.classList.remove('setup-boot-block');
  return true;
}

export function showSetupOverlay(): void {
  if (hasTerminalSetupBootFailure()) return;

  animateTransition(() => {
    // A bootstrap failure is terminal for this document. A late locale import
    // or ViewTransition callback must never cover/inert the reload surface.
    if (hasTerminalSetupBootFailure()) return;

    const ov = setupEl('setup-overlay');
    if (ov) ov.classList.add('active');
    updateOverlayOpenClass();
    try {
      document.body?.classList.add('fouc-loaded');
      document.documentElement.classList.remove('setup-boot-block');
    } catch {
      /* ignore */
    }
    _setupOverlayEverShown = true;
    scheduleSetupScrollbarReveal();
    scheduleObCarouselAutoplay();
  });
}

export function hideSetupOverlay(): void {
  activateNoSleep();
  clearObCarouselAutoplayTimer();
  if (_setupOverlayAbort) {
    _setupOverlayAbort.abort();
    _setupOverlayAbort = null;
  }
  _unsubscribeAutoJoinLanguage?.();
  _unsubscribeAutoJoinLanguage = null;

  const overlay = setupEl('setup-overlay');
  const heldFocus = !!overlay?.contains(document.activeElement);
  if (overlay) overlay.classList.remove('active');
  updateOverlayOpenClass();
  if (heldFocus) {
    // The start button goes with the overlay. The app's open tab takes its
    // focus, once the page behind is reachable again.
    syncOverlayState();
    document.querySelector<HTMLElement>('.tab-content.active')?.focus({ preventScroll: true });
  }
  try {
    document.documentElement.classList.remove('setup-boot-block');
  } catch {
    /* ignore */
  }
  try {
    requestAnimationFrame(() => {
      try {
        void document.documentElement.offsetHeight;
      } catch {
        /* ignore */
      }
    });
  } catch {
    /* ignore */
  }

  // Trigger entrance OUTSIDE animateTransition so CSS transitions work
  // (startViewTransition snapshots can swallow CSS transitions)
  requestAnimationFrame(() => bus.emit('setup:app-entrance'));
}

// Bare DOM-toggling primitives. Callers that change MULTIPLE areas in
// a row (role flow entry, welcome return, etc.) wrap the batch in a single
// animateTransition(), so the areas change in one update of one snapshot.
export function setupShowCodeArea(show: boolean): void {
  const box = setupEl('setup-code-area');
  const becameVisible = !!box && show && box.style.display !== 'flex';
  if (box) box.style.display = show ? 'flex' : 'none';
  syncDesktopLeftPanel();
  if (becameVisible) scheduleSetupScrollbarReveal();
}

export function setupSetCode(code: string): void {
  // Commit the room code directly, without a view transition: setup-host
  // starts the room QR's CSS crossfade right after, and a transition's old
  // image would hold that crossfade's first frame (the placeholder QR and
  // '------') over the live one.
  const el = setupEl('setup-code');
  if (el) {
    if (el.tagName === 'INPUT') (el as HTMLInputElement).value = code || '------';
    else el.textContent = code || '------';
  }
  // The code comes seconds after the step was read out. Digit by digit, or
  // screen readers say one six-digit number.
  const status = setupEl('setup-host-code-status');
  if (status) {
    status.textContent = code
      ? `${t('setup.enter_code_connect')} ${Array.from(code).join(' ')}`
      : '';
  }
  setupShowCodeArea(!!code);
}

export function setupShowJoinArea(show: boolean): void {
  const el = setupEl('setup-join-area');
  const becameVisible = !!el && show && el.style.display !== 'flex';
  if (el) el.style.display = show ? 'flex' : 'none';
  syncDesktopLeftPanel();
  if (becameVisible) scheduleSetupScrollbarReveal();
}

export function setupShowAutoJoinArea(show: boolean): void {
  const el = setupEl('setup-auto-join-area');
  const becameVisible = !!el && show && el.style.display !== 'flex';
  if (el) el.style.display = show ? 'flex' : 'none';
  syncDesktopLeftPanel();
  if (show) scheduleObCarouselAutoplay();
  if (becameVisible) scheduleSetupScrollbarReveal();
}

/**
 * The first screen and an invite link's Start screen show one set of intro
 * slides, which moves to the one that opens. Call it while no step shows: the
 * wide layout has given the slides back from its left panel then.
 */
export function setupPlaceCarousel(screen: 'welcome' | 'invite'): void {
  const slider = setupEl('ob-slider-area');
  if (!slider) return;
  const above = setupEl(screen === 'invite' ? 'setup-auto-join-error' : 'setup-welcome-header');
  if (above && above.nextElementSibling !== slider) above.after(slider);
  slider.hidden = false;
}

/** A header line, with its copy while the wide layout's left panel shows one. */
function setupLineAndCopy(id: string): NodeListOf<HTMLElement> {
  return document.querySelectorAll<HTMLElement>(`#${id}, [data-copy-of="${id}"]`);
}

let _autoJoinCode = '';
let _unsubscribeAutoJoinLanguage: (() => void) | null = null;

export function setupSetAutoJoinCode(code: string): void {
  _autoJoinCode = code;
  // The line follows a late language file until the screen goes (hideSetupOverlay).
  _unsubscribeAutoJoinLanguage ??= bus.on('i18n:changed', refreshAutoJoinSubtitle);
  refreshAutoJoinSubtitle();
}

// The line carries the code, which a data-i18n key cannot.
function refreshAutoJoinSubtitle(): void {
  if (!_autoJoinCode) return;
  setupLineAndCopy('setup-auto-join-subtitle').forEach((el) => {
    el.textContent = t('setup.join_session_subtitle', { code: _autoJoinCode });
  });
}

/** Devices join before Start. The line that asked for them then counts them, as the Connect tab does. */
let _hostDeviceCount = 1;

function refreshHostDevices(): void {
  const count =
    1 + getState('network.connectedPeers').filter((peer) => peer.status === 'connected').length;
  const askingText = t('setup.connect_devices');
  const text = count > 1 ? t('connect.device_list', { count }) : askingText;
  setupLineAndCopy('setup-host-devices').forEach((el) => {
    el.style.minHeight = '';
    el.setAttribute('data-i18n', 'setup.connect_devices');
    el.textContent = askingText;
    if (count <= 1) return;
    // The count is often a line shorter. Keep the height of the asking line,
    // so the QR below does not move while someone scans it.
    const askingHeight = el.offsetHeight;
    if (askingHeight > 0) el.style.minHeight = `${askingHeight}px`;
    el.removeAttribute('data-i18n');
    el.textContent = text;
  });
  if (count === _hostDeviceCount) return;
  _hostDeviceCount = count;
  const status = setupEl('setup-host-code-status');
  if (status && count > 1) status.textContent = text;
}

export function setupShowRoleArea(show: boolean): void {
  const el = setupEl('setup-role-area');
  const becameVisible = !!el && show && el.style.display !== 'flex';
  if (el) el.style.display = show ? 'flex' : 'none';
  syncDesktopLeftPanel();
  if (becameVisible) scheduleSetupScrollbarReveal();
}

export function setupShowWelcome(show: boolean): void {
  const el = setupEl('setup-welcome-area');
  const becameVisible = !!el && show && el.style.display !== 'flex';
  if (el) el.style.display = show ? 'flex' : 'none';
  syncDesktopLeftPanel();
  if (show) scheduleObCarouselAutoplay();
  else clearObCarouselAutoplayTimer();
  if (becameVisible) scheduleSetupScrollbarReveal();
}

export function setupSetGuestJoinBusy(busy: boolean): void {
  const input = setupEl('setup-join-code') as HTMLInputElement | null;
  if (input) input.disabled = !!busy;

  const scanButton = setupEl('btn-setup-qr-scan') as HTMLButtonElement | null;
  if (scanButton) {
    scanButton.disabled = !!busy;
    setGuestQrScanBusy(scanButton, !!busy);
  }

  const grid = setupEl('setup-role-grid') as HTMLElement | null;
  if (grid) {
    grid.style.pointerEvents = busy ? 'none' : 'auto';
    grid.style.opacity = busy ? '0.6' : '1';
  }
}

/**
 * Scroll the step just far enough to show an error line that a short screen
 * leaves behind the actions bar. A line that already shows moves nothing.
 */
function revealInlineError(error: HTMLElement): void {
  const area = error.closest<HTMLElement>('[data-custom-scroll]');
  if (!area || error.hidden) return;
  const covered = viewportLengthToBodyCssPixels(
    error.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom,
  );
  if (covered > 0) area.scrollTop += covered + INLINE_ERROR_REVEAL_GAP_PX;
}

function setupSetInlineError(id: string, message: string | null): void {
  const error = setupEl(id);
  if (!error) return;
  const normalized = typeof message === 'string' ? message.trim() : '';
  error.textContent = normalized;
  error.hidden = normalized.length === 0;
  // The next frame: the caller focuses the field after this, which scrolls the
  // step to the field alone, and puts its new actions in the bar.
  if (normalized) requestAnimationFrame(() => revealInlineError(error));
}

export function setupSetHostError(message: string | null): void {
  setupSetInlineError('setup-host-error', message);
}

/**
 * Show or clear the line under the join code. `invalid` says the typed code
 * itself is wrong (the six-digit check, a code no room answers): only then is
 * the field marked invalid, which also turns its underline red. A connection,
 * room or server failure paints only the line (owner decision 2026-11-03).
 * The invite screen has no field, so its line never marks the input.
 */
export function setupSetGuestJoinError(
  message: string | null,
  inviteLink = false,
  invalid = false,
): void {
  setupSetInlineError('setup-guest-error', inviteLink ? null : message);
  setupSetInlineError('setup-auto-join-error', inviteLink ? message : null);
  // The line takes its height from the slides below it.
  fitObSlides();

  const input = setupEl('setup-join-code');
  if (input) {
    if (message && !inviteLink && invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
}

export function setupHighlightJoinRole(mode: number | null): void {
  const opts = document.querySelectorAll<HTMLElement>('#setup-role-grid .ch-opt[data-join-ch]');
  opts.forEach((option) => {
    const selected = mode !== null && Number(option.dataset.joinCh) === mode;
    option.classList.toggle('selected', selected);
    option.setAttribute('aria-pressed', String(selected));
  });

  const speakers = document.querySelectorAll<HTMLElement>('.setup-graphic-svg .graphic-speaker');
  speakers.forEach((el) => {
    el.classList.toggle('active', Number(el.dataset.roleMode) === mode);
  });
}

// ─── Button Rendering ────────────────────────────────────────────

interface SetupButton {
  id: string;
  /** Labels are keys, so a language that arrives while the step shows reaches them. */
  textKey?: I18nKey;
  html?: string;
  ariaLabelKey?: I18nKey;
  kind?: 'primary' | 'secondary' | 'icon-only';
  disabled?: boolean;
  onClick?: (() => void) | null;
}

type SetupActionsLayout = 'row' | 'vertical' | 'horizontal-with-back';

// Bumped by every render, so a render queued for a transition never
// overwrites buttons rendered after it was queued.
let _actionsRenderGeneration = 0;

export function setupRenderActions(
  buttons: SetupButton[],
  layout: SetupActionsLayout = 'row',
): void {
  _actionsRenderGeneration += 1;
  renderSetupActions(buttons, layout);
}

/**
 * Swap the actions in the same View Transition as the setup areas. Rendered
 * before the outgoing snapshot, a different button count re-centers the old
 * middle block and the buttons change outside the crossfade. `onRendered`
 * runs once the new buttons exist.
 */
export function setupRenderActionsInTransition(
  buttons: SetupButton[],
  layout: SetupActionsLayout = 'row',
  onRendered?: () => void,
): void {
  const generation = ++_actionsRenderGeneration;
  animateTransition(() => {
    if (generation !== _actionsRenderGeneration) return;
    renderSetupActions(buttons, layout);
    onRendered?.();
  });
}

const SETUP_AREA_IDS = [
  'setup-welcome-area',
  'setup-role-area',
  'setup-join-area',
  'setup-auto-join-area',
  'setup-code-area',
];

/** The title of the step on screen: wide layouts show a copy in the left panel. */
function visibleSetupHeading(): HTMLElement | null {
  const copy = document.querySelector<HTMLElement>('#desktop-step-header h2');
  if (copy) return copy;
  const area = SETUP_AREA_IDS.map(setupEl).find(
    (el) => el && el.style.display !== 'none' && (!el.hidden || el.style.display !== ''),
  );
  return area?.querySelector<HTMLElement>('h2') ?? null;
}

let _actionsHeadingText = '';

/**
 * New actions replace the button that was just pressed, and keyboard focus
 * goes with it. The same button takes it back when it is still there and
 * usable. Otherwise the new step's title does, which reads the step out and
 * opens no phone keyboard. A step that did not change moves nobody.
 */
function keepSetupFocus(area: HTMLElement, pressedId: string | null): void {
  const heading = visibleSetupHeading();
  const headingText = heading?.textContent?.trim() ?? '';
  const isNewStep = _actionsHeadingText !== '' && headingText !== _actionsHeadingText;
  _actionsHeadingText = headingText;
  // Safari does not focus a button that is tapped or clicked.
  if (pressedId === null && !(isNewStep && isFocusLost())) return;

  const same = Array.from(area.querySelectorAll('button')).find(
    (button) => button.id === pressedId && !button.disabled,
  );
  if (same) {
    same.focus({ preventScroll: true });
    return;
  }
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function renderSetupActions(buttons: SetupButton[], layout: SetupActionsLayout): void {
  const area = setupEl('setup-actions');
  if (!area) return;
  const pressed = document.activeElement;
  const pressedId = pressed && area.contains(pressed) ? pressed.id : null;
  area.replaceChildren();

  area.classList.remove('vertical', 'horizontal-with-back');
  if (layout === 'vertical') area.classList.add('vertical');
  else if (layout === 'horizontal-with-back') area.classList.add('horizontal-with-back');

  buttons.forEach((btn) => {
    const b = document.createElement('button');
    b.id = btn.id;
    b.type = 'button';

    if (btn.kind === 'secondary') b.className = 'btn-ob-secondary';
    else if (btn.kind === 'icon-only') b.className = 'btn-ob-icon';
    else b.className = 'btn-ob-primary';

    if (btn.html) b.innerHTML = btn.html;
    else if (btn.textKey) {
      b.dataset.i18n = btn.textKey;
      b.textContent = t(btn.textKey);
    }
    if (btn.ariaLabelKey) {
      b.setAttribute('data-i18n-aria-label', btn.ariaLabelKey);
      b.setAttribute('aria-label', t(btn.ariaLabelKey));
    }

    if (btn.disabled) b.disabled = true;
    if (btn.onClick) b.addEventListener('click', btn.onClick);
    area.appendChild(b);
  });
  keepSetupFocus(area, pressedId);
}

// ─── Onboarding Slider ──────────────────────────────────────────

function clearObCarouselAutoplayTimer(): void {
  clearManagedTimer(OB_CAROUSEL_AUTOPLAY_TIMER);
}

function isObCarouselScreenVisible(): boolean {
  if (!setupEl('setup-overlay')?.classList.contains('active')) return false;
  const welcome = setupEl('setup-welcome-area');
  if (welcome && !welcome.hidden && welcome.style.display !== 'none') return true;
  return setupEl('setup-auto-join-area')?.style.display === 'flex';
}

function canScheduleObCarouselAutoplay(): boolean {
  return (
    _obCarouselInitialized &&
    !_obCarouselUserStopped &&
    !_obCarouselReducedMotion &&
    !_obCarouselHoverPaused &&
    !document.hidden &&
    isObCarouselScreenVisible()
  );
}

function updateObCarouselA11y(): void {
  const track = setupEl('ob-slider-track');
  const autoplayEligible = !_obCarouselUserStopped && !_obCarouselReducedMotion;
  if (track) track.setAttribute('aria-live', autoplayEligible ? 'off' : 'polite');

  // Each dot is named by its slide. While slides still rotate, a press also
  // stops the rotation, which the dot carries as its description.
  document.querySelectorAll<HTMLElement>('.ob-dot').forEach((dot, idx) => {
    dot.setAttribute(
      'aria-label',
      t('setup.carousel_dot_aria', { current: idx + 1, total: TOTAL_OB_SLIDES }),
    );
    if (autoplayEligible) dot.setAttribute('aria-describedby', 'ob-carousel-pause-hint');
    else dot.removeAttribute('aria-describedby');
  });
}

function scheduleObCarouselAutoplay(): void {
  // Give the already-visible first card a short introduction, independently
  // of the logo/greeting animation. Later cards keep their full reading time.
  // Every resume gets a fresh dwell, without catching up backgrounded slides.
  clearObCarouselAutoplayTimer();
  if (!canScheduleObCarouselAutoplay()) return;

  setManagedTimer(
    OB_CAROUSEL_AUTOPLAY_TIMER,
    () => {
      if (!canScheduleObCarouselAutoplay()) return;
      _obCarouselHasAutoAdvanced = true;
      nextObSlide(true);
    },
    _obCarouselHasAutoAdvanced ? OB_CAROUSEL_AUTOPLAY_DELAY_MS : OB_CAROUSEL_FIRST_DWELL_MS,
  );
}

function stopObCarouselForUser(): void {
  _obCarouselUserStopped = true;
  updateObCarouselA11y();
  clearObCarouselAutoplayTimer();
}

/** The screens that show the slides: the first one, and an invite link's. */
function obSlideAreas(): HTMLElement[] {
  return [setupEl('setup-welcome-area'), setupEl('setup-auto-join-area')].filter(
    (area) => area !== null,
  );
}

/**
 * On a small phone a long translation would end the slides' text, or push the
 * dots below it, under the actions. The text then takes the space at its
 * sides; next the picture gets smaller and all of it moves closer together.
 * Where that is not enough the picture and the title stand without the text,
 * which a screen reader still reads. Dots that alone have no room take no text
 * away: a swipe turns the slides, and the area scrolls. Under an error line
 * they do: what to do next stands there, and it needs the air.
 */
function fitObSlides(): void {
  const slides = setupEl('ob-slider-viewport');
  const dots = setupEl('ob-dots');
  const areas = obSlideAreas();
  for (const area of areas) area.classList.remove(...OB_FIT_CLASSES, OB_NO_TEXT_ROOM_CLASS);
  // The two-column layout shows the slides in the panel beside these areas.
  const area = areas.find((candidate) => candidate.contains(dots));
  if (!area?.clientHeight || !slides || !dots) return;
  const past = (element: Element): number =>
    element.getBoundingClientRect().bottom -
    area.getBoundingClientRect().top +
    area.scrollTop -
    area.clientHeight;
  for (const name of OB_FIT_CLASSES) {
    if (past(dots) <= 0) return;
    area.classList.add(name);
  }
  // The slides are as high as the longest of their four texts, whose last line
  // has about 3px of its own space below the letters.
  const hasError = !!area.querySelector(':scope > [role="alert"]:not([hidden])');
  if (past(dots) <= 0 || (!hasError && past(slides) <= 3)) return;
  area.classList.remove(...OB_FIT_CLASSES);
  area.classList.add(OB_NO_TEXT_ROOM_CLASS);
  if (past(dots) > 0) area.classList.add(...OB_FIT_CLASSES);
}

/**
 * Bind the welcome carousel for one setup-overlay lifetime.
 * Manual, focus, and touch interaction is a sticky stop for this welcome
 * visit. Hover and page visibility only suspend rotation temporarily.
 */
export function initObCarousel(signal: AbortSignal): void {
  clearObCarouselAutoplayTimer();
  _obCarouselInitialized = true;
  _obCarouselUserStopped = false;
  _obCarouselHoverPaused = false;
  _obCarouselHasAutoAdvanced = false;

  let reducedMotionQuery: MediaQueryList | null = null;
  try {
    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch {
    /* matchMedia is absent only in old or synthetic DOMs */
  }
  _obCarouselReducedMotion = reducedMotionQuery?.matches === true;

  const handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    _obCarouselReducedMotion = event.matches;
    updateObCarouselA11y();
    if (event.matches) clearObCarouselAutoplayTimer();
    else scheduleObCarouselAutoplay();
  };
  let removeReducedMotionListener = (): void => undefined;
  if (reducedMotionQuery) {
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', handleReducedMotionChange);
      removeReducedMotionListener = () =>
        reducedMotionQuery?.removeEventListener('change', handleReducedMotionChange);
    } else {
      reducedMotionQuery.addListener(handleReducedMotionChange);
      removeReducedMotionListener = () =>
        reducedMotionQuery?.removeListener(handleReducedMotionChange);
    }
  }

  const area = setupEl('ob-slider-area');
  const btnNext = setupEl('ob-next');
  const btnPrev = setupEl('ob-prev');

  btnNext?.addEventListener('click', () => nextObSlide(false), { signal });
  btnPrev?.addEventListener('click', () => prevObSlide(false), { signal });

  document.querySelectorAll<HTMLElement>('.ob-dot').forEach((dot) => {
    dot.addEventListener(
      'click',
      (event) => {
        const dotEl = (event.target as HTMLElement).closest('.ob-dot') as HTMLElement | null;
        const idx = Number.parseInt(dotEl?.dataset.idx ?? '', 10);
        if (Number.isNaN(idx)) return;
        stopObCarouselForUser();
        setCurrentObSlide(idx);
        updateObSlider();
      },
      { signal },
    );
  });

  area?.addEventListener(
    'mouseenter',
    () => {
      if (!hasHoverPointer()) return;
      _obCarouselHoverPaused = true;
      clearObCarouselAutoplayTimer();
    },
    { signal },
  );
  area?.addEventListener(
    'mouseleave',
    () => {
      _obCarouselHoverPaused = false;
      scheduleObCarouselAutoplay();
    },
    { signal },
  );
  area?.addEventListener('focusin', stopObCarouselForUser, { signal });

  let activeTouch: Touch | undefined;
  const viewport = setupEl('ob-slider-viewport');
  if (viewport) {
    viewport.addEventListener(
      'touchstart',
      (event) => {
        if (activeTouch) return;
        activeTouch = (event as TouchEvent).changedTouches[0];
        stopObCarouselForUser();
      },
      { passive: true, signal },
    );
    viewport.addEventListener(
      'touchend',
      (event) => {
        const ended = Array.from((event as TouchEvent).changedTouches).find(
          (touch) => touch.identifier === activeTouch?.identifier,
        );
        if (!activeTouch || !ended) return;
        const diff = activeTouch.clientX - ended.clientX;
        activeTouch = undefined;
        if (Math.abs(diff) > OB_CAROUSEL_SWIPE_THRESHOLD_PX) {
          // The next slide waits on the reading-end side: a swipe toward the
          // reading start brings it in (leftward, or rightward in a
          // right-to-left page).
          const towardNext = isObCarouselRtl() ? diff < 0 : diff > 0;
          if (towardNext) nextObSlide(false);
          else prevObSlide(false);
        }
      },
      { signal },
    );
    viewport.addEventListener(
      'touchcancel',
      (event) => {
        const changed = (event as TouchEvent).changedTouches;
        if (
          !changed?.length ||
          Array.from(changed).some((touch) => touch.identifier === activeTouch?.identifier)
        ) {
          activeTouch = undefined;
        }
      },
      { signal },
    );
  }

  document.addEventListener(
    'visibilitychange',
    () => {
      // Browsers may omit mouseleave/touchcancel while a page is backgrounded.
      // Normalize those transient inputs so a stale gesture cannot suppress
      // rotation forever or turn a late touchend into an accidental swipe.
      activeTouch = undefined;
      if (document.hidden) {
        _obCarouselHoverPaused = false;
        clearObCarouselAutoplayTimer();
        return;
      }

      _obCarouselHoverPaused = area !== null && isHovered(area);
      scheduleObCarouselAutoplay();
    },
    { signal },
  );

  // The slide's offset is mirrored in the other direction. Re-place the track
  // at once and without motion, so the slide in view stays and the track does
  // not sweep across the others.
  const directionObserver =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => placeObSliderWithoutMotion())
      : null;
  directionObserver?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['dir'],
  });

  // An area takes its size from the window, never from its content. Its first
  // size arrives before the first paint, and so does each later one.
  const hasResizeObserver = typeof ResizeObserver === 'function';
  const areaResize = hasResizeObserver ? new ResizeObserver(fitObSlides) : null;
  for (const slideArea of obSlideAreas()) areaResize?.observe(slideArea);
  // The app's fonts arrive after the first fit and change the size of the
  // texts. WebKit announces none of them, so watch the sizes themselves: the
  // titles too, which show a new font while the text below is left out.
  // Fitting changes these sizes as well, so it waits for the next frame.
  let refitFrame = 0;
  const textResize = hasResizeObserver
    ? new ResizeObserver(() => {
        cancelAnimationFrame(refitFrame);
        refitFrame = requestAnimationFrame(fitObSlides);
      })
    : null;
  document
    .querySelectorAll('#ob-slider-viewport, .ob-title, .setup-greeting-text')
    .forEach((element) => textResize?.observe(element));

  const unsubscribeLanguageChange = bus.on('i18n:changed', () => {
    // A language in the other writing direction moves the track the other
    // way; the current slide stays in view.
    placeObSliderWithoutMotion();
    fitObSlides();
    updateObCarouselA11y();
    refreshHostDevices();
  });
  const unsubscribeHostDevices = bus.on('state:network.connectedPeers', refreshHostDevices);

  const dispose = () => {
    directionObserver?.disconnect();
    areaResize?.disconnect();
    textResize?.disconnect();
    cancelAnimationFrame(refitFrame);
    unsubscribeLanguageChange();
    unsubscribeHostDevices();
    removeReducedMotionListener();
    clearObCarouselAutoplayTimer();
    _obCarouselInitialized = false;
    _obCarouselHoverPaused = false;
    activeTouch = undefined;
  };
  signal.addEventListener('abort', dispose, { once: true });
  if (signal.aborted) {
    dispose();
    return;
  }

  updateObCarouselA11y();
  scheduleObCarouselAutoplay();
  refreshHostDevices();
}

// The slides follow the document's direction: in a right-to-left page they
// run from right to left, so the track moves right to bring the next one in.
function isObCarouselRtl(): boolean {
  return document.documentElement.dir === 'rtl';
}

function placeObSliderWithoutMotion(): void {
  const track = setupEl('ob-slider-track') as HTMLElement | null;
  if (!track) return;
  const transition = track.style.transition;
  track.style.transition = 'none';
  updateObSlider();
  // Apply the jump before the transition comes back.
  void track.offsetWidth;
  track.style.transition = transition;
}

export function updateObSlider(): void {
  const track = setupEl('ob-slider-track');
  const dots = document.querySelectorAll('.ob-dot');
  if (!track) return;

  const sign = isObCarouselRtl() ? '' : '-';
  (track as HTMLElement).style.transform = `translateX(${sign}${_currentObSlide * 100}%)`;
  dots.forEach((dot, idx) => {
    setCurrentState(dot, idx === _currentObSlide);
  });

  // Fade in/out slide content
  const slides = track.querySelectorAll('.ob-slide');
  slides.forEach((slide, idx) => {
    const current = idx === _currentObSlide;
    slide.classList.toggle('active', current);
    slide.setAttribute('aria-hidden', String(!current));
    if (slide instanceof HTMLElement) slide.inert = !current;
    slide.toggleAttribute('inert', !current);
  });
}

function nextObSlide(isAuto = false): void {
  if (!isAuto) stopObCarouselForUser();
  if (_currentObSlide < TOTAL_OB_SLIDES - 1) _currentObSlide++;
  else _currentObSlide = 0;
  updateObSlider();
  if (isAuto) scheduleObCarouselAutoplay();
}

function prevObSlide(isAuto = false): void {
  if (!isAuto) stopObCarouselForUser();
  if (_currentObSlide > 0) _currentObSlide--;
  else _currentObSlide = TOTAL_OB_SLIDES - 1;
  updateObSlider();
  if (isAuto) scheduleObCarouselAutoplay();
}

// ─── Role Selection Helpers ──────────────────────────────────────

export function handleSetupRolePreview(mode: number): void {
  const appRole = getState('network.appRole');
  if (appRole !== 'guest' && appRole !== 'host') return;
  // This preview is visual-only and does not change the join path. Any UI that
  // exposes role choices must also update setPendingGuestRoleMode and emit
  // audio:set-channel-mode.
  setupHighlightJoinRole(mode);
  showPlacementToastForChannel(mode);

  // Invite-link flow: re-render actions to enable the "Start" button
  if (_pendingAutoJoinCode && _onInviteLinkRoleSelected) {
    _onInviteLinkRoleSelected();
    return;
  }

  // Normal flow: upgrade "Next" button from secondary to primary
  const nextBtn = document.getElementById('btn-setup-next');
  if (nextBtn) {
    nextBtn.classList.remove('btn-ob-secondary');
    nextBtn.classList.add('btn-ob-primary');
  }
}

// ─── Re-exported utilities (convenience for sub-modules) ─────────

export {
  t,
  bus,
  getState,
  showToast,
  updateRoleBadge,
  updateInviteCodeUI,
  activateNoSleep,
  selectStandardChannelButton,
};
