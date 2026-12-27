/**
 * MUSIXQUARE — Setup Flow (Orchestrator)
 *
 * Manages: Setup overlay initialization, onboarding, bus event wiring,
 * and re-exports from setup-host / setup-guest / setup-shared.
 *
 * Sub-modules:
 *   setup-shared.ts  — shared state, UI helpers, constants
 *   setup-host.ts    — host session creation flow
 *   setup-guest.ts   — guest join flow
 */

import { log } from '../core/log.ts';
import {
  isLazyFeatureLoadError,
  wasOfflineLazyFeatureFailure,
} from '../core/lazy-feature-failure.ts';
import { noteGuestJoinFailure } from './setup-failure-reason.ts';
import {
  isOfflineSignalingSetupFailure,
  isServiceMaintenanceFailure,
} from '../network/setup-offline-failure.ts';
import { isHandledByForcedAppUpdate } from '../core/app-build.ts';
import { synchronizeCurrentLocalizedAppHead, t } from '../i18n/index.ts';
import { updateRoomUrlMetadata } from '../i18n/localized-app-document.ts';
import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import { cancelCapabilityChallenge } from '../core/capability.ts';
import { requestProRoomTransportRecovery } from '../pro-room/transport-recovery.ts';
import { setManagedTimer } from '../core/timers.ts';
import { onCompactLandscapeChange } from '../core/platform.ts';
import { DESKTOP_LAYOUT_QUERY } from '../core/layout-breakpoints.ts';
import { showToast, showLoader } from './toast.ts';
import { showDialog } from './dialog.ts';
import { updateRoleBadge } from './player-controls.ts';
import { openLanguageDialog } from './settings.ts';

// ─── Sub-module imports ──────────────────────────────────────────
import { startHostFlow, setHostGoBack } from './setup-host.ts';
import {
  startGuestFlow,
  setGuestGoBack,
  handleSetupJoinWithRole,
  promptForRoomPassword,
  clearPendingRoomPasswordJoin,
  restoreGuestJoinControlsAfterFailure,
} from './setup-guest.ts';
import {
  keepDigitsInField,
  roomCodeFromText,
  partialRoomCodeFromText,
  toAsciiDigits,
} from './code-digits.ts';
import { animateTransition, isInputOutsideComposition, runWithoutViewTransitions } from './dom.ts';
import { scheduleDocumentReload } from '../core/session-reset.ts';
import {
  forgetJoinedRoom,
  readJoinedRoom,
  rememberJoinedRoom,
  returnToRoomStart,
} from '../core/navigation.ts';
import { DEVICE_SETTINGS_RETURN_KEY, RECONNECT_TARGET_KEY } from '../core/navigation-contract.ts';
import { cancelPendingSessionSetup } from '../network/peer.ts';
import { keepLinkCloseForNextPage, reportPreviousPageClose } from '../network/last-link-close.ts';
import {
  syncDesktopLeftPanel,
  setupEl,
  showSetupOverlay,
  hideSetupOverlay,
  setupShowCodeArea,
  setupShowJoinArea,
  setupPlaceCarousel,
  setupShowAutoJoinArea,
  setupShowRoleArea,
  setupShowWelcome,
  setupSetGuestJoinBusy,
  setupSetGuestJoinError,
  setupRenderActionsInTransition,
  initObCarousel,
  updateObSlider,
  handleSetupRolePreview,
  // State accessors
  setCurrentObSlide,
  setPendingGuestRoleMode,
  incrementHostCodeFlowId,
  getSetupOverlayEverShown,
  getSetupOverlayAbort,
  setSetupOverlayAbort,
  getPendingGuestRoleMode,
  getPendingAutoJoinCode,
  setPendingAutoJoinCode,
} from './setup-shared.ts';
import { isProRoomCode } from '../pro-room/room-code.ts';
import { prefetchProRoomRuntime } from '../pro-room/runtime-prefetch.ts';
import { initReturningDeviceSettings } from './returning-device-settings.ts';
import { hasUnconfirmedHostChat } from '../network/host-presence.ts';
import { scheduleStandardRoomPrerequisiteWarmup } from '../network/standard-room-prerequisites.ts';
import type { StandardRoomPinKickReason } from '../types/index.ts';
import { bindOnboardingDebugGesture } from './onboarding-debug-gesture.ts';
import { initOnboardingDiagnostics, openOnboardingDiagnostics } from './onboarding-diagnostics.ts';

let _standardRoomPinRemovalNoticeOpen = false;

/**
 * This guest left its room for good and a dialog waits for an answer. Silence
 * every source first, since the host can no longer pause it, and invalidate
 * pending file loads so a late decode cannot restart it.
 */
function silenceMediaAfterRoomLoss(): void {
  bus.emit('system-audio:force-stop');
  bus.emit('player:stop-all-media', { cancelInFlight: true, clearBuffer: true });
}

/**
 * A Standard-room host changed the PIN and chose "Everyone rejoins". The kick
 * frame and the Worker's socket close can both report it, so a second report
 * while the notice is open is dropped. `roomCode` is read when the removal
 * arrives, before the departing session clears it.
 */
function showStandardRoomPinRemovalNotice(
  reason: StandardRoomPinKickReason,
  roomCode: string,
): void {
  // Also for the second report: until the kick frame arrives, the host can
  // still have started media after the socket close stopped it.
  silenceMediaAfterRoomLoss();
  if (_standardRoomPinRemovalNoticeOpen) return;
  _standardRoomPinRemovalNoticeOpen = true;
  const enabled = reason === 'room-pin-enabled';
  showDialog({
    title: () => t(enabled ? 'pro.pin_enabled_removed_title' : 'pro.pin_changed_removed_title'),
    message: () =>
      t(enabled ? 'connect.pin_enabled_removed_message' : 'connect.pin_changed_removed_message'),
    buttonText: () => t('common.ok'),
  })
    .catch((e) => log.warn('[Setup] Room password removal dialog error:', e))
    .finally(() => {
      _standardRoomPinRemovalNoticeOpen = false;
      // returnToRoomStart checks the code at the navigation sink.
      const returned = returnToRoomStart(roomCode, {
        message: t('dialog.refreshing_session'),
        reconnect: false,
        fallback: () => scheduleDocumentReload(t('dialog.leaving_session')),
      });
      if (returned) log.info(`[Setup] Room password changed → /${roomCode}`);
    });
}

function startSetupJoinWithRole(mode: number): void {
  handleSetupJoinWithRole(mode).catch((error) => {
    log.error('[Setup] Guest join operation escaped its flow boundary', error);
    bus.emit('setup:guest-join-failure', {
      error,
      userMessage: t('error.network_generic'),
    });
  });
}

/**
 * The join line for a room chunk that could not load, shown with Refresh.
 * Offline room guidance: a chunk that failed while the browser reported no
 * network was not removed by an update, so the line names the network. The
 * record is the one of the moment the chunk failed, so it holds for a
 * latched failure met again after the network returns.
 */
function roomChunkFailureMessage(error: unknown): string {
  return t(wasOfflineLazyFeatureFailure(error) ? 'error.network_issue' : 'dialog.sw_update_msg');
}

// ─── Host / Guest Choice ─────────────────────────────────────────

function showHostGuestSelection(): void {
  setupRenderActionsInTransition(
    [
      {
        id: 'btn-setup-host',
        textKey: 'setup.host_button',
        kind: 'primary',
        onClick: () => startHostFlow(),
      },
      {
        id: 'btn-setup-guest',
        textKey: 'setup.guest_button',
        kind: 'secondary',
        onClick: startGuestFlow,
      },
    ],
    'vertical',
  );
}

// ─── App Entrance Animation ─────────────────────────────────────

type EntranceDirection = 'down' | 'up' | 'left';

/** Entrance config: [selector, direction, delay_ms, desktop_only] */
const ENTRANCE_TARGETS: [string, EntranceDirection, number, boolean?][] = [
  ['#main-header', 'down', 0],
  ['#visualizerCanvas', 'up', 50],
  ['.track-title-wrapper', 'up', 100],
  ['#track-artist', 'up', 150],
  ['.progress-bar', 'up', 200],
  ['.play-controls-left', 'up', 250],
  ['#chat-preview-btn', 'up', 300],
  ['.play-action-buttons', 'up', 350],
  ['.bottom-nav', 'up', 400],
  // Desktop panels and settings cascade. Keeping the settings shell stationary
  // avoids compounding parent/child transforms while its contents sweep in.
  ['#tab-playlist', 'down', 100, true],
  ['#tab-settings > .tab-header', 'left', 100, true],
  ['#tab-settings > .settings-subtab-nav', 'left', 125, true],
  ['#settings-language-section', 'left', 150, true],
  ['#theme-section', 'left', 230, true],
  ['#ui-sounds-section', 'left', 310, true],
  ['#settings-sync-section', 'left', 400, true],
];

function clearEntranceClasses(el: HTMLElement): void {
  el.classList.remove(
    'app-entrance',
    'app-entrance-down',
    'app-entrance-up',
    'app-entrance-left',
    'app-entered',
  );
  el.style.removeProperty('--entrance-delay');
}

function _applyEntranceClasses(): void {
  const isDesktop = window.matchMedia(DESKTOP_LAYOUT_QUERY).matches;
  for (const [sel, dir, delay, desktopOnly] of ENTRANCE_TARGETS) {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) continue;
    if (desktopOnly && !isDesktop) {
      clearEntranceClasses(el);
      continue;
    }
    el.classList.add('app-entrance', `app-entrance-${dir}`);
    el.classList.remove('app-entered');
    el.style.setProperty('--entrance-delay', `${delay}ms`);
  }
}

function triggerAppEntrance(): void {
  requestAnimationFrame(() => {
    const isDesktop = window.matchMedia(DESKTOP_LAYOUT_QUERY).matches;
    for (const [sel, , , desktopOnly] of ENTRANCE_TARGETS) {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (el && desktopOnly && !isDesktop) {
        clearEntranceClasses(el);
        continue;
      }
      if (el?.classList.contains('app-entrance')) el.classList.add('app-entered');
    }
    // Desktop chat: separate animation (mobile drawer conflicts with app-entrance)
    const chatDrawer = document.querySelector('.chat-drawer') as HTMLElement | null;
    if (chatDrawer && window.matchMedia(DESKTOP_LAYOUT_QUERY).matches) {
      chatDrawer.classList.add('app-chat-entrance');
    }
    // Cleanup just after the 1200ms visual timeline completes. Reduced-motion
    // users skip both the motion and its stagger, so release the classes early.
    const cleanupDelay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 50 : 1250;
    setManagedTimer(
      'app-entrance-cleanup',
      () => {
        for (const [sel] of ENTRANCE_TARGETS) {
          const el = document.querySelector(sel) as HTMLElement | null;
          if (el) clearEntranceClasses(el);
        }
        if (chatDrawer) chatDrawer.classList.remove('app-chat-entrance');
        // Wake visualizer after layout settles (iOS: canvas may have been 0-sized during setup)
        bus.emit('visualizer:start');
      },
      cleanupDelay,
    ); // max delay(400) + duration(800) + a small frame buffer
  });
}

// ─── Init Setup Overlay ──────────────────────────────────────────

/** First-paint preparation and reveal must finish together, including invite entry. */
function runSetupEntry(callback: () => void): void {
  if (getSetupOverlayEverShown()) callback();
  else runWithoutViewTransitions(callback);
}

/** Abort previous setup overlay listeners to prevent accumulation. */
function renewSetupOverlaySignal(): AbortSignal {
  getSetupOverlayAbort()?.abort();
  const abort = new AbortController();
  setSetupOverlayAbort(abort);
  return abort.signal;
}

/** The intro slides and the language button, on the first screen and an invite link's. */
function bindSetupIntro(signal: AbortSignal): void {
  initObCarousel(signal);
  bindOnboardingDebugGesture({
    // Keep the hidden support gesture on the passive slide viewport so rapid
    // use of Prev/Next/dots can never count as a developer unlock sequence.
    target: setupEl('ob-slider-viewport'),
    signal,
    onOpen: openOnboardingDiagnostics,
  });

  setupEl('setup-overlay')?.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[data-setup-language-trigger]')) return;
      openLanguageDialog();
    },
    { signal },
  );
}

function initSetupOverlay(): void {
  // This callback is wired only to pre-session setup controls. Refuse to
  // downgrade a live room to `idle` if a future caller invokes it by mistake;
  // active sessions must leave through the explicit hard-reset flow instead.
  if (getState('setup.sessionStarted')) {
    log.warn('[Setup] Ignored onboarding reset while a session is active');
    return;
  }

  cancelCapabilityChallenge('Setup flow cancelled');

  // The setup back action is a soft UI reset, but a provisional signaling
  // identity may already exist. Mark the flow idle first so any in-flight
  // network initialization self-cancels, then explicitly release resources
  // that have already opened.
  setState('network.appRole', 'idle');
  cancelPendingSessionSetup();
  setState('setup.sessionStarted', false);

  const signal = renewSetupOverlaySignal();

  incrementHostCodeFlowId();
  setPendingAutoJoinCode(null); // Clear auto-join code when returning to onboarding
  // Single transition for the role/code/join→welcome swap so the
  // four DOM flips snapshot together instead of aborting each other.
  animateTransition(() => {
    setupShowCodeArea(false);
    setupShowJoinArea(false);
    setupShowAutoJoinArea(false);
    setupShowRoleArea(false);
    // Visibility belongs to the setup flow; CSS chooses block on mobile and
    // flex after this same carousel is moved into the desktop diagram panel.
    setupPlaceCarousel('welcome');
    setupShowWelcome(true);
  });
  setupSetGuestJoinBusy(false);

  setState('network.sessionCode', '');
  setState('network.roomPasswordRequired', false);
  setCurrentObSlide(0);
  setPendingGuestRoleMode(null);

  updateRoleBadge();
  updateObSlider();
  showHostGuestSelection();

  // A boot that has already failed keeps its Retry. fouc-cleanup.js fails it
  // open while a late bootstrap has not reached setup; the guard's rules outrank
  // the failure surface's and would blank the page again.
  const root = document.documentElement;
  if (!getSetupOverlayEverShown() && !root.classList.contains('setup-boot-failed')) {
    try {
      // The boot splash (index.html) follows setup-boot-block for the first
      // boot only. If the app surface already lifted the guard (a room opened
      // before setup was ever shown), latch the splash off before restoring it.
      if (!root.classList.contains('setup-boot-block')) root.classList.add('boot-splash-released');
      root.classList.add('setup-boot-block');
    } catch {
      /* ignore */
    }
  }

  // Apply entrance animation classes to main UI elements
  _applyEntranceClasses();

  // The greeting and its language button are authored visible (index.html):
  // the wordmark draws on the boot splash instead (owner decision 2026-11-15).
  showSetupOverlay();
  scheduleStandardRoomPrerequisiteWarmup();
  bindSetupIntro(signal);
}

// ─── Wire goBack callbacks ───────────────────────────────────────
// Host/guest sub-modules need to navigate back to the onboarding screen,
// but cannot import initSetupOverlay (that would create a circular dep).
// We inject the callback at init time.
setHostGoBack(initSetupOverlay);
setGuestGoBack(initSetupOverlay);

// ─── Public Init ─────────────────────────────────────────────────

export function initSetup(): void {
  initOnboardingDiagnostics();

  // Desktop / compact landscape layout listener
  try {
    const mqlDesktop = window.matchMedia(DESKTOP_LAYOUT_QUERY);
    mqlDesktop.addEventListener('change', () => {
      syncDesktopLeftPanel();
      if (setupEl('setup-overlay')?.classList.contains('active')) {
        _applyEntranceClasses();
      }
    });
    onCompactLandscapeChange(() => syncDesktopLeftPanel());
  } catch {
    /* ignore */
  }

  // Role grid click handler (event delegation)
  const roleGrid = document.getElementById('setup-role-grid');
  if (roleGrid) {
    roleGrid.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest('.ch-opt') as HTMLElement | null;
      if (!item) return;
      const mode = parseInt(item.dataset.joinCh || '', 10);
      if (isNaN(mode)) return;
      handleSetupRolePreview(mode);
    });
  }

  // SVG speaker click
  function handleSpeakerClick(e: Event): void {
    const item = (e.target as HTMLElement).closest('.graphic-speaker') as HTMLElement | null;
    if (!item) return;
    const SVG_ID_TO_MODE: Record<string, number> = {
      'svg-spk-l': -1,
      'svg-spk-r': 1,
      'svg-spk-center': 0,
      'svg-spk-woofer': 2,
    };
    const roleMode = item.dataset.roleMode;
    const mode = roleMode !== undefined ? Number(roleMode) : SVG_ID_TO_MODE[item.id];
    if (Number.isFinite(mode)) handleSetupRolePreview(mode);
  }

  const roleArea = document.getElementById('setup-role-area');
  if (roleArea) roleArea.addEventListener('click', handleSpeakerClick);
  const desktopDiagramArea = document.getElementById('desktop-diagram-area');
  if (desktopDiagramArea) desktopDiagramArea.addEventListener('click', handleSpeakerClick);

  // Setup join code input
  const joinInput = document.getElementById('setup-join-code') as HTMLInputElement | null;
  if (joinInput) {
    let keptDigits = 0;
    const keepSixDigits = () => {
      const digits = keepDigitsInField(joinInput, 6);
      const count = digits.length;
      prefetchProRoomRuntime(digits);
      const completed = count === 6 && keptDigits < 6 && joinInput.selectionEnd === 6;
      keptDigits = count;
      // The phone's number pad covers the Start button and may have no key
      // that closes it. A digit put back inside the code keeps it open: that
      // person is still correcting.
      if (completed && document.documentElement.classList.contains('keyboard-open')) {
        joinInput.blur();
      }
    };
    // The step empties or refills the field without an input event.
    joinInput.addEventListener('focus', () => {
      keptDigits = joinInput.value.length;
    });
    joinInput.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'insertText' && e.data && !/\d/.test(toAsciiDigits(e.data))) {
        e.preventDefault();
      }
    });
    joinInput.addEventListener('input', (e) => {
      setupSetGuestJoinError(null);
      // Rewriting text an IME still composes breaks it off; compositionend
      // converts it.
      if (isInputOutsideComposition(e)) keepSixDigits();
    });
    joinInput.addEventListener('compositionend', keepSixDigits);
    // maxlength cuts a paste before any input event, so a link or a grouped
    // code is read here first.
    joinInput.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text/plain') || '';
      if (!text) return;
      e.preventDefault();
      const code = roomCodeFromText(text);
      const partial = code ? null : partialRoomCodeFromText(text);
      if (code) {
        joinInput.value = code;
      } else if (partial) {
        const start = joinInput.selectionStart ?? joinInput.value.length;
        const end = joinInput.selectionEnd ?? start;
        joinInput.setRangeText(partial, start, end, 'end');
      } else {
        setupSetGuestJoinError(t('setup.six_digit_enter'), false, true);
        return;
      }
      joinInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    joinInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const mode = getPendingGuestRoleMode();
      if (mode !== null) {
        startSetupJoinWithRole(mode);
      }
    });
  }

  // Network peer ready (signaling identity assigned).
  bus.on('network:peer-ready', () => {
    updateRoleBadge();
  });

  // Guest join success/failure events
  bus.on('setup:guest-join-success', () => {
    setState('network.isConnecting', false);
    clearPendingRoomPasswordJoin();
    setupSetGuestJoinError(null);
    try {
      sessionStorage.removeItem(RECONNECT_TARGET_KEY);
      sessionStorage.removeItem(DEVICE_SETTINGS_RETURN_KEY);
    } catch {
      /* noop */
    }

    // Mark session as started so guests can see QR / invite link in Connect tab
    setState('setup.sessionStarted', true);
    const joinCode = getState('network.lastJoinCode');
    // Defense-in-depth: every legitimate writer of lastJoinCode in setup-guest.ts
    // already gates on /^\d{6}$/, but re-check at the sessionCode sink so a future
    // joinSession() caller that skips the format check can't poison the session
    // code that gets composed into the share URL in connect.ts.
    if (joinCode && /^\d{6}$/.test(joinCode)) setState('network.sessionCode', joinCode);
    const isProRoom = isProRoomCode(joinCode);
    // The address names a PRO room; a Standard one is kept in this tab instead.
    if (isProRoom) forgetJoinedRoom();
    else rememberJoinedRoom(joinCode);

    updateRoleBadge();
    hideSetupOverlay();
    // Clear pending join code & clean URL — connection succeeded. A PRO room
    // stays, so its address names it however it was entered: a reload or a
    // bookmark then opens it again.
    setPendingAutoJoinCode(null);
    try {
      if (/^\/\d{6}\/?$/.test(window.location.pathname) !== isProRoom) {
        window.history.replaceState(
          window.history.state,
          '',
          isProRoom ? `/${joinCode}` : '/' + window.location.hash,
        );
        if (!isProRoom) synchronizeCurrentLocalizedAppHead();
      }
      if (isProRoom) updateRoomUrlMetadata(joinCode);
    } catch {
      /* noop */
    }
  });

  // Restore the guest join UI after a failed OR cancelled join. Failures keep
  // their diagnosis and explicit retry action on the same screen; a
  // user-initiated cancel restores silently. Only a failure about the typed
  // code marks the code field invalid (owner decision 2026-11-03).
  const restoreGuestJoinInputUI = (message: string | null, invalidCode = false) => {
    setState('network.isConnecting', false);
    updateRoleBadge();

    // Always hide the loader: auto-reconnect shows it before joinSession, so a
    // failure must clear it rather than leave the setup UI permanently busy.
    showLoader(false);
    restoreGuestJoinControlsAfterFailure(message, false, invalidCode);
  };

  bus.on('setup:guest-join-failure', (failure) => {
    noteGuestJoinFailure(failure.error);
    if (isLazyFeatureLoadError(failure.error)) {
      setState('network.isConnecting', false);
      updateRoleBadge();
      showLoader(false);
      restoreGuestJoinControlsAfterFailure(roomChunkFailureMessage(failure.error), true);
      return;
    }
    restoreGuestJoinInputUI(failure.userMessage, failure.invalidCode === true);
  });

  // A user-cancelled capability/Turnstile challenge mid-join restores the
  // join UI WITHOUT a red error toast (the cancel is intentional, not a failure).
  bus.on('setup:guest-join-cancelled', () => {
    restoreGuestJoinInputUI(null);
  });

  // App entrance animation trigger
  bus.on('setup:app-entrance', () => {
    triggerAppEntrance();
  });

  // Network error handling (connection failures, timeouts, etc.)
  bus.on('network:error', (error) => {
    const err = error as Record<string, unknown> | null;
    const msg = (err as Error | null)?.message || '';
    const peerType = err && typeof err === 'object' ? String(err.type || '') : '';
    if (isLazyFeatureLoadError(error)) {
      noteGuestJoinFailure(error);
      setState('network.isConnecting', false);
      updateRoleBadge();
      showLoader(false);
      restoreGuestJoinControlsAfterFailure(roomChunkFailureMessage(error), true);
      return;
    }
    if (
      (msg === 'HOST_DISCONNECTED' || msg === 'HOST_CONNECTION_ERROR') &&
      requestProRoomTransportRecovery()
    ) {
      // A coordinator-free PRO room outlives any one transport connection.
      // Keep media/playlist/UI intact while the runtime reconnects its
      // server control channel.
      return;
    }
    let userMsg = t('error.network_generic');
    // True only when the typed code itself is wrong (no room answers it).
    let invalidCode = false;
    const isRoomPasswordRequired =
      msg === 'ROOM_PASSWORD_REQUIRED' || peerType === 'room-password-required';
    const isRoomPasswordInvalid =
      msg === 'ROOM_PASSWORD_INVALID' || peerType === 'room-password-invalid';
    const isRoomPasswordAuthTimeout =
      msg === 'ROOM_PASSWORD_AUTH_TIMEOUT' || peerType === 'room-password-auth-timeout';
    const isRoomFull = msg === 'ROOM_GUEST_LIMIT_REACHED' || peerType === 'room-full';

    if (peerType === 'room-password-changed') {
      // The host chose "Everyone rejoins" while this guest was not on a live
      // data channel (the kick frame normally explains it first). The Worker's
      // message says whether the PIN was set for the first time or changed.
      setState('network.isConnecting', false);
      updateRoleBadge();
      showLoader(false);
      showStandardRoomPinRemovalNotice(
        msg === 'ROOM_PASSWORD_ENABLED' ? 'room-pin-enabled' : 'room-pin-changed',
        getState('network.lastJoinCode'),
      );
      return;
    }
    if (peerType === 'room-password-rate-limited') {
      const retryAfterSeconds = err?.retryAfterSeconds;
      const minutes =
        typeof retryAfterSeconds === 'number' &&
        Number.isSafeInteger(retryAfterSeconds) &&
        retryAfterSeconds > 0
          ? Math.ceil(retryAfterSeconds / 60)
          : null;
      setState('network.isConnecting', false);
      updateRoleBadge();
      showLoader(false);
      bus.emit('setup:guest-join-failure', {
        error: err,
        userMessage:
          minutes === null
            ? t('dialog.room_password_rate_limited_later')
            : t('dialog.room_password_rate_limited', { count: minutes }),
      });
      return;
    }

    if (isRoomPasswordRequired || isRoomPasswordInvalid || isRoomPasswordAuthTimeout) {
      setState('network.isConnecting', false);
      updateRoleBadge();
      showLoader(false);
      const reason: 'required' | 'invalid' | 'timeout' = isRoomPasswordInvalid
        ? 'invalid'
        : isRoomPasswordAuthTimeout
          ? 'timeout'
          : 'required';
      promptForRoomPassword(reason).catch((e) =>
        log.warn('[Setup] Room password dialog error:', e),
      );
      return;
    }

    // Our custom error messages
    if (isRoomFull) userMsg = t('network.session_full');
    else if (msg === 'HOST_UNREACHABLE') userMsg = t('error.host_unreachable');
    else if (msg === 'HOST_DISCONNECTED') userMsg = t('error.host_disconnected');
    else if (msg === 'HOST_CONNECTION_ERROR') userMsg = t('error.host_conn_error');
    else if (msg === 'CONNECT_FAILED') userMsg = t('error.connect_failed');
    else if (msg === 'PEER_NOT_READY') userMsg = t('error.peer_not_ready');
    else if (msg === 'NETWORK_INIT_FAILED') userMsg = t('error.network_init_failed');
    else if (msg === 'NO_HOST_ID') userMsg = t('error.no_host_id');
    else if (isServiceMaintenanceFailure(error)) userMsg = t('error.service_maintenance');
    // The room is still held for a host that is briefly away, so keep the way
    // back to it: neither the code nor the room is gone.
    else if (peerType === 'peer-unavailable' && msg === 'HOST_AWAY') userMsg = t('error.host_away');
    // Provider-compatible connection error types.
    else if (peerType === 'peer-unavailable') {
      // "Double-check the code" is only for a code typed here. The invite
      // screen has no code field, on the first try or on Retry, and a room
      // that Reconnect or a reload returned to was not typed either: say that
      // the host seems to have left. A room a reload returned to has ended, so
      // forget it. Another code typed after backing out is a typed code.
      const joinCode = getState('setup.sessionStarted') ? '' : getState('network.lastJoinCode');
      const isJoinedRoom = !!joinCode && joinCode === readJoinedRoom();
      if (isJoinedRoom) forgetJoinedRoom();
      let isKnownRoom = isJoinedRoom || (!!joinCode && joinCode === getPendingAutoJoinCode());
      try {
        // The mark stays while its own room is tried, so every retry says the same.
        if (joinCode && joinCode === sessionStorage.getItem(RECONNECT_TARGET_KEY)) {
          isKnownRoom = true;
        } else sessionStorage.removeItem(RECONNECT_TARGET_KEY);
      } catch {
        /* noop */
      }
      userMsg = isKnownRoom ? t('error.host_left') : t('error.peer_unavailable');
      invalidCode = !isKnownRoom;
    } else if (peerType === 'network') userMsg = t('error.network_issue');
    else if (peerType === 'server-error') userMsg = t('error.signal_server_fail');
    else if (peerType === 'socket-error' || peerType === 'socket-closed')
      userMsg = t('error.server_disconnected');
    else if (peerType === 'unavailable-id') userMsg = t('error.session_id_unavailable');
    else if (peerType === 'webrtc') userMsg = t('error.webrtc_failed');
    else if (peerType === 'browser-incompatible') userMsg = t('error.browser_unsupported');
    else if (peerType === 'ssl-unavailable') userMsg = t('error.ssl_required');
    else if (peerType === 'disconnected') userMsg = t('error.server_disconnected');
    else if (peerType === 'invalid-id') userMsg = t('error.session_id_unavailable');
    else if (peerType === 'invalid-key') userMsg = t('error.signal_server_fail');
    // The server refused for a reason of its own: trying again later is the
    // way on, not checking this device's network.
    else if (
      peerType === 'service-unavailable' ||
      peerType === 'rate-limited' ||
      peerType === 'room-state-invalid' ||
      peerType === 'guest-reconnect-denied'
    )
      userMsg = t('error.signal_server_fail');

    // A refusal below the App build floor that the forced update took over,
    // or any failure while its dialog is up: no join-field text and no toast.
    const forcedUpdate = isHandledByForcedAppUpdate(error);
    // Offline room guidance: on the setup screen, a join failure that no
    // server answered names the network when the browser reports none as it
    // is handled. The host loss dialog and the toast in a room keep userMsg.
    const setupMsg = isOfflineSignalingSetupFailure(error) ? t('error.network_issue') : userMsg;
    const isConnecting = getState('network.isConnecting');
    if (isConnecting) {
      // Still trying to join — emit failure for UI reset
      if (forcedUpdate) bus.emit('setup:guest-join-cancelled');
      else bus.emit('setup:guest-join-failure', { error: err, userMessage: setupMsg, invalidCode });
    } else if (msg === 'HOST_DISCONNECTED' || msg === 'HOST_CONNECTION_ERROR') {
      // This is terminal connection loss, after recoverable PRO interruptions
      // have returned above.
      silenceMediaAfterRoomLoss();
      // A message sent as the link failed shows as sent, and the way back in
      // empties the chat, so this dialog is the one place to say it.
      const lostChat = hasUnconfirmedHostChat() ? `${t('dialog.last_message_unconfirmed')}\n` : '';
      // Post-connection disconnect: show dialog + re-enable join
      showDialog({
        title: t('network.disconnected'),
        // The title already says that the connection is lost, so say why.
        message: `${msg === 'HOST_DISCONNECTED' ? t('dialog.host_lost_msg') : userMsg}\n${lostChat}${t('dialog.reconnect_ask')}`,
        buttonText: t('dialog.reconnect'),
        secondaryText: t('dialog.go_back'),
      })
        .then((res) => {
          if (res.action === 'ok') {
            // Hard-reset reconnect: reload the page at the /CODE path. This
            // guarantees a pristine state — no stale timers, transport
            // connections, audio contexts, or sync runtime leftovers.
            // On bootstrap the /CODE detection in initSetup opens the invite
            // start screen with this code; the guest joins again only after
            // pressing its Start button (_handleInviteLinkJoin in
            // setup-guest.ts), not automatically.
            const lastCode = getState('network.lastJoinCode') || '';
            // Defense-in-depth: returnToRoomStart re-validates the format at the
            // URL navigation sink. Writers in setup-guest.ts already gate on
            // /^\d{6}$/, but a future joinSession() caller that bypasses
            // validation could let lastCode contain "../foo", which would
            // navigate off-origin or to an unintended path.
            const returned = returnToRoomStart(lastCode, {
              message: t('dialog.refreshing_session'),
              // Mark this as a reconnect attempt, read after reload by the
              // peer-unavailable error branch to swap the misleading "check
              // your code" message for "host left".
              reconnect: true,
              fallback: () => startGuestFlow(),
            });
            if (returned) {
              // The return navigates after the reset paints, so this lands first.
              keepLinkCloseForNextPage();
              log.info(`[Setup] Hard-reset reconnect → /${lastCode}`);
            }
          } else {
            forgetJoinedRoom();
            keepLinkCloseForNextPage();
            scheduleDocumentReload(t('dialog.leaving_session'));
          }
        })
        .catch((e) => log.warn('[Setup] Reconnect dialog error:', e));
    } else {
      // If guest setup already cleared isConnecting in a race, still reset the
      // UI so the user is not left in a non-interactive state.
      const appRole = getState('network.appRole');
      if (appRole === 'guest' && !getState('setup.sessionStarted')) {
        if (forcedUpdate) bus.emit('setup:guest-join-cancelled');
        else
          bus.emit('setup:guest-join-failure', { error: err, userMessage: setupMsg, invalidCode });
      } else if (!forcedUpdate) {
        showToast(userMsg);
      }
    }
  });

  // Session full (guest rejected by full host)
  bus.on('network:session-full', (msg) => {
    const message = (msg as string) || t('network.session_full');
    showSetupOverlay();
    startGuestFlow();
    showDialog({ title: t('network.session_full'), message: String(message) }).catch((error) => {
      log.warn('[Setup] Session-full dialog failed', error);
    });
  });

  // Kicked from session (guest removed from host device list)
  bus.on('network:kicked-from-session', () => {
    forgetJoinedRoom();
    showToast(t('toast.host_ended_connection'));
    keepLinkCloseForNextPage();
    scheduleDocumentReload(t('dialog.leaving_session'));
  });

  // Explicitly kicked by host (MSG.KICK_DEVICE)
  bus.on('network:kicked-explicitly', (reason) => {
    if (reason) {
      // A PIN change with "Everyone rejoins": explain it, then reopen the same
      // room so the guest can enter the new PIN.
      showStandardRoomPinRemovalNotice(reason, getState('network.lastJoinCode'));
      return;
    }
    forgetJoinedRoom();
    silenceMediaAfterRoomLoss();
    showDialog({
      title: t('connect.kicked_title'),
      message: t('connect.kicked_message'),
      buttonText: t('common.ok'),
    })
      .catch((e) => log.warn('[Setup] Kick dialog error:', e))
      .finally(() => {
        scheduleDocumentReload(t('dialog.leaving_session'));
      });
  });

  // The room this page opens: its /CODE path (e.g. musixquare.com/123456), else
  // the Standard room this tab was in before a reload (the login return path is
  // already restored).
  const startCode = window.location.pathname.match(/^\/(\d{6})\/?$/)?.[1] ?? readJoinedRoom();

  // This device's settings from the previous page, if it was in the same room.
  initReturningDeviceSettings(startCode);

  // The guest's last close before its disconnect reload, once (P4-D5 B).
  reportPreviousPageClose();

  try {
    if (startCode) {
      log.info(`[Setup] Auto-join code detected: ${startCode}`);
      setPendingAutoJoinCode(startCode);

      // A room's Start screen bypasses initSetupOverlay(), so hide the app surface
      // immediately instead of letting it flash before that screen opens.
      _applyEntranceClasses();

      // Prepare the complete invite surface in one synchronous first-paint scope,
      // in the next task: the rest of the start-up (app.ts) runs first.
      setManagedTimer(
        'auto-join-start',
        () => {
          runSetupEntry(() => {
            showSetupOverlay();
            // As on the first screen; a PRO room uses none of it.
            if (!isProRoomCode(startCode)) scheduleStandardRoomPrerequisiteWarmup();
            const signal = renewSetupOverlaySignal();
            startGuestFlow();
            bindSetupIntro(signal);
          });
        },
        0,
      );
    } else {
      // Normal flow: show setup overlay
      runSetupEntry(initSetupOverlay);
    }
  } catch {
    runSetupEntry(initSetupOverlay);
  }

  log.info('[Setup] Initialized');
}
