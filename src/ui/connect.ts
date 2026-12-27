/**
 * MUSIXQUARE — Connect Tab (UI)
 *
 * Manages: QR code generation for session joining and connected device list
 * rendering (mobile + desktop sub-panel).
 */

import { drawInviteQr } from '../core/invite-qr.ts';
import { log } from '../core/log.ts';
import { bus, createBusScope } from '../core/events.ts';
import { clearManagedTimer, getManagedTimer, setManagedTimer } from '../core/timers.ts';
import { getState, setState } from '../core/state.ts';
import { playUiTouchSoundForPress } from '../audio/ui-sounds.ts';
import { t, type I18nKey } from '../i18n/index.ts';
import { renderLocalizedPlaceholder } from '../i18n/placeholder.ts';
import { showDialog } from './dialog.ts';
import { confirmLeaveSession } from './leave-session-confirmation.ts';
import { showLoader, showToast } from './toast.ts';
import {
  copyTextToClipboard,
  finishOverlayExit,
  getUiElement,
  getFocusableWithin,
  onWindowBack,
  startOverlayExit,
  syncOverlayState,
  syncScrollTabStop,
  wrapFocusWithin,
  trackClosingCssTransition,
  trackOverlayExit,
} from './dom.ts';
import { navigateHome, returnToRoomStart } from '../core/navigation.ts';
import {
  getRoomContext,
  hasRoomCapability,
  roomCapabilityStatus,
  isStandardRoomOpenHere,
  isStandardRoomRole,
  subscribeRoomAuthorityLifecycle,
} from '../rooms/authority.ts';
import { retryPeerSignalingConnection } from '../network/peer.ts';
import { changeStandardRoomPin } from '../network/standard-room-pin.ts';
import { ProRoomApiError, isServiceMaintenance } from '../pro-room/api-error.ts';
import { normalizeProRoomPin } from '../pro-room/room-code.ts';
import { restartProRoomTransportRecovery } from '../pro-room/transport-recovery.ts';
import { requestAccountNicknameChange } from './account.ts';
import { MATERIAL_ELASTIC_SPINNER_PARTS } from './material-elastic-spinner.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';
import { isAvailableFocusTarget, isFocusLost } from './focus-target.ts';
import { trackScrollEdges, updateScrollEdges } from './scroll-edges.ts';
import { createRevealPanel, setRevealPanelOpen } from './reveal-panel.ts';
import { deviceDisplayName } from '../rooms/device-name.ts';
import { groupConnectedRoomMembers, type ConnectedRoomMember } from '../rooms/member-directory.ts';
import { showRoomCapabilityRequired } from '../rooms/permission-feedback.ts';
import type {
  DeviceInfo,
  DevicePlatform,
  RoomCapability,
  StandardRoomPermissionSet,
} from '../types/index.ts';
import type {
  ProRoomAdministrator,
  ProRoomPermission,
  ProRoomPermissionSet,
} from '../pro-room/contracts.ts';

let _langObserver: MutationObserver | null = null;
let _lastDeviceList: DeviceInfo[] = [];
let _lastProAdministrators: ProRoomAdministrator[] = [];
const _expandedDeviceMemberKeys = new Set<string>();
let _deviceExpansionRoomBoundary = '';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDevicePlatform(value: unknown): value is DevicePlatform {
  return (
    value === 'ios' ||
    value === 'android' ||
    value === 'windows' ||
    value === 'macos' ||
    value === 'linux' ||
    value === 'other'
  );
}

function isRoomCapability(value: unknown): value is RoomCapability {
  return (
    value === 'media.add' ||
    value === 'queue.mutate' ||
    value === 'playback.control' ||
    value === 'effects.control' ||
    value === 'asset.upload' ||
    value === 'system-audio.publish' ||
    value === 'members.manage' ||
    value === 'chat.notice' ||
    value === 'room.configure' ||
    value === 'coordinator.eligible'
  );
}

function isDeviceInfo(value: unknown): value is DeviceInfo {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    typeof value.isOp === 'boolean' &&
    typeof value.isHost === 'boolean' &&
    typeof value.status === 'string' &&
    (value.joinOrder === undefined || typeof value.joinOrder === 'number') &&
    (value.connectionType === undefined || typeof value.connectionType === 'string') &&
    (value.devicePlatform === undefined || isDevicePlatform(value.devicePlatform)) &&
    (value.memberId === undefined || typeof value.memberId === 'string') &&
    (value.memberDisplayNumber === undefined || typeof value.memberDisplayNumber === 'number') &&
    (value.isAuthenticated === undefined || typeof value.isAuthenticated === 'boolean') &&
    (value.role === undefined ||
      value.role === 'owner' ||
      value.role === 'controller' ||
      value.role === 'member') &&
    (value.capabilities === undefined ||
      (Array.isArray(value.capabilities) && value.capabilities.every(isRoomCapability)))
  );
}

function normalizeDeviceInfo(value: unknown): DeviceInfo | null {
  if (isDeviceInfo(value)) return value;
  if (!isRecord(value)) return null;

  // PeerJS BinaryPack serializes an own-property `undefined` as `null`.
  // Remove only nullable optional fields before applying the strict validator;
  // malformed non-null authority data still rejects the whole projection.
  const normalized = { ...value };
  if (normalized.joinOrder === null) delete normalized.joinOrder;
  if (normalized.connectionType === null) delete normalized.connectionType;
  if (normalized.devicePlatform === null) delete normalized.devicePlatform;
  if (normalized.memberId === null) delete normalized.memberId;
  if (normalized.memberDisplayNumber === null) delete normalized.memberDisplayNumber;
  if (normalized.isAuthenticated === null) delete normalized.isAuthenticated;
  if (normalized.role === null) delete normalized.role;
  if (normalized.capabilities === null) delete normalized.capabilities;

  return isDeviceInfo(normalized) ? normalized : null;
}

// ─── Host-Ctrl Lock (shared pattern) ────────────────────────────

function _canEditHostOwnedSetting(): boolean {
  return getState('network.appRole') === 'host' && !getState('network.hostConn');
}

function _guardHostSettingCtrl(): boolean {
  if (!_canEditHostOwnedSetting()) {
    showToast(t('toast.host_setting_required'));
    return true;
  }
  return false;
}

// ─── QR Code Generation ─────────────────────────────────────────

const _qrGeneration = new Map<string, number>();
const INVITE_LINK_ICON_PATH =
  'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z';
const SIGNALING_RECOVERY_ICON_PATH =
  'M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h8V3l-3.35 3.35z';

/** The code each area shows its QR for. Without a drawn QR there is none, so reopening retries. */
const _qrDrawnCode = new Map<string, string>();

function createCopyInviteButton(): HTMLButtonElement {
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn-copy-invite-link';
  copyBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${INVITE_LINK_ICON_PATH}"/></svg><span class="material-elastic-spinner signaling-recovery-spinner" aria-hidden="true">${MATERIAL_ELASTIC_SPINNER_PARTS}</span><span data-i18n="connect.copy_invite_link">${t('connect.copy_invite_link')}</span>`;
  const copyInviteLink = async (): Promise<void> => {
    const healthStatus = getState('network.signalingHealth').status;
    if (healthStatus === 'expired') {
      setSignalingRecoveryDialogState('expired');
      return;
    }
    if (_manualSignalingRecovery || healthStatus === 'reconnecting') return;
    if (healthStatus === 'exhausted') {
      await beginManualSignalingRecovery();
      return;
    }
    // Clipboard: normal readable URL. Invite OG cards use English copy, so the
    // URL needs no per-host-language query suffix.
    const shareUrl = `${location.origin}/${getState('network.sessionCode')}`;
    // Route through copyTextToClipboard so the textarea+execCommand fallback
    // kicks in on insecure contexts (HTTP LAN) and restricted webviews
    // (Toss in-app) where navigator.clipboard may reject or be absent.
    const ok = await copyTextToClipboard(shareUrl);
    showToast(ok ? t('connect.link_copied') : t('toast.copy_failed'));
  };
  copyBtn.addEventListener('click', () => {
    copyInviteLink().catch((error) => {
      log.warn('[Connect] Invite-link copy failed', error);
      showToast(t('toast.copy_failed'));
    });
  });
  return copyBtn;
}

/** The link works without its QR, so its button stands under the text too. */
function showQrText(container: HTMLElement, key: I18nKey): void {
  const button =
    container.querySelector<HTMLButtonElement>('.btn-copy-invite-link') ?? createCopyInviteButton();
  const wasFocused = document.activeElement === button;
  renderLocalizedPlaceholder(container, key, 'qr-placeholder');
  container.appendChild(button);
  if (wasFocused) button.focus({ preventScroll: true });
  renderSignalingRecoveryControls();
}

async function generateQR(containerId: string): Promise<void> {
  const container = getUiElement(containerId);
  if (!container) return;

  const sessionCode = getState('network.sessionCode') || '';
  const hasSession = getState('setup.sessionStarted') && /^\d{6}$/.test(sessionCode);
  if (hasSession && _qrDrawnCode.get(containerId) === sessionCode) {
    if (container.querySelector('.qr-svg')) return;
  }

  const gen = (_qrGeneration.get(containerId) ?? 0) + 1;
  _qrGeneration.set(containerId, gen);
  _qrDrawnCode.delete(containerId);

  if (!hasSession) {
    renderLocalizedPlaceholder(container, 'connect.no_session', 'qr-placeholder');
    renderSignalingRecoveryControls();
    return;
  }

  showQrText(container, 'connect.generating_qr');

  try {
    const svg = await drawInviteQr(sessionCode);
    // Discard stale result if another generateQR call started for this container
    if (_qrGeneration.get(containerId) !== gen) return;
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('connect.invite_qr_aria'));
    svg.setAttribute('data-i18n-aria-label', 'connect.invite_qr_aria');
    container.querySelector('.qr-placeholder')?.replaceWith(svg);
    _qrDrawnCode.set(containerId, sessionCode);
  } catch (e) {
    if (_qrGeneration.get(containerId) !== gen) return;
    log.warn('[Connect] QR generation failed', e);
    showQrText(container, 'connect.qr_load_failed');
  }
}

function refreshAllQR(): void {
  generateQR('qr-container').catch((error) => {
    log.warn('[Connect] Mobile QR refresh failed', error);
  });
  generateQR('desktop-qr-container').catch((error) => {
    log.warn('[Connect] Desktop QR refresh failed', error);
  });
}

const SIGNALING_RECOVERY_OVERLAY_ID = 'signaling-recovery-overlay';

type SignalingRecoveryDialogState = 'closed' | 'failed' | 'expired';

interface ManualSignalingRecovery {
  readonly boundary: string;
  retryStarted: boolean;
}

let _manualSignalingRecovery: ManualSignalingRecovery | null = null;
let _signalingRecoveryDialogState: SignalingRecoveryDialogState = 'closed';
let _signalingRecoveryDialogBoundary: string | null = null;
let _signalingRecoveryDialogPreviousFocus: HTMLElement | null = null;
let _signalingExhaustionSeen = false;

function signalingRecoveryBoundary(): string {
  const room = getRoomContext();
  return [
    room.kind,
    room.roomId ?? '',
    getState('network.appRole'),
    getState('network.sessionCode'),
  ].join(':');
}

function syncSignalingInviteButtons(): void {
  const health = getState('network.signalingHealth');
  const mode =
    health.status === 'expired'
      ? 'expired'
      : _manualSignalingRecovery || health.status === 'reconnecting'
        ? 'recovering'
        : health.status === 'exhausted'
          ? 'recover'
          : 'copy';
  const labelKey =
    mode === 'expired'
      ? 'connect.signaling_expired'
      : mode === 'recovering'
        ? 'connect.signaling_recovering'
        : mode === 'recover'
          ? 'connect.signaling_recover_action'
          : 'connect.copy_invite_link';
  const label = t(labelKey);

  // Without the host's server link nobody new can join, so its QR and code fade
  // with the button. Another device's link says nothing about the room.
  document.documentElement.classList.toggle(
    'room-invites-paused',
    mode !== 'copy' && getState('setup.sessionStarted') && isStandardRoomRole('host'),
  );

  document.querySelectorAll<HTMLButtonElement>('.btn-copy-invite-link').forEach((button) => {
    button.dataset.mode = mode;
    // Keep the pressed trigger focusable while work is in flight. Native
    // `disabled` drops focus to <body> in Chromium; the click guard above
    // provides the same single-flight behavior without losing context.
    button.disabled = false;
    button.setAttribute('aria-disabled', mode === 'recovering' ? 'true' : 'false');
    button.setAttribute('aria-busy', mode === 'recovering' ? 'true' : 'false');
    button.setAttribute('aria-live', 'polite');
    button.setAttribute('aria-atomic', 'true');
    button.setAttribute('aria-label', label);

    const text = button.querySelector<HTMLElement>('span[data-i18n]');
    if (text) {
      text.setAttribute('data-i18n', labelKey);
      text.textContent = label;
    }
    button
      .querySelector('path')
      ?.setAttribute('d', mode === 'copy' ? INVITE_LINK_ICON_PATH : SIGNALING_RECOVERY_ICON_PATH);
  });
}

function closeSignalingRecoveryDialog(focusRecoveryButton = false): void {
  const overlay = getUiElement(SIGNALING_RECOVERY_OVERLAY_ID);
  if (overlay) {
    // A shown dialog plays its exit; nothing in it changes meanwhile.
    const exiting = startOverlayExit(overlay);
    overlay.setAttribute('aria-hidden', 'true');
    syncOverlayState();
    if (exiting) trackOverlayExit(overlay);
  }

  _signalingRecoveryDialogState = 'closed';
  _signalingRecoveryDialogBoundary = null;
  const previousFocus = _signalingRecoveryDialogPreviousFocus;
  _signalingRecoveryDialogPreviousFocus = null;
  const recoveryButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.btn-copy-invite-link'),
  );
  const recoveryButton =
    previousFocus instanceof HTMLButtonElement &&
    previousFocus.matches('.btn-copy-invite-link') &&
    previousFocus.isConnected
      ? previousFocus
      : recoveryButtons.find((button) => button.offsetParent !== null) ||
        recoveryButtons[0] ||
        null;
  const focusTarget = focusRecoveryButton ? recoveryButton : previousFocus;
  if (focusTarget instanceof HTMLElement && focusTarget.isConnected) {
    try {
      focusTarget.focus({ preventScroll: true });
    } catch {
      /* ignore stale focus targets */
    }
  }
}

/**
 * Only a Standard host's connection is what lets new people in. A guest or a
 * PRO member lost no more than this device's own way to the server, unless
 * maintenance keeps everybody of the PRO room out.
 */
function signalingExhaustedMessageKey():
  'connect.signaling_exhausted' | 'connect.signaling_exhausted_device' | 'pro.upload.maintenance' {
  if (isStandardRoomRole('host')) return 'connect.signaling_exhausted';
  return getState('network.proRoomMaintenance')
    ? 'pro.upload.maintenance'
    : 'connect.signaling_exhausted_device';
}

function syncSignalingRecoveryDialogCopy(): void {
  if (_signalingRecoveryDialogState === 'closed') return;
  const title = getUiElement('signaling-recovery-title');
  const message = getUiElement('signaling-recovery-message');
  const confirm = getUiElement('btn-signaling-recovery-confirm') as HTMLButtonElement | null;
  const retry = getUiElement('btn-signaling-recovery-retry') as HTMLButtonElement | null;
  if (!title || !message || !confirm || !retry) return;

  const expired = _signalingRecoveryDialogState === 'expired';
  const titleText = t(expired ? 'connect.signaling_expired' : 'connect.signaling_failed');
  const messageText = t(
    expired ? 'connect.signaling_expired_detail' : signalingExhaustedMessageKey(),
  );
  title.textContent = titleText;
  message.textContent = messageText;
  confirm.textContent = t('common.ok');
  retry.textContent = t(expired ? 'connect.signaling_rejoin' : 'connect.signaling_retry');
  applyUserTextFontFallback(title, titleText);
  applyUserTextFontFallback(message, messageText);
}

function setSignalingRecoveryDialogState(
  state: Exclude<SignalingRecoveryDialogState, 'closed'>,
  boundary = signalingRecoveryBoundary(),
): void {
  const overlay = getUiElement(SIGNALING_RECOVERY_OVERLAY_ID);
  const dialog = getUiElement('signaling-recovery-dialog');
  const title = getUiElement('signaling-recovery-title');
  const message = getUiElement('signaling-recovery-message');
  const actions = getUiElement('signaling-recovery-actions');
  const confirm = getUiElement('btn-signaling-recovery-confirm') as HTMLButtonElement | null;
  const retry = getUiElement('btn-signaling-recovery-retry') as HTMLButtonElement | null;

  if (!overlay || !dialog || !title || !message || !actions || !confirm || !retry) {
    const expired = state === 'expired';
    showDialog({
      title: t(expired ? 'connect.signaling_expired' : 'connect.signaling_failed'),
      message: t(expired ? 'connect.signaling_expired_detail' : signalingExhaustedMessageKey()),
      buttonText: t(expired ? 'connect.signaling_rejoin' : 'connect.signaling_retry'),
      secondaryText: t('common.ok'),
    })
      .then((result) => {
        if (result.action !== 'ok') return;
        if (signalingRecoveryBoundary() !== boundary) return;
        if (expired) {
          rejoinExpiredRoom();
          return;
        }
        beginManualSignalingRecovery().catch((error) => {
          log.warn('[Connect] Signaling recovery retry failed', error);
        });
      })
      .catch((error) => {
        log.warn('[Connect] Signaling recovery dialog failed', error);
      });
    return;
  }

  const wasOpen = overlay.classList.contains('show');
  if (!wasOpen) {
    // A close still playing its exit ends first; the entrance starts over.
    finishOverlayExit(overlay);
    _signalingRecoveryDialogPreviousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  _signalingRecoveryDialogState = state;
  _signalingRecoveryDialogBoundary = boundary;
  dialog.dataset.state = state;
  dialog.setAttribute('aria-busy', 'false');
  actions.hidden = false;
  syncSignalingRecoveryDialogCopy();

  overlay.classList.add('show');
  overlay.setAttribute('aria-hidden', 'false');
  if (!wasOpen) message.scrollTop = 0;
  syncOverlayState(SIGNALING_RECOVERY_OVERLAY_ID);

  try {
    confirm.focus({ preventScroll: true });
  } catch {
    /* ignore focus failures in detached test documents */
  }
}

function initSignalingRecoveryDialog(): void {
  const overlay = getUiElement(SIGNALING_RECOVERY_OVERLAY_ID);
  const dialog = getUiElement('signaling-recovery-dialog');
  const confirm = getUiElement('btn-signaling-recovery-confirm') as HTMLButtonElement | null;
  const retry = getUiElement('btn-signaling-recovery-retry') as HTMLButtonElement | null;
  if (!overlay || !dialog || !confirm || !retry || overlay.dataset.bound === 'true') return;
  overlay.dataset.bound = 'true';

  confirm.addEventListener('click', () => closeSignalingRecoveryDialog());
  // Back and Escape are the plain close button, without a retry.
  onWindowBack(overlay, () => {
    if (!overlay.classList.contains('show')) return false;
    closeSignalingRecoveryDialog();
    return true;
  });
  retry.addEventListener('click', () => {
    if (_signalingRecoveryDialogState === 'expired') {
      rejoinExpiredRoom();
      closeSignalingRecoveryDialog(true);
      return;
    }
    beginManualSignalingRecovery().catch((error) => {
      log.warn('[Connect] Manual signaling recovery failed', error);
    });
    closeSignalingRecoveryDialog(true);
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const message = getUiElement('signaling-recovery-message');
    // Its Tab stop has to be right before the list is read.
    if (message) syncScrollTabStop(message);
    wrapFocusWithin(event, getFocusableWithin(dialog), dialog);
  });
}

/** Fresh admission is explicit; merely viewing/dismissing expiry never stops playback. */
function rejoinExpiredRoom(): void {
  if (
    getRoomContext().kind !== 'standard' ||
    !getState('setup.sessionStarted') ||
    getState('network.signalingHealth').status !== 'expired'
  ) {
    return;
  }
  returnToRoomStart(getState('network.sessionCode'), {
    message: t('dialog.refreshing_session'),
    // Owner decision (2026-10-24): joining again after expiry is a reconnect,
    // like the HOST_DISCONNECTED reconnect and the service-worker update
    // return. Expiry means the host stayed away past its reclaim grace, so a
    // missing host must read error.host_left, not "check the code" for a code
    // the user never typed; activity stats count it as a continuing session.
    reconnect: true,
    fallback: () => navigateHome(t('dialog.leaving_session'), { history: 'replace' }),
  });
}

async function retrySignalingConnection(): Promise<boolean> {
  // Manual recovery begins on the next microtask. The former dynamic imports
  // supplied this boundary implicitly; keep it explicit so a stale inherited
  // `exhausted` render cannot be mistaken for the result of the new attempt.
  await Promise.resolve();
  if (getState('network.signalingHealth').status === 'expired') return false;
  if (getRoomContext().kind === 'pro') {
    return restartProRoomTransportRecovery();
  }
  return retryPeerSignalingConnection();
}

function finishManualSignalingRecovery(
  recovery: ManualSignalingRecovery,
  outcome: 'recovered' | 'failed',
): void {
  if (_manualSignalingRecovery !== recovery) return;
  _manualSignalingRecovery = null;
  syncSignalingInviteButtons();

  if (outcome === 'recovered') {
    return;
  }

  setSignalingRecoveryDialogState('failed', recovery.boundary);
}

async function beginManualSignalingRecovery(): Promise<void> {
  if (_manualSignalingRecovery || getState('network.signalingHealth').status !== 'exhausted') {
    return;
  }

  const recovery: ManualSignalingRecovery = {
    boundary: signalingRecoveryBoundary(),
    retryStarted: false,
  };
  _manualSignalingRecovery = recovery;
  syncSignalingInviteButtons();

  let started = false;
  try {
    started = await retrySignalingConnection();
  } catch (error) {
    log.warn('[Connect] Could not restart signaling recovery', error);
  }
  if (_manualSignalingRecovery !== recovery) return;

  recovery.retryStarted = started;
  const health = getState('network.signalingHealth');
  if (!started || health.status === 'exhausted') {
    finishManualSignalingRecovery(recovery, 'failed');
  } else if (health.status === 'healthy' || health.status === 'recovered') {
    finishManualSignalingRecovery(recovery, 'recovered');
  }
}

function renderSignalingRecoveryControls(): void {
  const health = getState('network.signalingHealth');
  const inviteScreen = !getState('setup.sessionStarted') && isStandardRoomOpenHere();
  const visible =
    inviteScreen ||
    (getState('setup.sessionStarted') && /^\d{6}$/.test(getState('network.sessionCode')));
  const newlyExhausted = health.status === 'exhausted' && !_signalingExhaustionSeen;
  _signalingExhaustionSeen = health.status === 'exhausted';
  const boundary = signalingRecoveryBoundary();
  const recovery = _manualSignalingRecovery;

  if (visible && health.status === 'expired') {
    _manualSignalingRecovery = null;
    if (
      _signalingRecoveryDialogState !== 'closed' &&
      _signalingRecoveryDialogBoundary !== boundary
    ) {
      closeSignalingRecoveryDialog();
    }
    if (
      _signalingRecoveryDialogState === 'failed' &&
      _signalingRecoveryDialogBoundary === boundary
    ) {
      setSignalingRecoveryDialogState('expired', boundary);
    }
  } else if (recovery && (!visible || recovery.boundary !== boundary)) {
    _manualSignalingRecovery = null;
    syncSignalingInviteButtons();
    if (_signalingRecoveryDialogState !== 'closed') closeSignalingRecoveryDialog();
  } else if (recovery && (health.status === 'healthy' || health.status === 'recovered')) {
    finishManualSignalingRecovery(recovery, 'recovered');
  } else if (recovery?.retryStarted && health.status === 'exhausted') {
    finishManualSignalingRecovery(recovery, 'failed');
  } else if (
    _signalingRecoveryDialogState !== 'closed' &&
    (!visible ||
      _signalingRecoveryDialogBoundary !== boundary ||
      (_signalingRecoveryDialogState === 'failed' && health.status !== 'exhausted') ||
      (_signalingRecoveryDialogState === 'expired' && health.status !== 'expired'))
  ) {
    closeSignalingRecoveryDialog();
  } else if (inviteScreen && newlyExhausted) {
    // The invite screen has no Connect tab, so the failure and its retry come
    // to the host once. The dialog closes itself when the connection returns.
    setSignalingRecoveryDialogState('failed', boundary);
  }

  syncSignalingInviteButtons();
  syncProReconnectNotice();
}

/** Why a pressed member or password control did nothing. */
function roomChangeFailureText(error: unknown): string {
  return t(isServiceMaintenance(error) ? 'error.service_maintenance' : 'error.network_generic');
}

/**
 * A PRO room goes on playing on a device that lost its connection, so nothing
 * on the main screen says why that device no longer follows the room. The
 * header loader says it while the runtime reconnects (RO-29). It waits a few
 * seconds, so a short gap shows nothing. While the room refuses requests for
 * maintenance it says that instead, also when the connection still stands: the
 * next track does not start either.
 */
const PRO_RECONNECT_NOTICE_DELAY_MS = 3_000;
const PRO_RECONNECT_NOTICE_ID = 'pro-room-reconnecting';
let _proReconnectNoticeShown = false;

function showProReconnectNotice(): void {
  _proReconnectNoticeShown = true;
  showLoader(
    true,
    () => t(getState('network.proRoomMaintenance') ? 'pro.maintenance_notice' : 'pro.reconnecting'),
    PRO_RECONNECT_NOTICE_ID,
  );
}

function syncProReconnectNotice(): void {
  const { status } = getState('network.signalingHealth');
  const lost =
    getState('setup.sessionStarted') &&
    _isProRoom() &&
    (status === 'reconnecting' || status === 'exhausted' || getState('network.proRoomMaintenance'));
  if (!lost) {
    clearManagedTimer(PRO_RECONNECT_NOTICE_ID);
    if (!_proReconnectNoticeShown) return;
    _proReconnectNoticeShown = false;
    showLoader(false, undefined, PRO_RECONNECT_NOTICE_ID);
    return;
  }
  if (_proReconnectNoticeShown) {
    showProReconnectNotice();
    return;
  }
  // A phone that was locked reconnects right after its return: the wait counts
  // only the time the person looks at the page.
  if (document.hidden) {
    clearManagedTimer(PRO_RECONNECT_NOTICE_ID);
    return;
  }
  if (getManagedTimer(PRO_RECONNECT_NOTICE_ID) !== null) return;
  setManagedTimer(PRO_RECONNECT_NOTICE_ID, showProReconnectNotice, PRO_RECONNECT_NOTICE_DELAY_MS);
}

// ─── Room Password ───────────────────────────────────────────────

const ROOM_PASSWORD_TOGGLE_IDS = ['room-password-toggle', 'desktop-room-password-toggle'];
const ROOM_PASSWORD_CODE_ROW_IDS = ['room-password-code-row', 'desktop-room-password-code-row'];
const ROOM_PASSWORD_CODE_IDS = ['room-password-code', 'desktop-room-password-code'];
const ROOM_PASSWORD_STATUS_IDS = ['room-password-status', 'desktop-room-password-status'];
const ROOM_PASSWORD_EDIT_IDS = ['room-password-refresh', 'desktop-room-password-refresh'];
const ROOM_PASSWORD_OFF_TEXT = '- - - - - - - -';
// A PRO PIN is never shown again once set: the owner re-enters it through the
// pencil. A Standard-room host may reveal the PIN this tab set with the eye;
// it stays masked until asked.
const ROOM_PASSWORD_MASKED_TEXT = '••••-••••';
const ROOM_PASSWORD_EDIT_PATH =
  'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.04a.996.996 0 0 0 0-1.41l-2.51-2.51a.996.996 0 0 0-1.41 0l-1.96 1.96 3.75 3.75 2.13-1.79z';
const ROOM_PASSWORD_SHOW_PATH =
  'M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z';
const ROOM_PASSWORD_HIDE_PATH =
  'M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z';
/** The Standard-room PIN this host tab set, bound to the room it was set in. */
let _standardRoomPin: {
  readonly roomId: string | null;
  readonly sessionCode: string | null;
  readonly pin: string;
} | null = null;
let _standardRoomPinShown = false;
/** Locks the toggle and pencil while a PIN dialog or its commit is open. */
let _roomPinChangeInFlight = false;

function _isProRoom(): boolean {
  return getRoomContext().kind === 'pro';
}

function _knownStandardRoomPin(): string | null {
  const known = _standardRoomPin;
  if (!known || _isProRoom() || !getState('network.roomPasswordRequired')) return null;
  if (getRoomContext().roomId !== known.roomId) return null;
  return getState('network.sessionCode') === known.sessionCode ? known.pin : null;
}

function _canEditRoomPassword(): boolean {
  if (_isProRoom()) return hasRoomCapability('room.configure');
  return _canEditHostOwnedSetting();
}

/**
 * Whether a PRO room is still confirming the owner's right of this device, as
 * during an in-room re-entry. Open settings windows wait through it with what
 * was typed, and save nothing.
 */
function _isProOwnerRightPending(): boolean {
  return _isProRoom() && roomCapabilityStatus('room.configure') === 'pending';
}

function _guardRoomPasswordCtrl(): boolean {
  if (_isProRoom()) {
    if (hasRoomCapability('room.configure')) return false;
    showToast(t('pro.owner_only'));
    return true;
  }
  return _guardHostSettingCtrl();
}

function syncRoomPasswordControls(): void {
  const active = getState('network.roomPasswordRequired');
  const canEdit = _canEditRoomPassword();
  const locked = _roomPinChangeInFlight;

  document
    .querySelectorAll<HTMLElement>('.room-password-section .section-title')
    .forEach((title) => {
      const key = 'connect.room_password_title';
      title.setAttribute('data-i18n', key);
      title.textContent = t(key);
    });

  ROOM_PASSWORD_TOGGLE_IDS.forEach((id) => {
    const toggle = getUiElement(id) as HTMLButtonElement | null;
    if (!toggle) return;
    toggle.hidden = false;
    toggle.classList.toggle('active', active);
    // A switch named by the visible section title (aria-labelledby).
    toggle.setAttribute('aria-checked', active ? 'true' : 'false');
    toggle.disabled = locked;
    toggle.setAttribute('aria-disabled', canEdit && !toggle.disabled ? 'false' : 'true');
  });

  ROOM_PASSWORD_CODE_ROW_IDS.forEach((id) => {
    const row = getUiElement(id) as HTMLElement | null;
    if (row) row.hidden = false;
  });

  const isPro = _isProRoom();
  const knownPin = isPro ? null : _knownStandardRoomPin();
  const shownPin = _standardRoomPinShown ? knownPin : null;
  ROOM_PASSWORD_CODE_IDS.forEach((id) => {
    const code = getUiElement(id);
    if (!code) return;
    code.textContent = !active
      ? ROOM_PASSWORD_OFF_TEXT
      : shownPin
        ? `${shownPin.slice(0, 4)}-${shownPin.slice(4)}`
        : ROOM_PASSWORD_MASKED_TEXT;
    code.classList.toggle('is-placeholder', !active);
    // Bullets and dashes are decoration; the status text beside them is what
    // a screen reader announces. A revealed PIN is read out itself.
    code.setAttribute('aria-hidden', shownPin ? 'false' : 'true');
    if (code instanceof HTMLButtonElement) code.disabled = !shownPin;
  });

  ROOM_PASSWORD_STATUS_IDS.forEach((id) => {
    const status = getUiElement(id);
    if (status) status.textContent = active ? t('connect.room_password_on') : '';
  });

  ROOM_PASSWORD_EDIT_IDS.forEach((id) => {
    const button = getUiElement(id) as HTMLButtonElement | null;
    if (!button) return;
    // PRO: the pencil changes the PIN. Standard: the eye shows or hides it,
    // and like its icon, its name says what a press does now (no aria-pressed).
    const ariaKey = isPro
      ? 'pro.pin_change_title'
      : shownPin
        ? 'connect.room_password_hide'
        : 'connect.room_password_show';
    button.setAttribute('data-i18n-aria-label', ariaKey);
    button.setAttribute('aria-label', t(ariaKey));
    button
      .querySelector('path')
      ?.setAttribute(
        'd',
        isPro
          ? ROOM_PASSWORD_EDIT_PATH
          : shownPin
            ? ROOM_PASSWORD_HIDE_PATH
            : ROOM_PASSWORD_SHOW_PATH,
      );
    const unavailable = !active || !canEdit || (!isPro && !knownPin);
    button.hidden = unavailable;
    button.disabled = unavailable || locked;
    button.setAttribute('aria-disabled', unavailable || locked ? 'true' : 'false');
  });
}

/**
 * Locks the toggle and pencil for one PIN change and returns the unlock.
 * Disabling the pressed control drops keyboard focus, so the dialog opened next
 * has nowhere to return it. The unlock does, unless it has moved on.
 */
function lockRoomPasswordControls(): () => void {
  const pressed = document.activeElement;
  _roomPinChangeInFlight = true;
  syncRoomPasswordControls();
  return () => {
    _roomPinChangeInFlight = false;
    syncRoomPasswordControls();
    if (
      pressed instanceof HTMLElement &&
      [...ROOM_PASSWORD_TOGGLE_IDS, ...ROOM_PASSWORD_EDIT_IDS].includes(pressed.id) &&
      isFocusLost() &&
      isAvailableFocusTarget(pressed)
    ) {
      pressed.focus({ preventScroll: true });
    }
  };
}

function syncHostOwnedConnectSections(): void {
  const isProRoom = _isProRoom();
  const passwordVisible = isProRoom
    ? hasRoomCapability('room.configure')
    : _canEditHostOwnedSetting();
  document.querySelectorAll<HTMLElement>('.room-password-section').forEach((section) => {
    section.hidden = !passwordVisible;
    section.setAttribute('aria-hidden', passwordVisible ? 'false' : 'true');
  });
}

/**
 * Whether anyone besides this device is in the room. With nobody else there,
 * the PIN dialog skips "What should happen to current participants?".
 */
function _hasOtherConnectedDevices(): boolean {
  if (_isProRoom()) {
    const myId = getState('network.myId');
    return _lastDeviceList.some((device) => device.id !== myId && device.status === 'connected');
  }
  return getState('network.connectedPeers').some((peer) => peer.status === 'connected');
}

type RoomPinMembershipChoice = 'keep_present' | 'revoke_all';

interface RoomPinChoice {
  readonly pin: string;
  readonly membership: RoomPinMembershipChoice;
}

/**
 * The shared two-step PIN dialog for both room types: an 8-digit PIN, then,
 * only when someone else is in the room, who stays ("Keep everyone" by
 * default). Resolves null when the owner cancels; nothing is sent before OK.
 * `draft` opens it again with an answer that could not be sent yet.
 */
async function _askRoomPin(
  enabling: boolean,
  withChoice: boolean,
  signal: AbortSignal,
  draft: RoomPinChoice | null = null,
): Promise<RoomPinChoice | null> {
  const result = await showDialog({
    title: () => t(enabling ? 'pro.pin_enable_title' : 'pro.pin_change_title'),
    message: () => t('pro.pin_change_message'),
    inputField: {
      placeholder: t('dialog.room_password_placeholder'),
      ...(draft ? { defaultValue: draft.pin } : {}),
      maxLength: 8,
      inputMode: 'numeric',
      pattern: '[0-9]*',
      autocomplete: 'new-password',
      splitEvery: 4,
      separator: '-',
      validator: (value) =>
        normalizeProRoomPin(value) ? null : t('connect.room_password_invalid'),
    },
    secondaryText: () => t('common.cancel'),
    ...(withChoice
      ? {
          // "Next" leads to who stays when the PIN takes effect. Keeping them
          // is the default; making everyone rejoin is the remedy for strangers.
          buttonText: () => t('dialog.step_next'),
          choiceStep: {
            title: () => t('pro.pin_members_title'),
            name: 'room-pin-existing-participants',
            defaultValue: draft?.membership ?? 'keep_present',
            options: [
              {
                value: 'keep_present',
                label: () => t('pro.pin_members_keep'),
                detail: () => t('pro.pin_members_keep_detail'),
              },
              {
                value: 'revoke_all',
                label: () => t('pro.pin_members_reenter'),
                detail: () => t('pro.pin_members_reenter_detail'),
              },
            ],
            buttonText: () => t('common.ok'),
            // Named exit exception (owner decision 2026-10-28, survey F13):
            // page 2's left action is Back, not Close or Cancel. It applies
            // nothing and returns to page 1 with the PIN kept, where Cancel
            // on the left leaves; history Back and Escape step back the same
            // way. It stays so the owner can still fix the PIN from page 2.
            backText: () => t('dialog.step_back'),
          },
        }
      : { buttonText: () => t('common.ok') }),
    defaultFocus: 'primary',
    signal,
  });
  const pin = result.action === 'ok' ? normalizeProRoomPin(result.inputValue) : null;
  if (!pin) return null;
  // Only an explicit "Everyone rejoins" removes present people. The choice is
  // fixed when the dialog opens, so a device arriving meanwhile is kept.
  return {
    pin,
    membership: withChoice && result.choiceValue === 'revoke_all' ? 'revoke_all' : 'keep_present',
  };
}

async function changeProRoomPin(disable = false): Promise<void> {
  if (_roomPinChangeInFlight || _guardRoomPasswordCtrl()) return;
  // Captured before the dialog: a public room gains a PIN, a protected one changes it.
  const enabling = !disable && !getState('network.roomPasswordRequired');
  const initialRoom = getRoomContext();
  const initialDeviceId = getState('network.myId');
  const abort = new AbortController();
  // Still this owner's device in this room, or about to be again: an in-room
  // re-entry takes the right and the device id away only until it is through.
  const isBack = () => !_isProOwnerRightPending() && getState('network.myId') === initialDeviceId;
  const sayNotSaved = () => {
    const room = getRoomContext();
    if (room.kind === 'pro' && room.roomId === initialRoom.roomId) {
      showToast(t('connect.change_not_saved'));
    }
  };
  const isCurrent = () => {
    const room = getRoomContext();
    const deviceId = getState('network.myId');
    return (
      !abort.signal.aborted &&
      room.kind === 'pro' &&
      room.roomId === initialRoom.roomId &&
      (deviceId === initialDeviceId || !deviceId) &&
      roomCapabilityStatus('room.configure') !== 'denied'
    );
  };
  let sent = false;
  // A re-entry after the request went out leaves its outcome unknown.
  let outcomeUnknown = false;
  const invalidate = () => {
    if (!isCurrent()) abort.abort();
    else if (sent && _isProOwnerRightPending()) outcomeUnknown = true;
  };
  const offRoom = bus.on('state:room.context', invalidate);
  const offDevice = bus.on('state:network.myId', invalidate);
  const unlockControls = lockRoomPasswordControls();
  try {
    let choice: RoomPinChoice | null = null;
    if (!disable) {
      const withChoice = _hasOtherConnectedDevices();
      for (;;) {
        choice = await _askRoomPin(enabling, withChoice, abort.signal, choice);
        if (!choice) {
          // The window closed by itself, not by Cancel.
          if (abort.signal.aborted) sayNotSaved();
          return;
        }
        if (!isCurrent()) {
          sayNotSaved();
          return;
        }
        if (isBack()) break;
        // Nothing can be saved yet: say so and keep what was typed.
        showToast(t('toast.room_owner_checking'));
      }
    }
    if (!isCurrent()) return;
    // Lazy-load the PRO runtime without pulling it into the standard-room graph.
    const { changeActiveProRoomPin } = await import('../pro-room/runtime.ts');
    if (!isCurrent()) return;
    const pin = choice?.pin ?? null;
    sent = true;
    // Only keeping people sends the choice; "Everyone rejoins" sends none.
    if (choice?.membership === 'keep_present') {
      await changeActiveProRoomPin(pin, abort.signal, 'keep_present');
    } else {
      await changeActiveProRoomPin(pin, abort.signal);
    }
    if (outcomeUnknown && isCurrent()) {
      showToast(t('error.network_generic'));
    } else if (isCurrent()) {
      showToast(
        t(
          disable
            ? 'connect.room_password_disabled'
            : enabling
              ? 'pro.pin_enabled'
              : 'pro.pin_changed',
        ),
      );
    }
  } catch (error) {
    if (!isCurrent()) return;
    log.warn('[Connect] PRO room password change failed', error);
    showToast(roomChangeFailureText(error));
  } finally {
    offRoom();
    offDevice();
    unlockControls();
  }
}

/**
 * Standard rooms: the host types the PIN in the same two-step dialog as PRO.
 * The PIN stays only in this tab's memory (the transport replays it); the eye
 * shows it on request. Turning protection off stays immediate, with no dialog.
 */
async function changeStandardRoomPinFromConnect(disable = false): Promise<void> {
  if (_roomPinChangeInFlight || _guardRoomPasswordCtrl()) return;
  if (disable) {
    _standardRoomPin = null;
    _standardRoomPinShown = false;
    setState('network.roomPasswordRequired', false);
    // Also disarms the removal of an older, still-pending "Everyone rejoins".
    changeStandardRoomPin(null, { enabling: false }).catch((error: unknown) => {
      log.warn('[Connect] Standard room password removal failed', error);
    });
    showToast(t('connect.room_password_disabled'));
    return;
  }

  const enabling = !getState('network.roomPasswordRequired');
  const initialRoom = getRoomContext();
  const initialDeviceId = getState('network.myId');
  const initialSessionCode = getState('network.sessionCode');
  const abort = new AbortController();
  const isCurrent = () => {
    const room = getRoomContext();
    return (
      !abort.signal.aborted &&
      room.kind !== 'pro' &&
      room.roomId === initialRoom.roomId &&
      getState('network.myId') === initialDeviceId &&
      getState('network.sessionCode') === initialSessionCode &&
      _canEditHostOwnedSetting()
    );
  };
  const invalidate = () => {
    if (!isCurrent()) abort.abort();
  };
  const offAuthority = subscribeRoomAuthorityLifecycle(invalidate);
  const offDevice = bus.on('state:network.myId', invalidate);
  const unlockControls = lockRoomPasswordControls();
  try {
    const choice = await _askRoomPin(enabling, _hasOtherConnectedDevices(), abort.signal);
    if (!choice || !isCurrent()) return;
    const wasRequired = getState('network.roomPasswordRequired');
    setState('network.roomPasswordRequired', true);
    const outcome = await changeStandardRoomPin(choice.pin, {
      membership: choice.membership,
      enabling,
    });
    if (!isCurrent()) return;
    if (outcome !== 'unsupported') {
      _standardRoomPin = {
        roomId: initialRoom.roomId,
        sessionCode: initialSessionCode,
        pin: choice.pin,
      };
      _standardRoomPinShown = false;
    }
    if (outcome === 'applied') {
      showToast(t(enabling ? 'pro.pin_enabled' : 'pro.pin_changed'));
    } else if (outcome === 'pending') {
      showToast(t('connect.room_password_apply_pending'));
    } else {
      setState('network.roomPasswordRequired', wasRequired);
      showToast(t('error.network_generic'));
    }
  } catch (error) {
    if (!isCurrent()) return;
    log.warn('[Connect] Standard room password change failed', error);
    showToast(t('error.network_generic'));
  } finally {
    offAuthority();
    offDevice();
    unlockControls();
  }
}

function changeRoomPinFromConnect(disable: boolean): void {
  const change = _isProRoom() ? changeProRoomPin : changeStandardRoomPinFromConnect;
  change(disable).catch((error: unknown) => {
    log.warn('[Connect] Room password change failed', error);
    showToast(t('error.network_generic'));
  });
}

/** Copies only the PIN the eye shows, as the eight digits a participant types. */
async function copyShownRoomPin(): Promise<void> {
  const pin = _standardRoomPinShown ? _knownStandardRoomPin() : null;
  if (!pin) return;
  const ok = await copyTextToClipboard(pin);
  showToast(ok ? t('connect.room_password_copied') : t('toast.copy_failed'));
}

function initRoomPasswordControls(): void {
  ROOM_PASSWORD_TOGGLE_IDS.forEach((id) => {
    getUiElement(id)?.addEventListener('click', () => {
      changeRoomPinFromConnect(getState('network.roomPasswordRequired'));
    });
  });

  ROOM_PASSWORD_EDIT_IDS.forEach((id) => {
    getUiElement(id)?.addEventListener('click', () => {
      if (_isProRoom()) {
        changeRoomPinFromConnect(false);
        return;
      }
      _standardRoomPinShown = !_standardRoomPinShown;
      syncRoomPasswordControls();
    });
  });

  ROOM_PASSWORD_CODE_IDS.forEach((id) => {
    getUiElement(id)?.addEventListener('click', () => {
      copyShownRoomPin().catch((error) => {
        log.warn('[Connect] Room password copy failed', error);
        showToast(t('toast.copy_failed'));
      });
    });
  });

  syncRoomPasswordControls();
}

// ─── Device List Rendering ──────────────────────────────────────

let _lastDeviceCount = 0;

const ADMIN_PERMISSION_KEYS = [
  'media.add',
  'playback.control',
  'members.kick',
  'chat.notice',
] as const satisfies readonly ProRoomPermission[];
const FULL_ADMIN_PERMISSIONS: Readonly<ProRoomPermissionSet> = Object.freeze({
  'media.add': true,
  'playback.control': true,
  'members.kick': true,
  'chat.notice': true,
});
const CROWN_PATH = 'M5 16 3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm1 2h12v2H6z';
const CROWN_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${CROWN_PATH}"/></svg>`;
const SETTINGS_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.1 7.1 0 0 0-1.62-.94L14.38 2.8A.49.49 0 0 0 13.89 2h-3.84a.49.49 0 0 0-.49.41l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.49.49 0 0 0-.61.22L2.66 8.47a.5.5 0 0 0 .12.64l2.03 1.58c-.05.31-.09.65-.09.98s.03.66.08.97l-2.02 1.58a.49.49 0 0 0-.12.64l1.92 3.32c.13.23.4.31.63.22l2.37-.96c.49.38 1.03.7 1.62.94l.36 2.54c.04.24.24.41.49.41h3.84c.25 0 .46-.17.49-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.37.96c.23.09.5.01.63-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.02-1.58zM12 15.5A3.5 3.5 0 1 1 12 8a3.5 3.5 0 0 1 0 7.5z"/></svg>';
const REMOVE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';

interface AdministratorView {
  memberId: string;
  memberDisplayNumber: number;
  displayName: string;
  isOwner: boolean;
  permissions: ProRoomPermissionSet;
  inheritedPermissions: ProRoomPermission[];
  onlineDeviceCount: number;
}

let _permissionDialogTarget: AdministratorView | null = null;
let _permissionDialogGeneration = 0;
let _permissionDialogPreviousFocus: HTMLElement | null = null;
let _permissionDialogPreviousContainerId: string | null = null;
let _permissionDialogBusy = false;
let _finishPermissionDialogClose: (() => void) | null = null;
let _permissionDialogInitializedFor: HTMLElement | null = null;
let _permissionDialogRoomBoundary: {
  kind: string;
  roomId: string | null;
  epoch: number;
  /** The room is confirming this device again, which may advance the epoch. */
  confirming: boolean;
} | null = null;

/**
 * A new administrator adds a row above the device list, which moves another
 * person's crown under the finger that just pressed one. Crowns ignore presses
 * for this long after such a move, so a double press makes one administrator.
 */
const GRANT_MOVE_GUARD_MS = 500;
/** Members whose crown was pressed here and who have no administrator row yet. */
const _grantedMemberKeys = new Set<string>();
let _grantGuardUntilMs = 0;

function guardCrownsAfterGrant(administratorIds: ReadonlySet<string>): void {
  for (const key of _grantedMemberKeys) {
    if (!administratorIds.has(key)) continue;
    _grantedMemberKeys.delete(key);
    _grantGuardUntilMs = Date.now() + GRANT_MOVE_GUARD_MS;
  }
}

function memberAuthorityKey(member: ConnectedRoomMember): string {
  return member.memberId || `peer:${member.deviceIds[0] || member.key}`;
}

function canKickRoomMember(
  member: ConnectedRoomMember,
  isRoomOwner: boolean,
  isAdministrator: boolean,
): boolean {
  return (
    hasRoomCapability('members.manage') &&
    !member.isCurrent &&
    !member.isHost &&
    !isRoomOwner &&
    (!isAdministrator || _canManageAdministrators()) &&
    member.status === 'connected'
  );
}

function clonePermissions(
  permissions: Readonly<StandardRoomPermissionSet | ProRoomPermissionSet>,
): ProRoomPermissionSet {
  return {
    'media.add': permissions['media.add'] === true,
    'playback.control': permissions['playback.control'] === true,
    'members.kick': permissions['members.kick'] === true,
    'chat.notice': permissions['chat.notice'] === true,
  };
}

function compareStandardAdministratorText(left: string, right: string): number {
  // Ordinary rooms have a host-owned directory rather than the PRO server
  // projection. Keep this independent sort deterministic across UI locales.
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function _canManageAdministrators(): boolean {
  if (_isProRoom()) return hasRoomCapability('room.configure');
  return _canEditHostOwnedSetting();
}

function _administratorsForMembers(members: readonly ConnectedRoomMember[]): AdministratorView[] {
  if (_isProRoom()) {
    return _lastProAdministrators.map((administrator) => ({
      memberId: administrator.memberId,
      memberDisplayNumber: administrator.memberDisplayNumber,
      displayName: administrator.displayName,
      isOwner: administrator.role === 'owner',
      permissions: clonePermissions(administrator.permissions),
      inheritedPermissions: [...administrator.inheritedPermissions],
      onlineDeviceCount: administrator.onlineDeviceCount,
    }));
  }

  const views: AdministratorView[] = [];
  const host = members.find((member) => member.isHost);
  if (host) {
    views.push({
      // The room-owner row follows the verified person-level identity so all
      // of that owner's devices remain one row. Transport coordination and
      // PIN/administrator editing are still anchored to hostDeviceId and the
      // physical-host gates above; this grouping grants no transport role.
      memberId: memberAuthorityKey(host),
      memberDisplayNumber: host.memberDisplayNumber,
      displayName: host.label || t('common.peer'),
      isOwner: true,
      permissions: clonePermissions(FULL_ADMIN_PERMISSIONS),
      inheritedPermissions: [...ADMIN_PERMISSION_KEYS],
      onlineDeviceCount: host.deviceCount,
    });
  }

  if (_canEditHostOwnedSetting()) {
    for (const administrator of getState('network.standardRoomAdministrators').values()) {
      const connected = members.find(
        (member) => memberAuthorityKey(member) === administrator.memberId,
      );
      views.push({
        memberId: administrator.memberId,
        memberDisplayNumber: administrator.memberDisplayNumber,
        displayName: administrator.displayName,
        isOwner: false,
        permissions: clonePermissions(administrator.permissions),
        inheritedPermissions: [],
        onlineDeviceCount: connected?.deviceCount ?? 0,
      });
    }
  }

  // The persistent administrator directory is host-owned. Other participants
  // still receive a sanitized live projection in DEVICE_LIST_UPDATE, so merge
  // those connected administrators for an accurate read-only list without
  // exposing offline grants or creating a second authority source.
  const knownAdministratorIds = new Set(views.map((view) => view.memberId));
  for (const member of members) {
    if (member.isHost || !member.isAdministrator) continue;
    const memberId = memberAuthorityKey(member);
    if (knownAdministratorIds.has(memberId)) continue;
    // Every current host projects each administrator row with at least
    // effects.control, so an empty set is not a real administrator state.
    const capabilities = new Set(member.capabilities);
    views.push({
      memberId,
      memberDisplayNumber: member.memberDisplayNumber,
      displayName: member.label || t('common.peer'),
      isOwner: false,
      permissions: {
        'media.add': capabilities.has('media.add') || capabilities.has('asset.upload'),
        'playback.control': capabilities.has('playback.control'),
        'members.kick': capabilities.has('members.manage'),
        'chat.notice': capabilities.has('chat.notice'),
      },
      inheritedPermissions: [],
      onlineDeviceCount: member.deviceCount,
    });
    knownAdministratorIds.add(memberId);
  }

  return views.sort((left, right) => {
    const ownerOrder = Number(right.isOwner) - Number(left.isOwner);
    if (ownerOrder !== 0) return ownerOrder;

    const leftOnline = left.onlineDeviceCount > 0;
    const rightOnline = right.onlineDeviceCount > 0;
    const onlineOrder = Number(rightOnline) - Number(leftOnline);
    if (onlineOrder !== 0) return onlineOrder;

    if (leftOnline) {
      const displayNumberOrder = left.memberDisplayNumber - right.memberDisplayNumber;
      if (displayNumberOrder !== 0) return displayNumberOrder;
    } else {
      const displayNameOrder = compareStandardAdministratorText(
        left.displayName,
        right.displayName,
      );
      if (displayNameOrder !== 0) return displayNameOrder;
    }

    return compareStandardAdministratorText(left.memberId, right.memberId);
  });
}

function _administratorListTitle(count: number): string {
  return t('connect.administrator_list', { count });
}

function _updateDeviceTitles(): void {
  const titleText = _deviceListTitle(_lastDeviceCount);
  ['connect-device-title', 'desktop-device-title'].forEach((id) => {
    const el = getUiElement(id);
    if (el) el.textContent = titleText;
  });
}

function _deviceListTitle(count: number): string {
  return t('connect.device_list', { count });
}

/**
 * A member change waits for a PRO room's answer. Its button stays locked until
 * then, by member, because every presence update builds the lists again.
 */
const _pendingMemberActions = new Set<string>();

function bindMemberAction(button: HTMLButtonElement, action: string): void {
  button.dataset.memberAction = action;
  button.disabled = _pendingMemberActions.has(action);
}

function syncMemberActionButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('button[data-member-action]').forEach((button) => {
    button.disabled = _pendingMemberActions.has(button.dataset.memberAction || '');
  });
}

async function runMemberAction(action: string, run: () => Promise<void>): Promise<void> {
  if (_pendingMemberActions.has(action)) return;
  // Locking the pressed button takes keyboard focus off it.
  const pressedPlace = captureMemberListFocus();
  _pendingMemberActions.add(action);
  syncMemberActionButtons();
  try {
    await run();
  } finally {
    _pendingMemberActions.delete(action);
    syncMemberActionButtons();
    restoreMemberListFocus(pressedPlace);
  }
}

/**
 * A confirmation can outlive the reason for it. These say why nothing was done
 * then: the server's "already gone" answers are not a network problem.
 */
const SETTLED_MEMBER_ACTION_TOAST: Readonly<Record<string, I18nKey>> = {
  MEMBER_NOT_FOUND: 'toast.already_left_room',
  PARTICIPANT_NOT_FOUND: 'toast.already_left_room',
  ADMINISTRATOR_NOT_FOUND: 'toast.administrator_already_revoked',
};

/** `name` is the person the action was for, as the row or the dialog named them. */
function showMemberActionError(error: unknown, name: string): void {
  const settled =
    error instanceof ProRoomApiError ? SETTLED_MEMBER_ACTION_TOAST[error.code] : undefined;
  showToast(settled ? t(settled, { name }) : roomChangeFailureText(error));
}

/** One device is gone, which does not mean that its person has left the room. */
function showDeviceAlreadyGone(name: string): void {
  showToast(t('toast.device_disconnected', { name }));
}

/** The person became an administrator, or this device lost a right, while the dialog was open. */
function showMemberActionRefused(): void {
  if (!hasRoomCapability('members.manage')) showRoomCapabilityRequired('members.manage');
  else if (_isProRoom()) showRoomCapabilityRequired('room.configure');
  else showToast(t('toast.host_setting_required'));
}

// ─── Member lists: redraws and keyboard place ────────────────────
// Every device-list message asks for a redraw, and most carry nothing new. A
// list that already shows the same content stays as it is, so a press or a
// keyboard place on it survives. A list that does change gives focus back.

/** What each list on the page was last drawn from. */
let _drawnMemberLists = new WeakMap<HTMLElement, string>();

const MEMBER_LIST_SELECTOR =
  '#connect-administrator-list, #desktop-administrator-list, #connect-device-list, #desktop-device-list';
const MEMBER_LIST_ROW_SELECTOR = '.administrator-row, .device-entry, .device-subrow';
const MEMBER_LIST_BUTTON_CLASSES = [
  'settings',
  'revoke',
  'administrator-state-button',
  'device-expand-toggle',
  'btn-kick-device',
  'btn-kick-physical-device',
];

interface MemberListFocus {
  readonly listId: string;
  readonly rowKey: string;
  readonly rowIndex: number;
  readonly buttonClass: string | undefined;
  /** The person of the row, as the administrator list names them. */
  readonly authorityKey: string | undefined;
}

function memberListRowKey(row: HTMLElement): string {
  return row.dataset.deviceId ?? row.dataset.memberKey ?? row.dataset.memberId ?? '';
}

function memberListRows(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>(MEMBER_LIST_ROW_SELECTOR));
}

function captureMemberListFocus(): MemberListFocus | null {
  const active = document.activeElement;
  const list = active?.closest<HTMLElement>(MEMBER_LIST_SELECTOR);
  const row = active?.closest<HTMLElement>(MEMBER_LIST_ROW_SELECTOR);
  if (!active || !list || !row) return null;
  return {
    listId: list.id,
    rowKey: memberListRowKey(row),
    rowIndex: memberListRows(list).indexOf(row),
    buttonClass: MEMBER_LIST_BUTTON_CLASSES.find((name) => active.classList.contains(name)),
    authorityKey: row.dataset.authorityKey,
  };
}

function focusMemberListTitle(listId: string): void {
  const title = getUiElement(listId.replace(/-list$/, '-title'));
  if (!isAvailableFocusTarget(title)) return;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

/**
 * The crown that made someone an administrator, and the button that took it
 * back, leave with their press. The buttons that take their place remove
 * people, so a second Enter must not land there: focus goes to the new
 * administrator's settings, or to the list's title. True when the press was
 * one of the two and its button is gone or waits for an answer.
 */
function restoreRoleChangeFocus(place: MemberListFocus, list: HTMLElement): boolean {
  const grants = place.buttonClass === 'administrator-state-button';
  if (!grants && place.buttonClass !== 'revoke') return false;
  const row = memberListRows(list).find((item) => memberListRowKey(item) === place.rowKey);
  const button = row?.querySelector<HTMLButtonElement>(`.${place.buttonClass}`);
  if (button) return button.disabled;
  const administrators = grants
    ? getUiElement(place.listId.replace('-device-', '-administrator-'))
    : null;
  const settings = Array.from(
    administrators?.querySelectorAll<HTMLElement>('.administrator-row') ?? [],
  )
    .find((item) => item.dataset.memberId === place.authorityKey)
    ?.querySelector<HTMLElement>('.settings');
  if (settings && isAvailableFocusTarget(settings)) settings.focus({ preventScroll: true });
  else focusMemberListTitle(place.listId);
  return true;
}

/**
 * Focus the button a redraw or a closed dialog took focus from: the same one,
 * another on its row, or one on the nearest row; with no button left, the
 * list's title. Focus that is anywhere on the page stays there.
 */
function restoreMemberListFocus(place: MemberListFocus | null): void {
  if (!place || !isFocusLost()) return;
  const list = getUiElement(place.listId);
  if (!list || restoreRoleChangeFocus(place, list)) return;
  const rows = memberListRows(list);
  const sameRow = rows.findIndex((row) => memberListRowKey(row) === place.rowKey);
  const from = sameRow < 0 ? place.rowIndex : sameRow;
  const nearestFirst = rows
    .map((row, index) => ({ row, distance: Math.abs(index - from) }))
    .sort((left, right) => left.distance - right.distance);
  for (const { row } of nearestFirst) {
    // A person's row also holds the rows of that person's devices.
    const buttons = Array.from(row.querySelectorAll<HTMLElement>('button')).filter(
      (button) =>
        button.closest(MEMBER_LIST_ROW_SELECTOR) === row && isAvailableFocusTarget(button),
    );
    const target =
      buttons.find((button) => place.buttonClass && button.classList.contains(place.buttonClass)) ??
      buttons[0];
    if (target) {
      target.focus({ preventScroll: true });
      return;
    }
  }
  focusMemberListTitle(place.listId);
}

/**
 * A button clicks again on every repeat of a held Enter. Focus can move to
 * another button while the key is down, so the repeats could remove someone.
 */
function ignoreHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
}

/** Everything the rows of both lists are drawn from, except the language. */
function memberListContent(
  devices: readonly DeviceInfo[],
  administrators: readonly AdministratorView[],
): string {
  return JSON.stringify([
    devices,
    administrators,
    getState('network.myId') || '',
    deviceExpansionRoomBoundary(),
    _canManageAdministrators(),
    hasRoomCapability('members.manage'),
  ]);
}

/** Whether `list` has to be drawn again for `content`; it counts as drawn from here. */
function claimMemberListRedraw(list: HTMLElement, content: string): boolean {
  if (_drawnMemberLists.get(list) === content) return false;
  _drawnMemberLists.set(list, content);
  return true;
}

/** Both member lists take the column of the longest number, so all names start together. */
function markOrderDigits(list: HTMLElement, digits: number): void {
  if (digits > 1) list.dataset.orderDigits = String(digits);
  else delete list.dataset.orderDigits;
}

function _administratorActionButton(
  className: string,
  ariaLabel: string,
  icon: string,
  handler: () => void,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `administrator-action-button ${className}`;
  button.setAttribute('aria-label', ariaLabel);
  button.innerHTML = icon;
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    playUiTouchSoundForPress(event);
    handler();
  });
  return button;
}

function renderAdministratorLists(
  administrators: readonly AdministratorView[],
  content: string,
  orderDigits: number,
): void {
  const canManage = _canManageAdministrators();
  reconcileAdministratorPermissionsDialog(administrators);
  const sectionIds = ['connect-administrator-section', 'desktop-administrator-section'];
  const titleIds = ['connect-administrator-title', 'desktop-administrator-title'];
  const containerIds = ['connect-administrator-list', 'desktop-administrator-list'];

  sectionIds.forEach((id) => {
    const section = getUiElement(id) as HTMLElement | null;
    if (section) section.hidden = administrators.length === 0;
  });
  titleIds.forEach((id) => {
    const title = getUiElement(id);
    // The owner is visibly the first yellow-crown row, so include that person
    // in the section count instead of presenting the confusing "0 admins"
    // state beside a non-empty list.
    if (title) title.textContent = _administratorListTitle(administrators.length);
  });

  containerIds.forEach((id) => {
    const container = getUiElement(id);
    if (!container || !claimMemberListRedraw(container, content)) return;
    container.setAttribute('role', 'list');
    markOrderDigits(container, orderDigits);
    container.replaceChildren();

    for (const administrator of administrators) {
      const row = document.createElement('div');
      row.setAttribute('role', 'listitem');
      row.className = `device-row administrator-row${administrator.onlineDeviceCount ? '' : ' is-offline'}`;
      row.dataset.memberId = administrator.memberId;

      const crown = document.createElement('span');
      crown.className = `administrator-crown${administrator.isOwner ? ' owner' : ''}`;
      crown.setAttribute('role', 'img');
      crown.setAttribute(
        'aria-label',
        t(administrator.isOwner ? 'connect.room_owner_role' : 'connect.administrator_role'),
      );
      crown.innerHTML = CROWN_ICON;
      row.appendChild(crown);

      const name = document.createElement('span');
      name.className = 'd-name';
      const nameLabel = document.createElement('span');
      nameLabel.className = 'd-name-label';
      nameLabel.dir = 'auto';
      nameLabel.textContent = administrator.displayName || t('common.peer');
      applyUserTextFontFallback(nameLabel, nameLabel.textContent);
      name.appendChild(nameLabel);
      row.appendChild(name);

      // Seen, this state is only the name's color.
      if (!administrator.onlineDeviceCount) {
        const offline = document.createElement('span');
        offline.className = 'sr-only';
        offline.textContent = t('connect.administrator_offline');
        row.appendChild(offline);
      }

      if (canManage && !administrator.isOwner) {
        const actions = document.createElement('div');
        actions.className = 'd-actions';
        actions.appendChild(
          _administratorActionButton(
            'settings',
            t('connect.administrator_settings_aria', { name: administrator.displayName }),
            SETTINGS_ICON,
            () => openAdministratorPermissionsDialog(administrator),
          ),
        );
        const revokeBtn = _administratorActionButton(
          'revoke',
          t('connect.administrator_revoke_aria', { name: administrator.displayName }),
          REMOVE_ICON,
          () => {
            confirmRevokeAdministrator(administrator).catch((error) => {
              log.warn('[Connect] Administrator revoke confirmation failed', error);
              showToast(roomChangeFailureText(error));
            });
          },
        );
        bindMemberAction(revokeBtn, `revoke:${administrator.memberId}`);
        actions.appendChild(revokeBtn);
        row.appendChild(actions);
      }

      container.appendChild(row);
    }
  });
}

async function updateAdministrator(
  memberId: string,
  permissions: ProRoomPermissionSet,
  isCurrent: () => boolean,
): Promise<void> {
  if (_isProRoom()) {
    const { updateActiveProRoomAdministrator } = await import('../pro-room/runtime.ts');
    if (!isCurrent()) return;
    await updateActiveProRoomAdministrator(memberId, permissions);
    return;
  }
  bus.emit('network:update-standard-room-administrator', { memberId, permissions });
}

async function grantAdministrator(member: ConnectedRoomMember): Promise<void> {
  const memberId = memberAuthorityKey(member);
  if (_isProRoom()) {
    if (!member.memberId || !hasRoomCapability('room.configure')) return;
    const { updateActiveProRoomAdministrator } = await import('../pro-room/runtime.ts');
    await updateActiveProRoomAdministrator(
      member.memberId,
      clonePermissions(FULL_ADMIN_PERMISSIONS),
    );
    return;
  }
  if (!_canEditHostOwnedSetting()) return;
  bus.emit('network:grant-standard-room-administrator', {
    memberId,
    permissions: clonePermissions(FULL_ADMIN_PERMISSIONS),
  });
}

async function revokeAdministrator(memberId: string): Promise<void> {
  if (_isProRoom()) {
    const { revokeActiveProRoomAdministrator } = await import('../pro-room/runtime.ts');
    await revokeActiveProRoomAdministrator(memberId);
    return;
  }
  bus.emit('network:revoke-standard-room-administrator', { memberId });
}

async function confirmRevokeAdministrator(administrator: AdministratorView): Promise<void> {
  if (!_canManageAdministrators()) return;
  const pressedPlace = captureMemberListFocus();
  const result = await showDialog({
    title: t('connect.administrator_revoke_title', { name: administrator.displayName }),
    message: t('connect.administrator_revoke_message'),
    buttonText: t('common.revoke'),
    secondaryText: t('common.cancel'),
  });
  // The dialog gave focus back already, unless the list was drawn again under it.
  restoreMemberListFocus(pressedPlace);
  if (result.action !== 'ok') return;
  if (!_canManageAdministrators()) {
    showMemberActionRefused();
    return;
  }
  // This host owns the Standard directory. A PRO room's server answers for its own.
  if (
    !_isProRoom() &&
    !getState('network.standardRoomAdministrators').has(administrator.memberId)
  ) {
    showToast(t('toast.administrator_already_revoked'));
    return;
  }
  try {
    await runMemberAction(`revoke:${administrator.memberId}`, () =>
      revokeAdministrator(administrator.memberId),
    );
  } catch (error) {
    log.warn('[Connect] Could not revoke administrator', error);
    showMemberActionError(error, administrator.displayName);
  }
}

async function kickRoomMember(member: ConnectedRoomMember): Promise<void> {
  if (_isProRoom()) {
    if (!member.memberId) return;
    const { kickActiveProRoomMember } = await import('../pro-room/runtime.ts');
    await kickActiveProRoomMember(member.memberId);
    return;
  }
  bus.emit('network:request-kick-standard-room-member', {
    memberId: memberAuthorityKey(member),
  });
}

async function kickRoomPhysicalDevice(device: DeviceInfo): Promise<void> {
  if (_isProRoom()) {
    const { kickActiveProRoomPresence } = await import('../pro-room/runtime.ts');
    await kickActiveProRoomPresence(device.id);
    return;
  }
  bus.emit('network:request-kick-standard-room-device', { peerId: device.id });
}

function deviceExpansionRoomBoundary(): string {
  const room = getRoomContext();
  return `${room.kind}:${room.roomId ?? ''}:${room.epoch}`;
}

function syncDeviceExpansionRoomBoundary(): void {
  const boundary = deviceExpansionRoomBoundary();
  if (_deviceExpansionRoomBoundary === boundary) return;
  _deviceExpansionRoomBoundary = boundary;
  _expandedDeviceMemberKeys.clear();
}

function isAuthenticatedSiblingDevice(
  currentDevice: DeviceInfo | undefined,
  targetDevice: DeviceInfo,
): boolean {
  return (
    currentDevice?.id !== targetDevice.id &&
    currentDevice?.isAuthenticated === true &&
    targetDevice.isAuthenticated === true &&
    typeof currentDevice.memberId === 'string' &&
    currentDevice.memberId.length > 0 &&
    currentDevice.memberId === targetDevice.memberId
  );
}

function syncExpandedDeviceMember(memberKey: string): void {
  const expanded = _expandedDeviceMemberKeys.has(memberKey);
  document.querySelectorAll<HTMLElement>('.device-entry').forEach((entry) => {
    if (entry.dataset.memberKey !== memberKey) return;
    const toggle = entry.querySelector<HTMLButtonElement>('.device-expand-toggle');
    const reveal = entry.querySelector<HTMLElement>(':scope > .device-sublist-reveal');
    toggle?.setAttribute('aria-expanded', String(expanded));
    toggle?.classList.toggle('active', expanded);
    // The live list slides open or shut, like the settings Advanced panels.
    if (reveal) setRevealPanelOpen(reveal, expanded);
  });
}

function toggleExpandedDeviceMember(memberKey: string): void {
  if (_expandedDeviceMemberKeys.has(memberKey)) _expandedDeviceMemberKeys.delete(memberKey);
  else _expandedDeviceMemberKeys.add(memberKey);
  syncExpandedDeviceMember(memberKey);
}

function permissionRows(): HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-administrator-permission]'),
  );
}

function syncPermissionDialogRows(administrator: AdministratorView): void {
  const inherited = new Set(administrator.inheritedPermissions);
  for (const row of permissionRows()) {
    const key = row.dataset.administratorPermission as ProRoomPermission | undefined;
    if (!key) continue;
    // Only the owner has immutable authority, and the owner dialog cannot be
    // opened. A legacy controller may still arrive with playback listed as an
    // inherited permission; expose it as an ordinary explicit toggle so the
    // next save migrates that controller to the new permission model.
    const isInherited = administrator.isOwner && inherited.has(key);
    row.disabled = isInherited;
    row.setAttribute(
      'aria-checked',
      administrator.permissions[key] || isInherited ? 'true' : 'false',
    );
    if (key === 'playback.control') {
      const label = row.querySelector<HTMLElement>('.administrator-permission-inherited');
      if (label) label.hidden = !isInherited;
    }
  }
}

function closeAdministratorPermissionsDialogInternal(ignoreBusy: boolean): void {
  if (_permissionDialogBusy && !ignoreBusy) return;
  const overlay = getUiElement('administrator-permissions-overlay');
  if (!overlay?.classList.contains('show')) return;
  const generation = ++_permissionDialogGeneration;
  _permissionDialogBusy = false;
  getUiElement('administrator-permissions-dialog')?.setAttribute('aria-busy', 'false');
  overlay.classList.remove('show');
  _finishPermissionDialogClose?.();
  _finishPermissionDialogClose = trackClosingCssTransition(overlay);
  overlay.setAttribute('aria-hidden', 'true');
  syncOverlayState();
  const targetMemberId = _permissionDialogTarget?.memberId || null;
  const previousFocus = _permissionDialogPreviousFocus;
  const previousContainerId = _permissionDialogPreviousContainerId;
  _permissionDialogTarget = null;
  _permissionDialogPreviousFocus = null;
  _permissionDialogPreviousContainerId = null;
  _permissionDialogRoomBoundary = null;
  queueMicrotask(() => {
    if (_permissionDialogGeneration !== generation || overlay.classList.contains('show')) return;
    if (previousFocus?.isConnected) {
      previousFocus.focus();
      return;
    }
    const preferredContainer = previousContainerId ? getUiElement(previousContainerId) : null;
    const containers = [
      preferredContainer,
      getUiElement('connect-administrator-list'),
      getUiElement('desktop-administrator-list'),
    ].filter((container, index, all): container is HTMLElement =>
      Boolean(container && all.indexOf(container) === index),
    );
    for (const container of containers) {
      const replacementRow = Array.from(
        container.querySelectorAll<HTMLElement>('.administrator-row'),
      ).find((row) => row.dataset.memberId === targetMemberId);
      const replacementButton = replacementRow?.querySelector<HTMLButtonElement>(
        '.administrator-action-button.settings',
      );
      if (replacementButton) {
        replacementButton.focus();
        return;
      }
    }
    const fallbackTitleId = previousContainerId?.replace(/-list$/, '-title');
    const fallback = fallbackTitleId ? getUiElement(fallbackTitleId) : null;
    if (fallback && fallback.offsetParent !== null) {
      fallback.tabIndex = -1;
      fallback.focus();
      return;
    }
    // The member can disappear while this dialog is open. In that case the
    // administrator section is hidden together with its title, so focusing it
    // silently falls back to <body>. Keep keyboard users anchored in the
    // connection UI instead.
    const connectionFallbacks = [
      ...document.querySelectorAll<HTMLElement>('[data-subtab="connect"].active'),
      getUiElement('nav-connect'),
    ];
    const connectionControl = connectionFallbacks.find(
      (candidate): candidate is HTMLElement => !!candidate && candidate.offsetParent !== null,
    );
    if (connectionControl) {
      connectionControl.focus();
    }
  });
}

function closeAdministratorPermissionsDialog(): void {
  closeAdministratorPermissionsDialogInternal(false);
}

/**
 * Closes the permission window because its draft no longer applies, and says
 * that it was not saved. In another room the way there spoke already, and a
 * save on its way may still arrive.
 */
function invalidateAdministratorPermissionsDialog(): void {
  const boundary = _permissionDialogRoomBoundary;
  const wasSaving = _permissionDialogBusy;
  closeAdministratorPermissionsDialogInternal(true);
  const room = getRoomContext();
  if (wasSaving || boundary?.kind !== room.kind || boundary.roomId !== room.roomId) return;
  showToast(t('connect.change_not_saved'));
}

/** The permissions as the open window shows them now. */
function readPermissionDraft(target: AdministratorView): ProRoomPermissionSet {
  const permissions = clonePermissions(target.permissions);
  for (const row of permissionRows()) {
    const key = row.dataset.administratorPermission as ProRoomPermission | undefined;
    if (key) permissions[key] = row.getAttribute('aria-checked') === 'true';
  }
  return permissions;
}

function permissionSetsEqual(
  left: Readonly<ProRoomPermissionSet>,
  right: Readonly<ProRoomPermissionSet>,
): boolean {
  return ADMIN_PERMISSION_KEYS.every((key) => left[key] === right[key]);
}

function inheritedPermissionsEqual(
  left: readonly ProRoomPermission[],
  right: readonly ProRoomPermission[],
): boolean {
  return left.length === right.length && left.every((permission) => right.includes(permission));
}

function syncAdministratorPermissionsDialogTitle(administrator: AdministratorView): void {
  const title = getUiElement('administrator-permissions-title');
  if (!title) return;
  const displayName = administrator.displayName || t('common.peer');
  const text = t('connect.permissions_title', { name: displayName });
  title.textContent = text;
  applyUserTextFontFallback(title, text);
}

/**
 * Follow the room's authority with the open permission window. While the room
 * confirms this device again the draft stays; once it did, the same room may
 * have a new epoch and the draft is compared with the permissions it has now.
 */
function followPermissionDialogRoom(): void {
  const boundary = _permissionDialogRoomBoundary;
  if (!boundary || !_permissionDialogTarget) return;
  const room = getRoomContext();
  const sameRoom = boundary.kind === room.kind && boundary.roomId === room.roomId;
  if (sameRoom && _isProOwnerRightPending()) {
    boundary.confirming = true;
    return;
  }
  if (sameRoom && boundary.confirming && _canManageAdministrators()) {
    boundary.confirming = false;
    boundary.epoch = room.epoch;
    reconcileAdministratorPermissionsDialog(_administratorsForMembers([]));
    return;
  }
  if (!sameRoom || boundary.epoch !== room.epoch || !_canManageAdministrators()) {
    invalidateAdministratorPermissionsDialog();
  }
}

function reconcileAdministratorPermissionsDialog(
  administrators: readonly AdministratorView[],
): void {
  const overlay = getUiElement('administrator-permissions-overlay');
  const target = _permissionDialogTarget;
  if (!target || !overlay?.classList.contains('show')) return;
  // The room's next answer decides about the draft (followPermissionDialogRoom).
  if (_permissionDialogRoomBoundary?.confirming) return;

  const current = administrators.find(
    (administrator) => administrator.memberId === target.memberId,
  );
  if (
    !_canManageAdministrators() ||
    !current ||
    current.isOwner ||
    !permissionSetsEqual(current.permissions, target.permissions) ||
    !inheritedPermissionsEqual(current.inheritedPermissions, target.inheritedPermissions)
  ) {
    // The room already has exactly this draft: it was saved.
    if (
      _canManageAdministrators() &&
      current &&
      !current.isOwner &&
      permissionSetsEqual(current.permissions, readPermissionDraft(target))
    ) {
      closeAdministratorPermissionsDialogInternal(true);
      return;
    }
    // A real authority/target transition invalidates the draft. Closing is
    // safer than letting a stale permission set overwrite a concurrent server
    // change; identical heartbeat projections compare equal and remain open.
    invalidateAdministratorPermissionsDialog();
    return;
  }

  _permissionDialogTarget = {
    ...current,
    permissions: clonePermissions(current.permissions),
    inheritedPermissions: [...current.inheritedPermissions],
  };
  syncAdministratorPermissionsDialogTitle(current);
}

function openAdministratorPermissionsDialog(administrator: AdministratorView): void {
  if (!_canManageAdministrators() || administrator.isOwner) return;
  const overlay = getUiElement('administrator-permissions-overlay');
  const title = getUiElement('administrator-permissions-title');
  if (!overlay || !title) return;
  _finishPermissionDialogClose?.();
  _finishPermissionDialogClose = null;
  const generation = ++_permissionDialogGeneration;
  _permissionDialogBusy = false;
  getUiElement('administrator-permissions-dialog')?.setAttribute('aria-busy', 'false');
  _permissionDialogTarget = {
    ...administrator,
    permissions: clonePermissions(administrator.permissions),
    inheritedPermissions: [...administrator.inheritedPermissions],
  };
  _permissionDialogPreviousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  _permissionDialogPreviousContainerId =
    _permissionDialogPreviousFocus?.closest<HTMLElement>('.administrator-list')?.id || null;
  const roomContext = getRoomContext();
  _permissionDialogRoomBoundary = {
    kind: roomContext.kind,
    roomId: roomContext.roomId,
    epoch: roomContext.epoch,
    confirming: false,
  };
  syncAdministratorPermissionsDialogTitle(administrator);
  syncPermissionDialogRows(_permissionDialogTarget);
  overlay.classList.add('show');
  overlay.setAttribute('aria-hidden', 'false');
  syncOverlayState('administrator-permissions-overlay');
  const list = overlay.querySelector<HTMLElement>('.administrator-permissions-list');
  if (list) {
    list.scrollTop = 0;
    updateScrollEdges(list);
  }
  queueMicrotask(() => {
    if (_permissionDialogGeneration !== generation || !overlay.classList.contains('show')) return;
    const firstEditableRow = permissionRows().find((row) => !row.disabled);
    try {
      firstEditableRow?.focus({ preventScroll: true });
    } catch {
      firstEditableRow?.focus();
    }
  });
}

async function saveAdministratorPermissions(): Promise<void> {
  const target = _permissionDialogTarget;
  if (!target || _permissionDialogBusy) return;
  if (_isProOwnerRightPending()) {
    showToast(t('toast.room_owner_checking'));
    return;
  }
  if (!_canManageAdministrators()) return;
  const generation = _permissionDialogGeneration;
  const isCurrent = () => _permissionDialogGeneration === generation;
  const permissions = readPermissionDraft(target);

  const dialog = getUiElement('administrator-permissions-dialog');
  _permissionDialogBusy = true;
  dialog?.setAttribute('aria-busy', 'true');
  try {
    await updateAdministrator(target.memberId, permissions, isCurrent);
    if (!isCurrent()) return;
    _permissionDialogBusy = false;
    dialog?.setAttribute('aria-busy', 'false');
    closeAdministratorPermissionsDialog();
  } catch (error) {
    if (!isCurrent()) return;
    _permissionDialogBusy = false;
    dialog?.setAttribute('aria-busy', 'false');
    log.warn('[Connect] Could not update administrator permissions', error);
    showMemberActionError(error, target.displayName);
  }
}

function initAdministratorPermissionsDialog(): void {
  const overlay = getUiElement('administrator-permissions-overlay');
  if (!overlay || _permissionDialogInitializedFor === overlay) return;
  _permissionDialogInitializedFor = overlay;
  const list = overlay.querySelector<HTMLElement>('.administrator-permissions-list');
  if (list) trackScrollEdges(list);

  permissionRows().forEach((row) => {
    row.addEventListener('click', () => {
      if (row.disabled || _permissionDialogBusy) return;
      row.setAttribute(
        'aria-checked',
        row.getAttribute('aria-checked') === 'true' ? 'false' : 'true',
      );
    });
  });
  document
    .getElementById('btn-administrator-permissions-cancel')
    ?.addEventListener('click', closeAdministratorPermissionsDialog);
  getUiElement('btn-administrator-permissions-save')?.addEventListener('click', () => {
    saveAdministratorPermissions().catch((error) => {
      log.warn('[Connect] Administrator permission save failed', error);
      showToast(t('error.network_generic'));
    });
  });
  // Owner policy (2026-10-28): the backdrop never closes the editor, so a
  // press that ends off the panel keeps the draft. Cancel, Back and Escape
  // close it.
  onWindowBack(overlay, () => {
    if (!overlay.classList.contains('show')) return false;
    closeAdministratorPermissionsDialog();
    return true;
  });
  overlay.addEventListener('keydown', (event) => {
    if (!overlay.classList.contains('show')) return;
    if (event.key !== 'Tab') return;
    wrapFocusWithin(event, getFocusableWithin(overlay), overlay);
  });
}

function renderConnectDeviceList(list: readonly unknown[]): void {
  const devices = list
    .map(normalizeDeviceInfo)
    .filter((device): device is DeviceInfo => device !== null);
  _lastDeviceList = devices;
  _lastDeviceCount = devices.length;
  _updateDeviceTitles();
  syncDeviceExpansionRoomBoundary();
  const isProRoom = _isProRoom();
  const currentDeviceId = getState('network.myId') || '';
  const deviceById = new Map(
    devices
      .filter((device) => device && typeof device.id === 'string' && device.id)
      .map((device) => [device.id, device] as const),
  );
  const members = groupConnectedRoomMembers(devices, currentDeviceId);
  const renderBoundary = deviceExpansionRoomBoundary();
  const expandableKeys = new Set(
    members.filter((member) => member.deviceCount > 1).map((member) => member.key),
  );
  for (const key of _expandedDeviceMemberKeys) {
    if (!expandableKeys.has(key)) _expandedDeviceMemberKeys.delete(key);
  }
  const administrators = _administratorsForMembers(members);
  const administratorIds = new Set(administrators.map((administrator) => administrator.memberId));
  const ownerIds = new Set(
    administrators
      .filter((administrator) => administrator.isOwner)
      .map((administrator) => administrator.memberId),
  );
  const orderDigits = Math.max(
    1,
    ...members.map((member) => String(member.memberDisplayNumber).length),
  );
  const content = memberListContent(devices, administrators);
  const focusedPlace = captureMemberListFocus();
  renderAdministratorLists(administrators, content, orderDigits);
  guardCrownsAfterGrant(administratorIds);

  const containers = [
    getUiElement('connect-device-list'),
    getUiElement('desktop-device-list'),
  ].filter(Boolean) as HTMLElement[];

  containers.forEach((container) => {
    if (!claimMemberListRedraw(container, content)) return;
    container.setAttribute('role', 'list');
    markOrderDigits(container, orderDigits);
    container.replaceChildren();

    members.forEach((member, memberIndex) => {
      const entry = document.createElement('div');
      entry.setAttribute('role', 'listitem');
      entry.className = 'device-entry';
      entry.dataset.memberKey = member.key;
      entry.dataset.memberId = member.memberId || '';
      entry.dataset.authorityKey = memberAuthorityKey(member);

      const row = document.createElement('div');
      row.className = `device-row${member.isCurrent ? ' is-current-member' : ''}`;
      row.dataset.memberId = member.memberId || '';
      if (member.isCurrent) {
        row.setAttribute('aria-current', 'true');
        row.dataset.currentDeviceRole = member.isCurrentDeviceHost
          ? 'host'
          : member.isCurrentDeviceAdministrator
            ? 'administrator'
            : 'member';
      }

      const orderBadge = document.createElement('span');
      orderBadge.className = 'd-order';
      orderBadge.textContent = `#${member.memberDisplayNumber}`;
      row.appendChild(orderBadge);

      // Account-linked devices collapse into one person row. Identical
      // nicknames from different memberIds still remain separate rows.
      const name = document.createElement('span');
      name.className = 'd-name';
      const nameLabel = document.createElement('span');
      nameLabel.className = 'd-name-label';
      nameLabel.dir = 'auto';
      const personName = member.label || t('common.peer');
      nameLabel.textContent = personName;
      applyUserTextFontFallback(nameLabel, nameLabel.textContent);
      name.appendChild(nameLabel);
      row.appendChild(name);

      const authorityKey = memberAuthorityKey(member);
      const isAdministrator = administratorIds.has(authorityKey) || member.isAdministrator;
      const isRoomOwner = ownerIds.has(authorityKey);
      const canManageAdministrators = _canManageAdministrators();
      const canGrant =
        canManageAdministrators &&
        !member.isCurrent &&
        !member.isHost &&
        !isAdministrator &&
        (!isProRoom || !!member.memberId);
      const canKick = canKickRoomMember(member, isRoomOwner, isAdministrator);
      const canExpand = member.deviceCount > 1;

      if (canGrant || canKick || canExpand) {
        const actions = document.createElement('div');
        actions.className = 'd-actions';

        if (canGrant) {
          const opBtn = document.createElement('button');
          opBtn.type = 'button';
          opBtn.className = 'd-op-btn administrator-action-button administrator-state-button grant';
          opBtn.dataset.administratorState = 'inactive';
          opBtn.setAttribute(
            'aria-label',
            t('connect.administrator_grant_aria', { name: member.label || t('common.peer') }),
          );
          opBtn.innerHTML = CROWN_ICON;
          bindMemberAction(opBtn, `grant:${authorityKey}`);
          opBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (Date.now() < _grantGuardUntilMs) return;
            playUiTouchSoundForPress(event);
            _grantedMemberKeys.add(authorityKey);
            runMemberAction(`grant:${authorityKey}`, () => grantAdministrator(member)).catch(
              (error) => {
                _grantedMemberKeys.delete(authorityKey);
                log.warn('[Connect] Could not grant administrator', error);
                showMemberActionError(error, personName);
              },
            );
          });
          actions.appendChild(opBtn);
        }

        if (canExpand) {
          const expanded = _expandedDeviceMemberKeys.has(member.key);
          const sublistId = `${container.id}-device-sublist-${memberIndex}`;
          const expandBtn = document.createElement('button');
          expandBtn.type = 'button';
          expandBtn.className = `device-expand-toggle${expanded ? ' active' : ''}`;
          expandBtn.setAttribute('aria-expanded', String(expanded));
          expandBtn.setAttribute('aria-controls', sublistId);
          expandBtn.setAttribute(
            'aria-label',
            t('connect.device_toggle', { name: member.label || t('common.peer') }),
          );
          expandBtn.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 9 5.5 5.5L17.5 9"/></svg>';
          expandBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            playUiTouchSoundForPress(event);
            toggleExpandedDeviceMember(member.key);
          });
          actions.appendChild(expandBtn);
        }

        if (canKick) {
          const kickBtn = document.createElement('button');
          kickBtn.type = 'button';
          kickBtn.className = 'btn-kick-device';
          kickBtn.setAttribute(
            'aria-label',
            t('connect.kick_member_aria', { name: member.label || t('common.peer') }),
          );
          kickBtn.innerHTML = REMOVE_ICON;
          bindMemberAction(kickBtn, `kick:${member.key}`);
          kickBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            playUiTouchSoundForPress(event);
            const confirmAndKickMember = async (): Promise<void> => {
              if (deviceExpansionRoomBoundary() !== renderBoundary) return;
              const pressedPlace = captureMemberListFocus();
              const result = await showDialog({
                title: t('connect.kick_member_title'),
                message: t('connect.kick_member_message', { name: member.label }),
                buttonText: t('connect.kick_yes'),
                secondaryText: t('common.cancel'),
              });
              restoreMemberListFocus(pressedPlace);
              if (result.action !== 'ok' || deviceExpansionRoomBoundary() !== renderBoundary) {
                return;
              }
              const latestMembers = groupConnectedRoomMembers(
                _lastDeviceList,
                getState('network.myId') || '',
              );
              const stillConnected = latestMembers.filter(({ status }) => status === 'connected');
              // Signing in or out gives a person a new key while the connection stays.
              // Never look for someone by name or number: another person can have both.
              // Another account on the same connection is another person too.
              const latestMember =
                stillConnected.find((candidate) => candidate.key === member.key) ??
                stillConnected.find(
                  (candidate) =>
                    !(member.isAuthenticated && candidate.isAuthenticated) &&
                    candidate.deviceIds.some((id) => member.deviceIds.includes(id)),
                );
              if (!latestMember) {
                showToast(t('toast.already_left_room', { name: personName }));
                return;
              }
              const administrator = _administratorsForMembers(latestMembers).find(
                (candidate) => candidate.memberId === memberAuthorityKey(latestMember),
              );
              if (
                canKickRoomMember(
                  latestMember,
                  administrator?.isOwner === true,
                  latestMember.isAdministrator || !!administrator,
                )
              ) {
                await runMemberAction(`kick:${member.key}`, () => kickRoomMember(latestMember));
              } else {
                showMemberActionRefused();
              }
            };
            confirmAndKickMember().catch((error) => {
              log.warn('[Connect] Could not remove member', error);
              showMemberActionError(error, personName);
            });
          });
          actions.appendChild(kickBtn);
        }

        row.appendChild(actions);
      }

      entry.appendChild(row);

      if (canExpand) {
        const sublist = document.createElement('ul');
        sublist.id = `${container.id}-device-sublist-${memberIndex}`;
        sublist.className = 'device-sublist';

        member.deviceIds.forEach((deviceId, deviceIndex) => {
          const device = deviceById.get(deviceId);
          if (!device) return;
          const isCurrentDevice = device.id === (getState('network.myId') || '');
          const subrow = document.createElement('li');
          subrow.className = `device-subrow${isCurrentDevice ? ' is-current-device' : ''}`;
          subrow.dataset.deviceId = device.id;
          if (isCurrentDevice) subrow.setAttribute('aria-current', 'true');

          const subIndex = document.createElement('span');
          subIndex.className = 'device-sub-index';
          subIndex.textContent = String(deviceIndex + 1);
          subIndex.setAttribute('aria-hidden', 'true');

          const subName = document.createElement('span');
          subName.className = 'device-sub-name';
          subName.dir = 'auto';
          const displayName = deviceDisplayName(device);
          subName.textContent = displayName;
          applyUserTextFontFallback(subName, displayName);
          subrow.append(subIndex, subName);

          if (isCurrentDevice) {
            const current = document.createElement('span');
            current.className = 'sr-only';
            current.textContent = `, ${t('connect.current_device')}`;
            subrow.appendChild(current);
          }

          const ownAuthenticatedSibling =
            member.isCurrent &&
            member.isAuthenticated &&
            isAuthenticatedSiblingDevice(deviceById.get(currentDeviceId), device);
          const canKickPhysicalDevice =
            hasRoomCapability('members.manage') &&
            !isCurrentDevice &&
            device.status === 'connected' &&
            (ownAuthenticatedSibling ? isProRoom || device.isHost !== true : canKick);
          if (canKickPhysicalDevice) {
            const kickDeviceBtn = document.createElement('button');
            kickDeviceBtn.type = 'button';
            kickDeviceBtn.className = 'btn-kick-physical-device';
            kickDeviceBtn.setAttribute(
              'aria-label',
              t('connect.kick_device_aria', { name: displayName }),
            );
            kickDeviceBtn.innerHTML = REMOVE_ICON;
            bindMemberAction(kickDeviceBtn, `kick-device:${device.id}`);
            kickDeviceBtn.addEventListener('click', (event) => {
              event.preventDefault();
              event.stopPropagation();
              playUiTouchSoundForPress(event);
              const confirmAndKickPhysicalDevice = async (): Promise<void> => {
                if (deviceExpansionRoomBoundary() !== renderBoundary) return;
                const pressedPlace = captureMemberListFocus();
                const result = await showDialog({
                  title: t('connect.kick_title'),
                  message: t('connect.kick_message', { name: displayName }),
                  buttonText: t('connect.kick_yes'),
                  secondaryText: t('common.cancel'),
                });
                restoreMemberListFocus(pressedPlace);
                if (result.action !== 'ok' || deviceExpansionRoomBoundary() !== renderBoundary) {
                  return;
                }
                if (!hasRoomCapability('members.manage')) {
                  showMemberActionRefused();
                  return;
                }

                // The confirmation dialog can outlive a room switch or a
                // heartbeat update. Re-resolve every identity and authority
                // decision from the latest projection before dispatching.
                const latestDevices = _lastDeviceList;
                const latestDeviceById = new Map(
                  latestDevices
                    .filter((candidate) => candidate && typeof candidate.id === 'string')
                    .map((candidate) => [candidate.id, candidate] as const),
                );
                const latestCurrentDeviceId = getState('network.myId') || '';
                const latestTarget = latestDeviceById.get(device.id);
                if (
                  !latestTarget ||
                  latestTarget.id === latestCurrentDeviceId ||
                  latestTarget.status !== 'connected'
                ) {
                  showDeviceAlreadyGone(displayName);
                  return;
                }

                const latestMembers = groupConnectedRoomMembers(
                  latestDevices,
                  latestCurrentDeviceId,
                );
                const latestMember = latestMembers.find((candidate) =>
                  candidate.deviceIds.includes(latestTarget.id),
                );
                if (!latestMember) return;
                const latestAdministrators = _administratorsForMembers(latestMembers);
                const latestAuthorityKey = memberAuthorityKey(latestMember);
                const latestIsAdministrator =
                  latestMember.isAdministrator ||
                  latestAdministrators.some(
                    (administrator) => administrator.memberId === latestAuthorityKey,
                  );
                const latestIsRoomOwner = latestAdministrators.some(
                  (administrator) =>
                    administrator.isOwner && administrator.memberId === latestAuthorityKey,
                );
                const ownAuthenticatedSiblingNow =
                  latestMember.isCurrent &&
                  latestMember.isAuthenticated &&
                  isAuthenticatedSiblingDevice(
                    latestDeviceById.get(latestCurrentDeviceId),
                    latestTarget,
                  );
                if (
                  ownAuthenticatedSiblingNow
                    ? !_isProRoom() && latestTarget.isHost === true
                    : latestMember.isCurrent ||
                      latestMember.isHost ||
                      latestTarget.isHost === true ||
                      latestIsRoomOwner ||
                      (latestIsAdministrator && !_canManageAdministrators())
                ) {
                  showMemberActionRefused();
                  return;
                }
                await runMemberAction(`kick-device:${latestTarget.id}`, () =>
                  kickRoomPhysicalDevice(latestTarget),
                );
              };
              confirmAndKickPhysicalDevice().catch((error) => {
                log.warn('[Connect] Could not disconnect physical device', error);
                if (error instanceof ProRoomApiError && error.code === 'PARTICIPANT_NOT_FOUND') {
                  showDeviceAlreadyGone(displayName);
                } else {
                  showMemberActionError(error, displayName);
                }
              });
            });
            subrow.appendChild(kickDeviceBtn);
          }

          sublist.appendChild(subrow);
        });

        // A rebuild starts in the end state, so an update never replays the
        // motion; the chevron's toggle slides the live list.
        entry.appendChild(
          createRevealPanel(
            sublist,
            _expandedDeviceMemberKeys.has(member.key),
            'device-sublist-reveal',
          ),
        );
      }

      container.appendChild(entry);
    });
  });
  restoreMemberListFocus(focusedPlace);
}

// ─── Lifecycle ──────────────────────────────────────────────────────

const _busScope = createBusScope();

export function initConnect(): void {
  _finishPermissionDialogClose?.();
  _finishPermissionDialogClose = null;
  _busScope.dispose();

  initSignalingRecoveryDialog();
  renderSignalingRecoveryControls();
  document.addEventListener('visibilitychange', syncProReconnectNotice);
  initRoomPasswordControls();
  initAdministratorPermissionsDialog();
  syncHostOwnedConnectSections();

  // QR refresh when connect tab is opened
  _busScope.on('ui:connect-tab-opened', () => {
    refreshAllQR();
  });

  // Desktop sub-tab may show connect panel — refresh QR
  _busScope.on('ui:settings-tab-opened', () => {
    refreshAllQR();
  });

  // Set initial device count title
  _updateDeviceTitles();

  const initialRoomContext = getRoomContext();
  let connectAuthorityBoundary = {
    kind: initialRoomContext.kind,
    roomId: initialRoomContext.roomId,
    canManageAdministrators: _canManageAdministrators(),
    canKickMembers: hasRoomCapability('members.manage'),
  };

  // Re-render title on language change (disconnect previous on re-init)
  if (_langObserver) _langObserver.disconnect();
  _langObserver = new MutationObserver(() => {
    _updateDeviceTitles();
    syncRoomPasswordControls();
  });
  _langObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  _busScope.on('i18n:changed', () => {
    _updateDeviceTitles();
    syncRoomPasswordControls();
    _drawnMemberLists = new WeakMap();
    renderConnectDeviceList(_lastDeviceList);
    renderSignalingRecoveryControls();
    syncSignalingRecoveryDialogCopy();
  });

  _busScope.on('network:device-list-update', (list: unknown[]) => {
    if (Array.isArray(list)) {
      renderConnectDeviceList(list);
    }
  });
  _busScope.on('state:network.standardRoomAdministrators', () => {
    if (!_isProRoom()) renderConnectDeviceList(_lastDeviceList);
  });
  _busScope.on('state:network.myId', () => renderConnectDeviceList(_lastDeviceList));
  _busScope.on('pro-room:administrators-updated', (administrators) => {
    _lastProAdministrators = administrators.map((administrator) => ({
      ...administrator,
      permissions: clonePermissions(administrator.permissions),
      inheritedPermissions: [...administrator.inheritedPermissions],
    }));
    if (_isProRoom()) renderConnectDeviceList(_lastDeviceList);
  });

  // sessionCode is set before sessionStarted — both trigger QR refresh
  _busScope.on('state:network.sessionCode', () => {
    refreshAllQR();
    renderSignalingRecoveryControls();
  });
  _busScope.on('state:setup.sessionStarted', () => {
    refreshAllQR();
    syncRoomPasswordControls();
    syncHostOwnedConnectSections();
    renderSignalingRecoveryControls();
  });
  _busScope.on('state:network.roomPasswordRequired', () => syncRoomPasswordControls());
  _busScope.on('state:network.hostConn', () => {
    syncRoomPasswordControls();
    syncHostOwnedConnectSections();
    renderSignalingRecoveryControls();
  });
  _busScope.on('state:network.appRole', () => {
    syncRoomPasswordControls();
    syncHostOwnedConnectSections();
    renderSignalingRecoveryControls();
  });
  _busScope.on('state:network.signalingHealth', renderSignalingRecoveryControls);
  _busScope.on('state:network.proRoomMaintenance', () => {
    syncProReconnectNotice();
    syncSignalingRecoveryDialogCopy();
  });
  _busScope.on('state:room.context', () => {
    syncRoomPasswordControls();
    syncHostOwnedConnectSections();
    renderSignalingRecoveryControls();
    const roomContext = getRoomContext();
    const nextAuthorityBoundary = {
      kind: roomContext.kind,
      roomId: roomContext.roomId,
      canManageAdministrators: _canManageAdministrators(),
      canKickMembers: hasRoomCapability('members.manage'),
    };
    followPermissionDialogRoom();
    const authorityPresentationChanged =
      connectAuthorityBoundary.kind !== nextAuthorityBoundary.kind ||
      connectAuthorityBoundary.roomId !== nextAuthorityBoundary.roomId ||
      connectAuthorityBoundary.canManageAdministrators !==
        nextAuthorityBoundary.canManageAdministrators ||
      connectAuthorityBoundary.canKickMembers !== nextAuthorityBoundary.canKickMembers;
    connectAuthorityBoundary = nextAuthorityBoundary;
    if (!authorityPresentationChanged) return;

    if (!_isProRoom()) {
      _lastProAdministrators = [];
      renderConnectDeviceList(_lastDeviceList);
      return;
    }
    void import('../pro-room/runtime.ts')
      .then(({ getActiveProRoomAdministrators }) => {
        if (!_isProRoom()) return;
        _lastProAdministrators = getActiveProRoomAdministrators();
        renderConnectDeviceList(_lastDeviceList);
      })
      .catch((error) => {
        log.warn('[Connect] Could not refresh PRO administrators after authority change', error);
        if (!_isProRoom()) return;
        // Do not leave a previous room's authority projection on screen after
        // a deploy-skew/offline chunk failure.
        _lastProAdministrators = [];
        renderConnectDeviceList(_lastDeviceList);
        showToast(t('error.network_generic'));
      });
  });

  // Leave Session buttons (mobile + desktop)
  const leaveHandler = () => {
    confirmLeaveSession('start-screen')
      .then((leave) => {
        if (leave) navigateHome(t('dialog.leaving_session'), { history: 'replace' });
      })
      .catch((error) => {
        log.warn('[Connect] Leave-session dialog failed', error);
      });
  };
  getUiElement('btn-leave-session')?.addEventListener('click', leaveHandler);
  getUiElement('desktop-btn-leave-session')?.addEventListener('click', leaveHandler);

  // Account nickname buttons (mobile + desktop)
  const nicknameChangeHandler = () => {
    requestAccountNicknameChange().catch((error) => {
      log.warn('[Connect] Account nickname change failed', error);
      showToast(t('error.network_generic'));
    });
  };
  getUiElement('btn-change-nickname')?.addEventListener('click', nicknameChangeHandler);
  document
    .getElementById('desktop-btn-change-nickname')
    ?.addEventListener('click', nicknameChangeHandler);

  for (const list of document.querySelectorAll<HTMLElement>(MEMBER_LIST_SELECTOR)) {
    list.addEventListener('keydown', ignoreHeldEnter);
  }

  // Initial render
  refreshAllQR();
  renderConnectDeviceList(_lastDeviceList);

  log.info('[Connect] Initialized');
}
