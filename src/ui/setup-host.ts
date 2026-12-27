/**
 * MUSIXQUARE — Setup Host Flow
 *
 * Host session creation: assign the default Center role, generate a code, and
 * start the session.
 *
 * IMPORTANT: This file must NOT import from setup.ts (circular dependency).
 * It imports shared helpers from setup-shared.ts instead.
 */

import { log } from '../core/log.ts';
import { getState, setState } from '../core/state.ts';
import { setManagedTimer } from '../core/timers.ts';
import { scheduleDocumentReload } from '../core/session-reset.ts';
import {
  isLazyFeatureLoadError,
  wasOfflineLazyFeatureFailure,
} from '../core/lazy-feature-failure.ts';
import {
  isOfflineSignalingSetupFailure,
  isServiceMaintenanceFailure,
} from '../network/setup-offline-failure.ts';
import { isHandledByForcedAppUpdate } from '../core/app-build.ts';
import { clearLatestPinnedNotice } from '../chat/protocol.ts';
import { isDemoPromptDue } from '../demo/storage.ts';
import { createHostSessionWithShortCode, broadcastDeviceList } from '../network/peer.ts';
import {
  t,
  bus,
  updateRoleBadge,
  updateInviteCodeUI,
  selectStandardChannelButton,
  BACK_SVG,
  getHostCodeFlowId,
  incrementHostCodeFlowId,
  setupEl,
  setupShowJoinArea,
  setupShowAutoJoinArea,
  setupShowCodeArea,
  setupShowWelcome,
  setupShowRoleArea,
  setupHighlightJoinRole,
  setupSetHostError,
  setupSetCode,
  setupRenderActions,
  setupRenderActionsInTransition,
  hideSetupOverlay,
} from './setup-shared.ts';
import { preloadInviteQrEncoder } from '../core/invite-qr.ts';
import { animateTransition } from './dom.ts';
import { setupFailureReason } from './setup-failure-reason.ts';
import type { SetupFailureReason } from '../control/browser.ts';
import { precreateYouTubePlayer } from '../youtube/player.ts';
import { prepareSetupStartFromGesture } from './setup-start.ts';
import {
  finishHostInviteLoading,
  resetHostInviteVisual,
  revealHostInviteQr,
} from './setup-host-invite.ts';
import { confirmLeaveSession } from './leave-session-confirmation.ts';
import { hasGuestsInStandardRoomHere, isStandardRoomRole } from '../rooms/authority.ts';

// ─── Host Flow ───────────────────────────────────────────────────

/** goBack callback — set by the orchestrator to avoid circular imports */
let _goBack: () => void = () => {};
const DEFAULT_SETUP_ROLE = 0;
let failedCodeFlow: { flowId: number; reason: SetupFailureReason } | null = null;

function isActiveHostCodeFlow(flowId: number): boolean {
  return (
    flowId === getHostCodeFlowId() &&
    isStandardRoomRole('host') &&
    !getState('setup.sessionStarted')
  );
}

/** The same Retry as the code screen. A new attempt or Back advances this flow ID. */
export function canRetryHostCreation(): boolean {
  const reason = hostCreationFailure();
  return reason !== null && reason !== 'reload-required' && reason !== 'update-required';
}

/** Why the creation on screen failed, or null when none is. */
export function hostCreationFailure(): SetupFailureReason | null {
  return failedCodeFlow && isActiveHostCodeFlow(failedCodeFlow.flowId)
    ? failedCodeFlow.reason
    : null;
}

/** The Back of that screen, for a command that goes on from the first one. */
export function leaveFailedHostCreation(): void {
  if (hostCreationFailure()) _goBack();
}

export function setHostGoBack(fn: () => void): void {
  _goBack = fn;
}

/**
 * Back from the code screen. Others can join as soon as the code shows, and
 * going back ends the room for them, so it asks once somebody is in.
 */
async function leaveHostCodeScreen(): Promise<void> {
  if (hasGuestsInStandardRoomHere()) {
    const flowId = getHostCodeFlowId();
    if (!(await confirmLeaveSession('start-screen'))) return;
    // The room may have started or been replaced while the question was open.
    if (!isActiveHostCodeFlow(flowId)) return;
  }
  _goBack();
}

function startHostCodeFlow(mode: number): void {
  proceedToHostCode(mode).catch((error) => {
    log.error('[Setup] Host-code flow escaped its operation boundary', error);
  });
}

// The setup button returns immediately. A control client waits for the same
// invitation to finish, then enters the session if setup still owns the flow.
export function startHostFlow(): void;
export function startHostFlow(options: { startWhenReady: true }): Promise<string | undefined>;
export function startHostFlow(options?: {
  startWhenReady: true;
}): void | Promise<string | undefined> {
  incrementHostCodeFlowId();
  setupSetHostError(null);

  setState('network.appRole', 'host');
  // A Back just before this start may have left the flag on: its delayed reset
  // skips a host, and the room would then stay silent about every guest who leaves.
  setState('network.isIntentionalDisconnect', false);
  setState('setup.sessionStarted', false);

  // Eagerly pre-create the hidden iOS YouTube prime player now (async), well
  // before the "Start" tap, so a ready player exists for the gesture-bound
  // bounce in startSessionFromHost(). No-op off iOS / in C mode.
  precreateYouTubePlayer();
  // Role selection is not exposed in the current setup, so default hosts to
  // the center speaker while keeping the existing role-area state coherent.
  try {
    selectStandardChannelButton(DEFAULT_SETUP_ROLE);
    setupHighlightJoinRole(DEFAULT_SETUP_ROLE);
  } catch (e) {
    log.warn(e);
  }

  // Apply the welcome-to-host-flow DOM changes in one transition snapshot.
  // Hide the carousel inside it too: hidden before the snapshot, its area
  // would flash empty before the invite QR fades in.
  animateTransition(() => {
    setupShowJoinArea(false);
    setupShowAutoJoinArea(false);
    setupShowCodeArea(false);
    setupShowWelcome(false);
    setupShowRoleArea(false);
    const sliderArea = setupEl('ob-slider-area');
    if (sliderArea) sliderArea.hidden = true;
  });
  if (options?.startWhenReady === true) return proceedToHostCode(DEFAULT_SETUP_ROLE, true);
  startHostCodeFlow(DEFAULT_SETUP_ROLE);
}

async function proceedToHostCode(mode: number, start = false): Promise<string | undefined> {
  const appRole = getState('network.appRole');
  if (appRole !== 'host') return;

  const flowId = incrementHostCodeFlowId();
  failedCodeFlow = null;
  const inviteFlowIsCurrent = (): boolean => isActiveHostCodeFlow(flowId);
  setupSetHostError(null);
  // Fetch the QR encoder alongside the code, not after it: a late encoder
  // splits the code and QR reveals into two steps.
  preloadInviteQrEncoder();

  try {
    selectStandardChannelButton(mode);
  } catch (e) {
    log.warn(e);
  }

  animateTransition(() => {
    setupShowRoleArea(false);
    setupShowCodeArea(true);
  });
  // After the step's transition is batched (Retry batches none before
  // this), so the loading spinner waits for that transition to end and is
  // never in its images (setup-host-invite.ts).
  resetHostInviteVisual();

  const codeEl = setupEl('setup-code');
  if (codeEl) {
    if (codeEl.tagName === 'INPUT') (codeEl as HTMLInputElement).value = '------';
    else codeEl.textContent = '------';
  }
  setupEl('setup-host-code-status')?.replaceChildren();

  setupRenderActionsInTransition(
    [
      {
        id: 'btn-setup-back',
        html: BACK_SVG,
        ariaLabelKey: 'dialog.go_back',
        kind: 'icon-only',
        onClick: () => _goBack(),
      },
      { id: 'btn-setup-confirm', textKey: 'common.wait', kind: 'secondary', disabled: true },
    ],
    'horizontal-with-back',
  );

  try {
    const code = await createHostSessionWithShortCode();

    // User navigated away while code was loading — discard stale result
    if (flowId !== getHostCodeFlowId()) {
      log.info('[Setup] Host code flow cancelled (user navigated away)');
      return;
    }

    setState('network.sessionCode', code);
    setupSetCode(code);
    updateInviteCodeUI();
    setState('network.myDeviceLabel', 'HOST');
    updateRoleBadge();
    revealHostInviteQr(code, inviteFlowIsCurrent).catch((error) => {
      log.warn('[Setup] Host invitation QR flow escaped its loader boundary', error);
    });

    setupRenderActions(
      [
        {
          id: 'btn-setup-back',
          html: BACK_SVG,
          ariaLabelKey: 'dialog.go_back',
          kind: 'icon-only',
          onClick: () => {
            leaveHostCodeScreen().catch((error) => {
              log.warn('[Setup] Leave-room dialog failed', error);
            });
          },
        },
        {
          id: 'btn-setup-confirm',
          textKey: 'common.start',
          kind: 'primary',
          onClick: () => startSessionFromHost(mode),
        },
      ],
      'horizontal-with-back',
    );
    if (start && inviteFlowIsCurrent()) startSessionFromHost(mode);
    return code;
  } catch (e) {
    // User navigated away — ignore the error silently
    if (flowId !== getHostCodeFlowId()) return;

    log.error('[Setup] Host session init failed', e);
    finishHostInviteLoading();
    const reloadRequired = isLazyFeatureLoadError(e);
    // Offline room guidance: the line names the network when the browser
    // reports none as creation fails and no server answered, or for a room
    // chunk that failed while it reported none. Retry or Refresh stays.
    const offline = reloadRequired
      ? wasOfflineLazyFeatureFailure(e)
      : isOfflineSignalingSetupFailure(e);
    // The forced update dialog owns a refusal below the App build floor: no
    // error text under it (Retry stays, for when the dialog cannot show).
    const forcedUpdate = isHandledByForcedAppUpdate(e);
    failedCodeFlow = { flowId, reason: setupFailureReason(e) };
    setupSetHostError(
      forcedUpdate
        ? null
        : t(
            offline
              ? 'error.network_issue'
              : reloadRequired
                ? 'dialog.sw_update_msg'
                : isServiceMaintenanceFailure(e)
                  ? 'error.service_maintenance'
                  : 'error.session_create_fail',
          ),
    );
    setupRenderActions(
      [
        {
          id: 'btn-setup-back',
          html: BACK_SVG,
          ariaLabelKey: 'dialog.go_back',
          kind: 'icon-only',
          onClick: () => _goBack(),
        },
        {
          id: 'btn-setup-confirm',
          textKey: reloadRequired ? 'common.refresh' : 'common.retry',
          kind: 'primary',
          onClick: reloadRequired
            ? () => scheduleDocumentReload(t('dialog.refreshing_session'))
            : () => startHostCodeFlow(mode),
        },
      ],
      'horizontal-with-back',
    );
  }
}

function startSessionFromHost(mode: number = DEFAULT_SETUP_ROLE): void {
  const appRole = getState('network.appRole');
  if (appRole !== 'host' || getState('setup.sessionStarted')) return;

  // Read before the Start gesture records app use: a first-time host gets the
  // demo prompt next, which would cover the hint and gives it on Later instead.
  const demoPromptComes = isDemoPromptDue();

  prepareSetupStartFromGesture()?.catch((error: unknown) => {
    log.warn('[Setup] Host media activation failed', error);
  });

  try {
    selectStandardChannelButton(mode);
    bus.emit('audio:set-channel-mode', mode);
  } catch (e) {
    log.warn(e);
  }

  // The pinned-notice cache is module-scoped, so a new host session starts clean.
  clearLatestPinnedNotice();
  setState('setup.sessionStarted', true);
  hideSetupOverlay();
  updateRoleBadge();

  // Show host in device list immediately (don't wait for a guest to connect)
  broadcastDeviceList();

  // Wait for the View Transition, then bring the button into a short window
  // before it blinks. Focus stays where it is.
  if (!demoPromptComes) {
    setManagedTimer(
      'host-start-blink',
      () => bus.emit('ui:reveal-media-source', { focus: false }),
      400,
    );
  }
}
