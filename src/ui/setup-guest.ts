/**
 * MUSIXQUARE — Setup Guest Flow
 *
 * Guest join: code entry -> join session.
 *
 * IMPORTANT: This file must NOT import from setup.ts (circular dependency).
 * It imports shared helpers from setup-shared.ts instead.
 */

import { log } from '../core/log.ts';
import { IS_ANDROID, IS_IOS } from '../core/platform.ts';
import { getState, setState } from '../core/state.ts';
import { PEER_NAME_PREFIX } from '../core/constants.ts';
import { cancelPendingSessionSetup, joinSession } from '../network/peer.ts';
import {
  t,
  bus,
  showToast,
  updateRoleBadge,
  updateInviteCodeUI,
  selectStandardChannelButton,
  BACK_SVG,
  getPendingGuestRoleMode,
  setPendingGuestRoleMode,
  getPendingAutoJoinCode,
  setupSetAutoJoinCode,
  setOnInviteLinkRoleSelected,
  setupEl,
  setupShowCodeArea,
  setupPlaceCarousel,
  setupShowAutoJoinArea,
  setupShowJoinArea,
  setupShowWelcome,
  setupShowRoleArea,
  setupHighlightJoinRole,
  setupSetGuestJoinBusy,
  setupSetGuestJoinError,
  setupRenderActions,
  setupRenderActionsInTransition,
  getSetupOverlayAbort,
} from './setup-shared.ts';
import { animateTransition } from './dom.ts';
import { hasHoverPointer } from './hover-pointer.ts';
import { scheduleDocumentReload } from '../core/session-reset.ts';
import { navigateHome } from '../core/navigation.ts';
import { showDialog } from './dialog.ts';
import { precreateYouTubePlayer } from '../youtube/player.ts';
import { prepareSetupStartFromGesture } from './setup-start.ts';
import { gateSetupYouTubeGesture } from './setup-youtube-gate.ts';
import { hasPendingProRoomClaim } from '../pro-room/claim-fragment.ts';
import { isProRoomCode } from '../pro-room/room-code.ts';
import { prefetchProRoomRuntime } from '../pro-room/runtime-prefetch.ts';
import {
  describeProRoomJoinFailure,
  enterProRoomFromSetup,
  isUnknownProRoomCode,
} from '../pro-room/setup-flow.ts';
import { initGuestQrScanner, stopGuestQrScanner } from './setup-qr-scanner.ts';
import { isStandardRoomRole } from '../rooms/authority.ts';
import { restoreReturningDeviceSettings } from './returning-device-settings.ts';
import { createLazyFeatureLoadError } from '../core/lazy-feature-failure.ts';

// ─── Guest Flow ──────────────────────────────────────────────────

/** goBack callback — set by the orchestrator to avoid circular imports */
let _goBack: () => void = () => {};
let _pendingPasswordJoin: { code: string; mode: number; inviteLink: boolean } | null = null;
let _roomPasswordPromptOpen = false;
const DEFAULT_SETUP_ROLE = 0;
let _youtubeGate: ReturnType<typeof gateSetupYouTubeGesture> | null = null;
let _scannerActivation: Promise<boolean> | null = null;
let _joinPreparationGeneration = 0;
let _waitingForActivation = false;
let _proJoinGeneration: number | null = null;
/** The join screen has Refresh in place of Retry. */
let _reloadRequired = false;

function cancelGuestPreparation(): void {
  _youtubeGate?.cancel();
  _youtubeGate = null;
  _scannerActivation = null;
  _joinPreparationGeneration++;
  _waitingForActivation = false;
  _proJoinGeneration = null;
  _reloadRequired = false;
}

function prepareGuestStartControls(): void {
  _youtubeGate?.cancel();
  precreateYouTubePlayer();
  _youtubeGate = gateSetupYouTubeGesture({
    startButton: setupEl('btn-setup-confirm') as HTMLButtonElement | null,
    scanButton: setupEl('btn-setup-qr-scan') as HTMLButtonElement | null,
    waitingKey: 'common.wait',
    signal: getSetupOverlayAbort()?.signal,
  });
}

function goBackFromGuest(): void {
  cancelGuestPreparation();
  _goBack();
}

/**
 * Back while a join runs. A Standard join ends at its owner, so one that opens
 * late cannot enter the room behind the next screen; _goBack does the same. A
 * PRO entry has no cancel of its own, and leaving the page ends it.
 */
function goBackWhileJoining(code: string, inviteLink: boolean): void {
  const pro = isProRoomCode(code);
  if (!inviteLink && !pro) {
    goBackFromGuest();
    return;
  }
  cancelGuestPreparation();
  if (!pro) cancelPendingSessionSetup();
  navigateHome(t('dialog.leaving_session'), { history: 'push' });
}

function renderJoiningActions(code: string, inviteLink: boolean): void {
  setupRenderActions(
    [
      {
        id: 'btn-setup-back',
        html: BACK_SVG,
        ariaLabelKey: 'dialog.go_back',
        kind: 'icon-only',
        onClick: () => goBackWhileJoining(code, inviteLink),
      },
      { id: 'btn-setup-confirm', textKey: 'setup.joining', kind: 'primary', disabled: true },
    ],
    'horizontal-with-back',
  );
}

/** Back from the join screen, for a command that goes on from the first one. */
export function leaveGuestSetup(): void {
  stopGuestQrScanner();
  goBackFromGuest();
}

async function finishGuestActivation(activation: Promise<boolean>): Promise<boolean> {
  const generation = ++_joinPreparationGeneration;
  const signal = getSetupOverlayAbort()?.signal;
  _waitingForActivation = true;
  await activation;
  if (generation !== _joinPreparationGeneration) return false;
  _waitingForActivation = false;
  return !signal?.aborted && !getState('setup.sessionStarted') && isStandardRoomRole('guest');
}

function observeGuestJoin(operation: Promise<void>): void {
  operation.catch((error) => {
    log.error('[Setup] Guest join operation escaped its flow boundary', error);
    bus.emit('setup:guest-join-failure', {
      error,
      userMessage: t('error.network_generic'),
    });
  });
}

export function setGuestGoBack(fn: () => void): void {
  _goBack = fn;
}

function restoreGuestSetupRole(): void {
  // Shared by a fresh guest flow and its owned PRO failure/cancel recovery.
  // PRO projects host before OPEN; failed entry may retain host or become idle.
  setState('network.appRole', 'guest');
  setState('network.isConnecting', false);
}

// Register invite-link role-selected callback
setOnInviteLinkRoleSelected(() => _renderInviteLinkActions());

export function startGuestFlow(): void {
  cancelGuestPreparation();
  stopGuestQrScanner();
  _pendingPasswordJoin = null;
  _roomPasswordPromptOpen = false;
  setupSetGuestJoinError(null);

  // A join still running belongs to the screen this one replaces.
  if (getState('network.isConnecting')) cancelPendingSessionSetup();

  restoreGuestSetupRole();
  setState('setup.sessionStarted', false);

  // Eagerly pre-create the hidden iOS YouTube prime player now (async), well
  // before the join tap, so a ready player exists for the gesture-bound bounce
  // in the join handlers. No-op off iOS / in C mode.
  precreateYouTubePlayer();
  // Role selection is not exposed in the current setup, so default guests to
  // the center speaker while keeping the existing role-area state coherent.
  setPendingGuestRoleMode(DEFAULT_SETUP_ROLE);

  updateInviteCodeUI();

  try {
    selectStandardChannelButton(DEFAULT_SETUP_ROLE);
    setupHighlightJoinRole(DEFAULT_SETUP_ROLE);
  } catch (e) {
    log.warn('[Setup] set default guest role failed', e);
  }

  const autoCode = getPendingAutoJoinCode();

  // Hide the carousel inside the transition: hidden before the snapshot, its
  // area would flash empty before the join screen fades in. An invite link's
  // screen is the first one a person sees, so it shows the carousel itself.
  animateTransition(() => {
    setupShowCodeArea(false);
    setupShowJoinArea(false);
    setupShowAutoJoinArea(false);
    setupShowWelcome(false);
    setupShowRoleArea(false);
    const sliderArea = setupEl('ob-slider-area');
    if (autoCode) setupPlaceCarousel('invite');
    else if (sliderArea) sliderArea.hidden = true;
  });

  setupSetGuestJoinBusy(false);

  setState('network.myDeviceLabel', t('common.guest'));
  updateRoleBadge();

  if (autoCode) {
    setupSetAutoJoinCode(autoCode);
    prefetchProRoomRuntime(autoCode);
    animateTransition(() => {
      setupShowAutoJoinArea(true);
    });
    _renderInviteLinkActions();
  } else {
    proceedToGuestCode(DEFAULT_SETUP_ROLE);
  }
}

/** Render actions for invite-link flow: back icon + primary start.
 *  The back icon does a hard navigation to '/' so a user who landed here via /CODE
 *  can start fresh if the host is gone or they want to leave the invite flow. */
function _renderInviteLinkActions(retry = false, reloadRequired = false): void {
  _youtubeGate?.cancel();
  setupRenderActions(
    [
      {
        id: 'btn-setup-back',
        html: BACK_SVG,
        ariaLabelKey: 'dialog.go_back',
        kind: 'icon-only',
        onClick: () => {
          cancelGuestPreparation();
          navigateHome(t('dialog.leaving_session'), { history: 'push' });
        },
      },
      {
        id: 'btn-setup-confirm',
        textKey: reloadRequired ? 'common.refresh' : retry ? 'common.retry' : 'common.start',
        kind: 'primary',
        onClick: reloadRequired
          ? () => scheduleDocumentReload(t('dialog.refreshing_session'))
          : () => observeGuestJoin(_handleInviteLinkJoin(DEFAULT_SETUP_ROLE)),
      },
    ],
    'horizontal-with-back',
  );
  if (!reloadRequired) prepareGuestStartControls();
}

/** Join directly using the invite code from URL (skip code input step) */
async function _handleInviteLinkJoin(defaultMode: number): Promise<void> {
  if (
    _youtubeGate?.pending ||
    _waitingForActivation ||
    _proJoinGeneration !== null ||
    getState('network.isConnecting')
  )
    return;
  setupSetGuestJoinError(null);
  const autoCode = getPendingAutoJoinCode();
  if (!autoCode || !/^\d{6}$/.test(autoCode)) {
    setupSetGuestJoinError(t('toast.no_invite_code'), true);
    _renderInviteLinkActions(true);
    return;
  }

  const activation = prepareSetupStartFromGesture();
  // An update, a reconnect or a reload returns here in the same tab.
  const mode = restoreReturningDeviceSettings(autoCode) ?? defaultMode;

  setPendingGuestRoleMode(mode);
  setState('network.lastJoinCode', autoCode);
  updateInviteCodeUI();

  try {
    selectStandardChannelButton(mode);
    bus.emit('audio:set-channel-mode', mode);
  } catch (e) {
    log.warn('[Setup] setChannelMode failed', e);
  }

  setState('network.myDeviceLabel', PEER_NAME_PREFIX);
  updateRoleBadge();

  setupSetGuestJoinBusy(true);

  renderJoiningActions(autoCode, true);

  _pendingPasswordJoin = { code: autoCode, mode, inviteLink: true };
  if (activation && !(await finishGuestActivation(activation))) return;
  if (isProRoomCode(autoCode)) {
    await _handleProRoomJoin(autoCode);
    return;
  }
  joinSession(autoCode);
}

async function _handleProRoomJoin(code: string): Promise<void> {
  const generation = _joinPreparationGeneration;
  const signal = getSetupOverlayAbort()?.signal;
  _proJoinGeneration = generation;
  const isCurrent = () =>
    generation === _joinPreparationGeneration &&
    !signal?.aborted &&
    !getState('setup.sessionStarted');
  try {
    const joined = await enterProRoomFromSetup(code);
    if (!isCurrent()) return;
    if (joined === 'reload-required') {
      // The Refresh needed dialog already explained it. Draw [Back | Refresh]
      // as the other Refresh needed paths do (setup.ts): Back leaves the way
      // this route came, home for an invite link, a step back on the setup
      // screen for a typed code (owner decision 2026-10-29).
      restoreGuestJoinControlsAfterFailure(null, true);
      return;
    }
    if (!joined) {
      restoreGuestSetupRole();
      restoreJoinControlsAfterPasswordCancel();
      return;
    }
    // A PRO member connects through the server control bridge, which does not
    // emit the ordinary-room guest success event. Synthesize the same one-time
    // setup UI commit for every equal PRO participant.
    if (!getState('setup.sessionStarted')) bus.emit('setup:guest-join-success');
  } catch (error) {
    if (!isCurrent()) return;
    restoreGuestSetupRole();
    log.error('[Setup] PRO room join failed', error);
    // As for a Standard room (setup.ts), only a code typed here is worth
    // checking again. The screen of an invite link has no code field.
    const isUnknownCode = isUnknownProRoomCode(error);
    const isTypedCode = getPendingAutoJoinCode() !== code;
    bus.emit('setup:guest-join-failure', {
      error,
      userMessage:
        isUnknownCode && !isTypedCode ? t('pro.connect_failed') : describeProRoomJoinFailure(error),
      invalidCode: isUnknownCode && isTypedCode,
    });
  } finally {
    if (_proJoinGeneration === generation) _proJoinGeneration = null;
  }
}

function proceedToGuestCode(mode: number): void {
  setPendingGuestRoleMode(mode);
  const input = setupEl('setup-join-code') as HTMLInputElement | null;

  animateTransition(() => {
    setupShowRoleArea(false);
    setupShowAutoJoinArea(false);
    setupShowJoinArea(true);
  });

  setupRenderActionsInTransition(
    [
      {
        id: 'btn-setup-back',
        html: BACK_SVG,
        ariaLabelKey: 'dialog.go_back',
        kind: 'icon-only',
        onClick: goBackFromGuest,
      },
      {
        id: 'btn-setup-confirm',
        textKey: 'common.start',
        kind: 'primary',
        onClick: () => startSetupJoinWithRole(getPendingGuestRoleMode()),
      },
    ],
    'horizontal-with-back',
    () => {
      prepareGuestStartControls();
      // Not before: the field takes no focus until its step shows. On a
      // computer the code can be typed at once; on a phone or tablet, with a
      // pen or mouse too, the keyboard would cover the QR button.
      if (hasHoverPointer() && !IS_IOS && !IS_ANDROID) input?.focus({ preventScroll: true });
    },
  );

  initGuestQrScanner({
    isCurrent: () =>
      isStandardRoomRole('guest') &&
      !getState('setup.sessionStarted') &&
      !getState('network.isConnecting') &&
      !input?.disabled &&
      setupEl('setup-join-area')?.style.display !== 'none',
    onStartFromGesture: () => {
      _scannerActivation = prepareSetupStartFromGesture();
    },
    onCode: (code) => {
      if (!input) return;
      setupSetGuestJoinError(null);
      input.value = code;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      startSetupJoinWithRole(getPendingGuestRoleMode(), true);
    },
    onError: (reason) => {
      setupSetGuestJoinError(null);
      if (reason === 'decoder-reload-required') {
        const error = createLazyFeatureLoadError('qr-scanner', reason);
        bus.emit('app:lazy-feature-load-failed', 'qr-scanner', error);
        return;
      }
      const messageKey =
        reason === 'permission-denied'
          ? 'setup.camera_permission_denied'
          : reason === 'camera-not-found'
            ? 'setup.camera_not_found'
            : reason === 'camera-start-stalled'
              ? 'setup.camera_stream_stalled'
              : reason === 'network-unavailable'
                ? 'error.network_issue'
                : 'setup.camera_unavailable';
      if (reason === 'network-unavailable') {
        showToast(t(messageKey));
        return;
      }
      // Every camera message has a second line that sends the person to the
      // code field, so it leaves the field free and goes once they are there.
      const field = input?.closest('.setup-code-area-bottom');
      const fieldAndLabel = document.createRange();
      if (field) fieldAndLabel.selectNodeContents(field);
      const fieldFocused = new AbortController();
      input?.addEventListener('focus', () => fieldFocused.abort(), { once: true });
      showToast(t(messageKey), {
        durationMs: 6000,
        above: fieldAndLabel,
        signal: fieldFocused.signal,
      });
    },
  });

  if (input) {
    // Restore auto-join code from QR scan (if any), otherwise clear
    const autoCode = getPendingAutoJoinCode();
    if (autoCode) {
      input.value = autoCode;
    } else {
      input.value = '';
    }
  }
}

/** Expose progress from the existing setup owners without disclosing form values. */
export function guestAdmissionStatus(
  target = getPendingAutoJoinCode(),
): 'joining' | 'password-required' | 'interaction-required' | 'join-failed' | null {
  if (getState('setup.sessionStarted')) return null;
  if (_roomPasswordPromptOpen) return 'password-required';
  if (
    // A stray claim on a welcome or Standard link must never be consumed by
    // automation. Only entering a PRO room can take the one-time credential.
    (isProRoomCode(target) && hasPendingProRoomClaim()) ||
    document.getElementById('dialog-overlay')?.getAttribute('aria-hidden') === 'false'
  )
    return 'interaction-required';
  if (
    _youtubeGate?.pending ||
    _waitingForActivation ||
    _proJoinGeneration !== null ||
    getState('network.isConnecting')
  )
    return 'joining';
  // A PRO room leaves the explanation to its dialog, without a line on this screen.
  if (_reloadRequired) return 'join-failed';
  if (isStandardRoomRole('guest')) {
    const invite = getPendingAutoJoinCode();
    const area = setupEl(invite ? 'setup-auto-join-area' : 'setup-join-area');
    const message = setupEl(invite ? 'setup-auto-join-error' : 'setup-guest-error');
    const code = invite ?? (setupEl('setup-join-code') as HTMLInputElement | null)?.value;
    if (
      area?.style.display === 'flex' &&
      message &&
      !message.hidden &&
      message.textContent &&
      code &&
      /^\d{6}$/.test(code.replace(/\s/g, ''))
    )
      return 'join-failed';
  }
  return null;
}

/** After such a failure only a reload helps, like the Refresh button on screen. */
export function isGuestReloadRequired(): boolean {
  return _reloadRequired;
}

/** The setup owner observes completion. A PIN dialog must leave the CLI free to read room.get. */
export function joinControlledRoom(code: string): boolean {
  const status = guestAdmissionStatus(code);
  if ((status !== null && status !== 'join-failed') || getState('setup.sessionStarted'))
    return false;
  const invite = getPendingAutoJoinCode();
  if (invite) {
    if (code !== invite) return false;
    observeGuestJoin(_handleInviteLinkJoin(DEFAULT_SETUP_ROLE));
  } else {
    // By the role: after Back the buttons of the first screen can still be on their way.
    if (!isStandardRoomRole('guest')) {
      startGuestFlow();
      // The gate saves the next tap for a ready player, and a command has no tap to save.
      _youtubeGate?.cancel();
    }
    const input = setupEl('setup-join-code') as HTMLInputElement | null;
    if (!input || input.disabled || !isStandardRoomRole('guest')) return false;
    input.value = code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    observeGuestJoin(handleSetupJoinWithRole(DEFAULT_SETUP_ROLE));
  }
  return true;
}

export async function handleSetupJoinWithRole(
  mode: number | null,
  preserveQrScannerSuccess = false,
): Promise<void> {
  if (
    _youtubeGate?.pending ||
    _waitingForActivation ||
    _proJoinGeneration !== null ||
    getState('network.isConnecting')
  )
    return;
  setupSetGuestJoinError(null);
  if (mode === null || mode === undefined) {
    showToast(t('setup.select_role_alt'));
    return;
  }

  const appRole = getState('network.appRole');
  if (appRole !== 'guest') return;

  const input = setupEl('setup-join-code') as HTMLInputElement | null;
  const codeRaw = (input ? input.value : '').trim();
  const code = codeRaw.replace(/\s+/g, '');

  if (!/^\d{6}$/.test(code)) {
    setupSetGuestJoinError(t('setup.six_digit_enter'), false, true);
    if (input) input.focus();
    return;
  }

  if (!preserveQrScannerSuccess) stopGuestQrScanner();
  // QR recognition is asynchronous. Its real scan-button tap already activated
  // media; pretending the recognition callback is another gesture loses iOS audio.
  const activation = preserveQrScannerSuccess ? _scannerActivation : prepareSetupStartFromGesture();

  setState('network.lastJoinCode', code);
  updateInviteCodeUI();

  try {
    selectStandardChannelButton(mode);
    bus.emit('audio:set-channel-mode', mode);
  } catch (e) {
    log.warn('[Setup] setChannelMode failed', e);
  }

  setState('network.myDeviceLabel', PEER_NAME_PREFIX);
  updateRoleBadge();

  setupSetGuestJoinBusy(true);
  // Note: isConnecting is set inside joinSession() — do NOT pre-set here
  // (pre-setting would block joinSession's own guard)
  updateRoleBadge();

  renderJoiningActions(code, false);

  _pendingPasswordJoin = { code, mode, inviteLink: false };
  if (activation && !(await finishGuestActivation(activation))) return;
  if (isProRoomCode(code)) {
    await _handleProRoomJoin(code);
    return;
  }
  joinSession(code);
}

/** Synchronous adapter for DOM/setup action callbacks that cannot observe a returned Promise. */
function startSetupJoinWithRole(mode: number | null, preserveQrScannerSuccess = false): void {
  observeGuestJoin(handleSetupJoinWithRole(mode, preserveQrScannerSuccess));
}

function restoreJoinControlsAfterPasswordCancel(): void {
  cancelGuestPreparation();
  setupSetGuestJoinBusy(false);
  setupSetGuestJoinError(null);

  if (_pendingPasswordJoin?.inviteLink) {
    _renderInviteLinkActions();
    return;
  }

  setupRenderActions(
    [
      {
        id: 'btn-setup-back',
        html: BACK_SVG,
        ariaLabelKey: 'dialog.go_back',
        kind: 'icon-only',
        onClick: goBackFromGuest,
      },
      {
        id: 'btn-setup-confirm',
        textKey: 'common.start',
        kind: 'primary',
        onClick: () => startSetupJoinWithRole(getPendingGuestRoleMode() ?? null),
      },
    ],
    'horizontal-with-back',
  );

  const input = setupEl('setup-join-code') as HTMLInputElement | null;
  if (input) {
    input.disabled = false;
    if (_pendingPasswordJoin?.code) input.value = _pendingPasswordJoin.code;
    input.focus();
  }
  prepareGuestStartControls();
}

export function restoreGuestJoinControlsAfterFailure(
  message: string | null,
  reloadRequired = false,
  invalidCode = false,
): void {
  cancelGuestPreparation();
  _reloadRequired = reloadRequired;
  setupSetGuestJoinBusy(false);
  const inviteLink = _pendingPasswordJoin?.inviteLink ?? !!getPendingAutoJoinCode();
  setupSetGuestJoinError(message, inviteLink, invalidCode);
  const retry = !!message;

  if (inviteLink) {
    _renderInviteLinkActions(retry, reloadRequired);
    return;
  }

  setupRenderActions(
    [
      {
        id: 'btn-setup-back',
        html: BACK_SVG,
        ariaLabelKey: 'dialog.go_back',
        kind: 'icon-only',
        onClick: goBackFromGuest,
      },
      {
        id: 'btn-setup-confirm',
        textKey: reloadRequired ? 'common.refresh' : retry ? 'common.retry' : 'common.start',
        kind: 'primary',
        onClick: reloadRequired
          ? () => scheduleDocumentReload(t('dialog.refreshing_session'))
          : () => startSetupJoinWithRole(getPendingGuestRoleMode() ?? null),
      },
    ],
    'horizontal-with-back',
  );

  const input = setupEl('setup-join-code') as HTMLInputElement | null;
  if (input) {
    input.disabled = false;
    if (_pendingPasswordJoin?.code) input.value = _pendingPasswordJoin.code;
    input.focus();
  }
  if (!reloadRequired) prepareGuestStartControls();
}

function renderPasswordRetryBusy(code: string, inviteLink: boolean): void {
  setupSetGuestJoinError(null);
  setupSetGuestJoinBusy(true);
  renderJoiningActions(code, inviteLink);
}

export async function promptForRoomPassword(
  reason: 'required' | 'invalid' | 'timeout' = 'required',
): Promise<void> {
  const pending = _pendingPasswordJoin;
  if (!pending || _roomPasswordPromptOpen) return;

  _roomPasswordPromptOpen = true;
  setupSetGuestJoinBusy(false);

  // A refused PIN is a wrong value: the prompt keeps its own sentence and the
  // refusal is the red line under the boxes (owner decision 2026-11-03). A
  // timeout is about the connection, so its message stays above.
  const messageKey =
    reason === 'timeout' ? 'dialog.room_password_timeout_msg' : 'dialog.room_password_msg';

  let activation: Promise<boolean> | null = null;
  const result = await showDialog({
    title: t('dialog.room_password_title'),
    message: t(messageKey),
    inputField: {
      placeholder: t('dialog.room_password_placeholder'),
      maxLength: 8,
      inputMode: 'numeric',
      pattern: '[0-9]*',
      autocomplete: 'one-time-code',
      splitEvery: 4,
      separator: '-',
      validator: (value) =>
        /^\d{8}$/.test(value.trim()) ? null : t('connect.room_password_invalid'),
      initialError: reason === 'invalid' ? t('dialog.room_password_retry_msg') : undefined,
    },
    buttonText: t('common.ok'),
    secondaryText: t('common.cancel'),
    defaultFocus: 'primary',
    onPrimaryActivation: () => {
      activation = prepareSetupStartFromGesture();
    },
  });

  _roomPasswordPromptOpen = false;

  if (result.action !== 'ok') {
    restoreJoinControlsAfterPasswordCancel();
    return;
  }

  const password = (result.inputValue || '').replace(/\D+/g, '').slice(0, 8);
  if (!/^\d{8}$/.test(password)) {
    restoreJoinControlsAfterPasswordCancel();
    return;
  }

  setPendingGuestRoleMode(pending.mode);
  setState('network.lastJoinCode', pending.code);
  updateInviteCodeUI();
  renderPasswordRetryBusy(pending.code, pending.inviteLink);
  if (activation && !(await finishGuestActivation(activation))) return;
  joinSession(pending.code, password);
}

export function clearPendingRoomPasswordJoin(): void {
  cancelGuestPreparation();
  _pendingPasswordJoin = null;
  _roomPasswordPromptOpen = false;
  setupSetGuestJoinError(null);
}
