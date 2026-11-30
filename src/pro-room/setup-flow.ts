import { getState } from '../core/state.ts';
import { bus } from '../core/events.ts';
import {
  createLazyFeatureLoadError,
  isLazyFeatureLoadError,
} from '../core/lazy-feature-failure.ts';
import { capturePendingClaimReloadGuard } from '../core/document-reload.ts';
import { requestForcedAppUpdate } from '../core/app-build.ts';
import { APP_UPDATE_REQUIRED_CODE } from '../../cloudflare/app-build-floor-contract.ts';
import { navigateHome } from '../core/navigation.ts';
import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { t } from '../i18n/index.ts';
import { showDialog } from '../ui/dialog.ts';
import { ProRoomApiError } from './api-error.ts';
import { takeProRoomClaimsFromFragment } from './claim-fragment.ts';
import { createProRoomIdempotencyKey } from './idempotency.ts';
import {
  captureActivationAccountIntent,
  confirmProRoomActivationAccount,
} from './activation-account.ts';
import { isProRoomCode, normalizeProRoomPin } from './room-code.ts';
import { announceProRoomTabTakeover } from './tab-handoff.ts';
import {
  acknowledgeProRoomRemoval,
  clearProRoomRemovalAcknowledgement,
  hasProRoomRemovalAcknowledgement,
  isProRoomPinRemovalReason,
  isProRoomRemovalReason,
  proRoomPinRemovalPromptMessageKey,
  showProRoomRemovalNotice,
} from './session-end-notice.ts';
import { consumeAccountLoginReturnForRoom } from '../account/login-return.ts';
import {
  requestAccountLoginPopup,
  type AccountLoginPopupOutcome,
  type AccountLoginPopupOptions,
} from '../account/session.ts';

const PRO_ROOM_ENTRY_OPERATION_TIMEOUT_MS = 20_000;
// Automatic retry of a transient entry failure (owner decision 2026-12-01):
// at most twice, each after a random 1 to 3 s, inside the operation's own
// 20 s deadline, and only while the whole retry still fits in it.
const PRO_ROOM_ENTRY_MAX_RETRIES = 2;
const PRO_ROOM_ENTRY_RETRY_MIN_DELAY_MS = 1_000;
const PRO_ROOM_ENTRY_RETRY_MAX_DELAY_MS = 3_000;
/**
 * The App's wait for the PRO room Worker, after which it answers 502
 * PRO_ROOM_API_UNAVAILABLE. A copy: its home, cloudflare/app-worker.ts, is
 * Worker code this bundle cannot import, and setup-flow.test.ts pins the two.
 */
const PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS = 5_000;
/**
 * Time for a signaling socket that opens at all to open. The bridge itself
 * waits up to its SOCKET_OPEN_TIMEOUT_MS (15 s) before it gives up.
 */
const PRO_ROOM_ENTRY_SOCKET_OPEN_MS = 2_000;
/**
 * How much of the entry deadline a retry must still have left to start, so
 * the deadline never cuts the attempt it starts. A read is one request,
 * answered within the App's wait. A cookie resume or an admission is a whole
 * entry: the entry request and the ticket request, each answered within the
 * App's wait, then the socket's open. Cut after its presence entry committed,
 * such an entry sends the fenced close, which revokes the cookie session (the
 * next Start then asks for the PIN again). So after a failure at the App's
 * wait an entry retries once, and only fast failures leave time for two.
 */
const PRO_ROOM_ENTRY_RETRY_MIN_ATTEMPT_MS = {
  read: PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS,
  entry: 2 * PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS + PRO_ROOM_ENTRY_SOCKET_OPEN_MS,
} as const;
const PENDING_SESSION_REQUEST_ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._~-]{14,126})[A-Za-z0-9]$/;
const pendingSessionRequestIds = new Map<string, string>();
const pendingPinAdmissions = new Set<string>();
// A reload starts its keepalive presence-close request before the replacement
// document enters, but the two requests can still reach the server out of
// order. Give that close a short grace window and retry without takeover once
// before describing the surviving presence as another tab.
const ACTIVE_TAB_RELEASE_RETRY_DELAY_MS = 750;
const TERMINAL_CLAIM_ERROR_CODES = new Set([
  'ACTIVATION_INVALID',
  'ACTIVATION_UNAVAILABLE',
  'INVALID_CLAIM_TOKEN',
  'RECOVERY_INVALID',
  'RECOVERY_CAPACITY_EXCEEDED',
  'RECOVERY_CLAIM_USED',
  'RECOVERY_UNAVAILABLE',
  'INVALID_RECOVERY_CLAIM_TOKEN',
  'OWNER_TRANSFER_CLAIM_EXPIRED',
  'OWNER_TRANSFER_CLAIM_INVALID',
  'OWNER_TRANSFER_CLAIM_STALE',
  'OWNER_TRANSFER_CLAIM_USED',
  'INVALID_TRANSFER_CLAIM_TOKEN',
]);
const CLAIM_ACCOUNT_CONFLICT_ERROR_CODES = new Set([
  'OWNER_ACCOUNT_LINK_CONFLICT',
  'SESSION_ACCOUNT_CONFLICT',
  'OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH',
]);
const CLAIM_ACCOUNT_CAPACITY_ERROR_CODES = new Set([
  'ACCOUNT_MEMBER_CAPACITY_EXCEEDED',
  'ACCOUNT_PRO_ROOM_LIMIT_REACHED',
]);

type ProRoomRuntimeModule = typeof import('./runtime.ts');
let proRoomRuntimeFlight: Promise<ProRoomRuntimeModule> | null = null;
let proRoomRuntimeFailure: Error | null = null;
let proRoomRuntimeFailed = false;

function loadProRoomRuntime(): Promise<ProRoomRuntimeModule> {
  if (proRoomRuntimeFailed) {
    bus.emit('app:lazy-feature-load-failed', 'pro-room', proRoomRuntimeFailure);
  }
  proRoomRuntimeFlight ??= import('./runtime.ts').catch((error: unknown) => {
    // A failed ESM evaluation may remain cached for this document. Latch the
    // real failure and let the app offer reload instead of treating a TypeError
    // as a retryable claim/network operation.
    const terminalError = createLazyFeatureLoadError('pro-room', error);
    proRoomRuntimeFailure = terminalError;
    proRoomRuntimeFailed = true;
    bus.emit('app:lazy-feature-load-failed', 'pro-room', terminalError);
    throw terminalError;
  });
  return proRoomRuntimeFlight;
}

function pendingSessionRequestStorageKey(code: string): string {
  return `mxqr-pro-session-request:${code}`;
}

function hasPendingPinAdmission(code: string): boolean {
  if (pendingSessionRequestIds.has(code)) return pendingPinAdmissions.has(code);
  try {
    const key = pendingSessionRequestStorageKey(code);
    const requestId = sessionStorage.getItem(key) || '';
    return (
      PENDING_SESSION_REQUEST_ID_RE.test(requestId) &&
      sessionStorage.getItem(`${key}:mode`) !== `${requestId}:no-pin`
    );
  } catch {
    return false;
  }
}

function getOrCreatePendingSessionRequestId(code: string, requiresPin: boolean): string {
  const memoryValue = pendingSessionRequestIds.get(code);
  if (memoryValue) return memoryValue;
  const storageKey = pendingSessionRequestStorageKey(code);
  try {
    const stored = sessionStorage.getItem(storageKey) || '';
    if (PENDING_SESSION_REQUEST_ID_RE.test(stored)) {
      pendingSessionRequestIds.set(code, stored);
      if (sessionStorage.getItem(`${storageKey}:mode`) !== `${stored}:no-pin`)
        pendingPinAdmissions.add(code);
      return stored;
    }
    if (stored) sessionStorage.removeItem(storageKey);
  } catch {
    // Restricted WebViews may deny sessionStorage; memory remains authoritative.
  }
  const created = createProRoomIdempotencyKey();
  pendingSessionRequestIds.set(code, created);
  if (requiresPin) pendingPinAdmissions.add(code);
  else pendingPinAdmissions.delete(code);
  try {
    // Persist the mode first, tied to this exact ID. A quota failure must not
    // leave a new no-PIN admission looking like an old protected admission.
    sessionStorage.setItem(`${storageKey}:mode`, `${created}:${requiresPin ? 'pin' : 'no-pin'}`);
    sessionStorage.setItem(storageKey, created);
  } catch {
    // The module-scoped value still protects explicit retries in this tab.
  }
  return created;
}

function clearPendingSessionRequestId(code: string): void {
  pendingSessionRequestIds.delete(code);
  pendingPinAdmissions.delete(code);
  try {
    sessionStorage.removeItem(pendingSessionRequestStorageKey(code));
    sessionStorage.removeItem(`${pendingSessionRequestStorageKey(code)}:mode`);
  } catch {
    // Storage is best-effort; memory was already cleared.
  }
}

function isDefinitiveSessionAdmissionError(error: unknown): boolean {
  return (
    error instanceof ProRoomApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    // This deadline is raised locally while the App/DO operation can still
    // commit after the browser stops waiting, so it remains outcome-unknown.
    error.code !== 'PRO_ROOM_ENTRY_TIMEOUT'
  );
}

/**
 * A PRO entry failure that no server answered: a request with no response
 * (api.ts raises NETWORK_ERROR with status 0 for a failed fetch and for its
 * own request deadline), this entry's own deadline, and a signaling socket
 * that could not start or did not open in time. Every HTTP answer keeps its
 * code or status. The signaling Worker's refusal of the socket upgrade also
 * ends as PRO_SIGNALING_START_FAILED, because a refused WebSocket handshake
 * reaches the page without its HTTP status, so with a stale offline report
 * that refusal reads as no network too.
 */
function isProRoomTransportFailure(error: unknown): boolean {
  if (error instanceof ProRoomApiError) {
    return (
      (error.code === 'NETWORK_ERROR' && error.status === 0) ||
      error.code === 'PRO_ROOM_ENTRY_TIMEOUT'
    );
  }
  return (
    error instanceof Error &&
    (error.message === 'PRO_SIGNALING_START_FAILED' || error.message === 'PRO_ROOM_CONNECT_TIMEOUT')
  );
}

/**
 * Describe a failed PRO join or cookie resume for the setup screen. A full
 * room (the owner always keeps one of the 100 places) and the server's join
 * throttle each have their own guidance; every other failure keeps the generic
 * connection message. The wait is shown in whole minutes, rounded up, so the
 * user never retries before the server's Retry-After has passed. Offline room
 * guidance: a failure that no server answered names the network when the
 * browser reports none as the failure is described, which is when the entry
 * failed. Nothing is checked before the entry.
 */
export function describeProRoomJoinFailure(error: unknown): string {
  if (isBrowserReportedOffline() && isProRoomTransportFailure(error)) {
    return t('error.network_issue');
  }
  if (error instanceof ProRoomApiError) {
    if (error.code === 'ROOM_FULL') {
      return `${t('pro.room_full')}\n${t('pro.room_full_detail')}`;
    }
    if (error.code === 'RATE_LIMITED') {
      const seconds = error.retryAfterSeconds;
      return seconds !== null && seconds > 0
        ? t('pro.join_rate_limited', { count: Math.ceil(seconds / 60) })
        : t('pro.join_rate_limited_later');
    }
  }
  return t('pro.connect_failed');
}

export function clearPendingSessionRequestIdsForTests(): void {
  pendingSessionRequestIds.clear();
  pendingPinAdmissions.clear();
}

/**
 * An entry failure that the network or a server may clear in a moment: no
 * answer (api.ts raises NETWORK_ERROR with status 0 for a failed fetch and for
 * its own request deadline), the App giving up on the PRO room Worker, or a
 * PRO room Worker that could not read the maintenance state or the room
 * owner's account in time. Every answer about this entry itself (a PIN or
 * password, a full room, another open tab, an update requirement, a throttle,
 * a maintenance window) is final for this attempt.
 */
function isTransientEntryFailure(error: unknown): boolean {
  if (!(error instanceof ProRoomApiError)) return false;
  if (error.code === 'NETWORK_ERROR') return error.status === 0;
  if (error.code === 'PRO_ROOM_API_UNAVAILABLE') return error.status === 502;
  return (
    error.status === 503 &&
    (error.code === 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE' ||
      error.code === 'ACCOUNT_AUTHORITY_UNAVAILABLE')
  );
}

function waitForEntryRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      globalThis.clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = globalThis.setTimeout(finish, delayMs);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/**
 * Bound only one network-facing entry operation. Each prompt gets a fresh
 * deadline so time spent entering a PIN or confirming a takeover never counts
 * as a connection failure. With `retryTransientFailures`, a transient failure
 * (isTransientEntryFailure) runs the operation again after a random 1 to 3 s,
 * at most twice, inside the same deadline; a retry that would start with less
 * of it left than its kind of operation needs (PRO_ROOM_ENTRY_RETRY_MIN_ATTEMPT_MS)
 * is not started, and the failure stands. Only operations that are safe to
 * repeat opt in: a read, a cookie resume (a retry repeats the same request and
 * takes over another tab only when the user chose that) and an admission
 * replayed under its request id, the last two as a whole entry. A one-time
 * claim keeps its own retry dialog.
 */
async function runEntryOperation<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: { retryTransientFailures?: keyof typeof PRO_ROOM_ENTRY_RETRY_MIN_ATTEMPT_MS } = {},
): Promise<T> {
  const abort = new AbortController();
  const timeoutError = new ProRoomApiError('PRO_ROOM_ENTRY_TIMEOUT', 408);
  const startedAtMs = Date.now();
  let timedOut = false;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = globalThis.setTimeout(() => {
      timedOut = true;
      abort.abort();
      reject(timeoutError);
    }, PRO_ROOM_ENTRY_OPERATION_TIMEOUT_MS);
  });
  const retryKind = options.retryTransientFailures;
  const attempts = async (): Promise<T> => {
    for (let retries = 0; ; retries += 1) {
      try {
        return await operation(abort.signal);
      } catch (error) {
        if (
          retryKind === undefined ||
          retries >= PRO_ROOM_ENTRY_MAX_RETRIES ||
          abort.signal.aborted ||
          !isTransientEntryFailure(error)
        ) {
          throw error;
        }
        const delayMs = Math.round(
          PRO_ROOM_ENTRY_RETRY_MIN_DELAY_MS +
            Math.random() * (PRO_ROOM_ENTRY_RETRY_MAX_DELAY_MS - PRO_ROOM_ENTRY_RETRY_MIN_DELAY_MS),
        );
        const elapsedMs = Date.now() - startedAtMs;
        if (
          elapsedMs + delayMs + PRO_ROOM_ENTRY_RETRY_MIN_ATTEMPT_MS[retryKind] >
          PRO_ROOM_ENTRY_OPERATION_TIMEOUT_MS
        ) {
          throw error;
        }
        await waitForEntryRetry(delayMs, abort.signal);
        if (abort.signal.aborted) throw error;
      }
    }
  };

  try {
    return await Promise.race([Promise.resolve().then(attempts), deadline]);
  } catch (error) {
    // Abort-aware fetches can reject synchronously from abort before the
    // deadline promise wins the race. Preserve one stable user-facing cause.
    if (timedOut) throw timeoutError;
    throw error;
  } finally {
    if (timeout !== null) globalThis.clearTimeout(timeout);
  }
}

async function showUnavailable(title: string, message: string): Promise<void> {
  await showDialog({ title, message, buttonText: t('common.ok') });
}

/** An entry refused below the App build floor (forced update, train 9.0.14). */
function isAppUpdateRequired(error: unknown): error is ProRoomApiError {
  return error instanceof ProRoomApiError && error.code === APP_UPDATE_REQUIRED_CODE;
}

function isTerminalClaimFailure(error: unknown): boolean {
  return (
    error instanceof ProRoomApiError &&
    (TERMINAL_CLAIM_ERROR_CODES.has(error.code) || error.status === 404 || error.status === 410)
  );
}

function isClaimAccountRequired(error: unknown): boolean {
  return error instanceof ProRoomApiError && error.code === 'ACCOUNT_SESSION_REQUIRED';
}

function isClaimAccountConflict(error: unknown): boolean {
  return error instanceof ProRoomApiError && CLAIM_ACCOUNT_CONFLICT_ERROR_CODES.has(error.code);
}

function isClaimAccountCapacityFailure(error: unknown): boolean {
  return error instanceof ProRoomApiError && CLAIM_ACCOUNT_CAPACITY_ERROR_CODES.has(error.code);
}

function isTransientClaimFailure(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return (
    error instanceof ProRoomApiError &&
    (error.code === 'NETWORK_ERROR' ||
      error.status === 408 ||
      (error.status >= 500 && error.status <= 599))
  );
}

async function showNewClaimLinkGuidance(): Promise<void> {
  await showDialog({
    title: t('pro.claim_unavailable_title'),
    message: t('pro.new_link_message'),
    buttonText: t('common.ok'),
  });
}

async function showClaimAccountConflict(): Promise<void> {
  await showDialog({
    title: t('pro.claim_account_conflict_title'),
    message: t('pro.claim_account_conflict_message'),
    buttonText: t('common.ok'),
  });
}

async function showClaimAccountCapacityFailure(): Promise<void> {
  await showDialog({
    title: t('pro.claim_account_capacity_title'),
    message: t('pro.claim_account_capacity_message'),
    buttonText: t('common.ok'),
  });
}

async function showClaimRequestRejected(): Promise<void> {
  await showDialog({
    title: t('pro.claim_failed_title'),
    message: t('pro.claim_failed_message'),
    buttonText: t('common.ok'),
  });
}

async function requestClaimAccountLogin(options: {
  requiresExistingAccount: boolean;
}): Promise<boolean> {
  let popupWasBlocked = false;
  let chooseAnotherAccount = false;
  while (true) {
    const loginAttempt: {
      current: Promise<AccountLoginPopupOutcome> | null;
    } = { current: null };
    const popupOptions: AccountLoginPopupOptions = options.requiresExistingAccount
      ? {
          acceptIncompleteProfile: true,
          forceGoogleAccountChooser: chooseAnotherAccount,
        }
      : {};
    const showingExistingAccountGuidance = options.requiresExistingAccount && !popupWasBlocked;
    const result = await showDialog({
      title: t(
        showingExistingAccountGuidance
          ? 'pro.claim_existing_account_title'
          : 'pro.claim_login_title',
      ),
      message: t(
        popupWasBlocked
          ? 'pro.claim_popup_blocked_message'
          : showingExistingAccountGuidance
            ? 'pro.claim_existing_account_message'
            : 'pro.claim_login_message',
      ),
      buttonText: t(
        popupWasBlocked
          ? 'common.retry'
          : showingExistingAccountGuidance
            ? chooseAnotherAccount
              ? 'pro.claim_choose_account_button'
              : 'pro.claim_login_button'
            : 'pro.claim_login_button',
      ),
      secondaryText: t('common.cancel'),
      defaultFocus: 'primary',
      onPrimaryActivation: () => {
        loginAttempt.current = requestAccountLoginPopup(popupOptions);
      },
    });
    if (result.action !== 'ok') {
      if (showingExistingAccountGuidance) return false;
      await showUnavailable(t('pro.claim_login_title'), t('account.login_cancelled'));
      return false;
    }

    const outcome: AccountLoginPopupOutcome = await (loginAttempt.current ??
      Promise.resolve('error' as const));
    if (outcome === 'authenticated') return true;
    if (outcome === 'profile-incomplete' && options.requiresExistingAccount) {
      // Owner transfer and recovery are issued only for an already completed,
      // active account. A new/incomplete profile therefore proves that Google
      // returned a different identity. Keep the claim in this closure and let
      // the user reopen the account chooser without creating a nickname.
      chooseAnotherAccount = true;
      popupWasBlocked = false;
      continue;
    }
    if (outcome === 'blocked') {
      popupWasBlocked = true;
      continue;
    }
    await showUnavailable(
      t('pro.claim_login_title'),
      t(outcome === 'cancelled' ? 'account.login_cancelled' : 'account.login_failed'),
    );
    return false;
  }
}

async function runClaimProtectedOperation<T>(
  operation: () => Promise<T>,
  options: { requiresExistingAccount?: boolean; confirmedActivationAccount?: boolean } = {},
): Promise<{ ok: true; value: T } | { ok: false }> {
  let accountLoginCompleted = false;
  while (true) {
    try {
      return { ok: true, value: await operation() };
    } catch (error) {
      if (
        options.confirmedActivationAccount &&
        error instanceof ProRoomApiError &&
        (error.code === 'ACCOUNT_SESSION_CHANGED' || error.code === 'ACCOUNT_SESSION_REQUIRED')
      ) {
        // First activation must reconfirm identity before another claim attempt.
        throw error;
      }
      // The document-scoped ESM flight cannot be retried reliably. Its catch
      // already queued the single reload-required dialog; do not compete with
      // it using the claim retry surface. A refusal below the App build floor
      // is answered by the forced update dialog, not a claim dialog: the
      // claim is kept for its reload.
      if (isLazyFeatureLoadError(error) || isAppUpdateRequired(error)) throw error;

      // Expired, used, invalid, and already-consumed claims must never be
      // replayed. Keep their server details collapsed to one safe message.
      if (isTerminalClaimFailure(error)) {
        await showNewClaimLinkGuidance();
        return { ok: false };
      }

      if (isClaimAccountRequired(error)) {
        // A completed profile is required for the account assertion. Do not
        // spin forever if a supposedly completed login is still rejected.
        if (accountLoginCompleted) {
          await showUnavailable(t('pro.claim_login_title'), t('account.login_failed'));
          return { ok: false };
        }
        if (
          !(await requestClaimAccountLogin({
            requiresExistingAccount: options.requiresExistingAccount === true,
          }))
        ) {
          return { ok: false };
        }
        accountLoginCompleted = true;
        continue;
      }

      if (isClaimAccountConflict(error)) {
        await showClaimAccountConflict();
        return { ok: false };
      }

      if (isClaimAccountCapacityFailure(error)) {
        await showClaimAccountCapacityFailure();
        return { ok: false };
      }

      // 429 and unknown 4xx/409/423 responses are not safe to replay. Only a
      // transport exception, explicit timeout, or 5xx service failure offers
      // the one-time claim again.
      if (!isTransientClaimFailure(error)) {
        await showClaimRequestRejected();
        return { ok: false };
      }

      // A timeout or transport failure does not prove that the one-time
      // credential was consumed. Keep it only in this function closure while
      // the scrubbed setup screen offers an explicit retry.
      const result = await showDialog({
        title: t('pro.claim_retry_title'),
        message: t('pro.claim_retry_message'),
        buttonText: t('common.retry'),
        secondaryText: t('common.close'),
        defaultFocus: 'primary',
      });
      if (result.action === 'ok') continue;
      return { ok: false };
    }
  }
}

async function promptPin(options: {
  title: string;
  message: string;
  autocomplete: string;
  signal?: AbortSignal;
  buttonText?: string;
  /** The server's refusal of the last PIN, as the red line under the boxes. */
  initialError?: string;
}): Promise<string | null> {
  const result = await showDialog({
    title: options.title,
    message: options.message,
    inputField: {
      placeholder: t('dialog.room_password_placeholder'),
      maxLength: 8,
      inputMode: 'numeric',
      pattern: '[0-9]*',
      autocomplete: options.autocomplete,
      splitEvery: 4,
      separator: '-',
      validator: (value) =>
        normalizeProRoomPin(value) ? null : t('connect.room_password_invalid'),
      initialError: options.initialError,
    },
    buttonText: options.buttonText ?? t('common.ok'),
    secondaryText: t('common.cancel'),
    defaultFocus: 'primary',
    signal: options.signal,
  });
  return result.action === 'ok' ? normalizeProRoomPin(result.inputValue) : null;
}

function isMissingCookieSession(error: unknown): boolean {
  return (
    error instanceof ProRoomApiError && (error.status === 401 || error.code === 'SESSION_REQUIRED')
  );
}

function isActiveInAnotherTab(error: unknown): boolean {
  return error instanceof ProRoomApiError && error.code === 'PRESENCE_ACTIVE_ELSEWHERE';
}

function waitForActiveTabRelease(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ACTIVE_TAB_RELEASE_RETRY_DELAY_MS);
  });
}

/**
 * Authenticate and connect a reserved PRO room. UI orchestration remains here
 * while the runtime owns cookies, authority, heartbeats, and WebRTC topology.
 */
type ProRoomSetupEntryResult = boolean | 'reload-required';

export async function enterProRoomFromSetup(code: string): Promise<ProRoomSetupEntryResult> {
  if (!isProRoomCode(code)) throw new Error('INVALID_PRO_ROOM_CODE');
  // Consume and scrub every one-time credential before the first dynamic
  // import, network request, or dialog turn can yield back to the browser.
  const fragmentClaims = takeProRoomClaimsFromFragment();
  const activationClaimPresent =
    fragmentClaims.activationClaimPresent || !!fragmentClaims.activationClaimToken;
  const ownerRecoveryClaimPresent =
    fragmentClaims.ownerRecoveryClaimPresent || !!fragmentClaims.ownerRecoveryClaimToken;
  const ownerTransferClaimPresent =
    fragmentClaims.ownerTransferClaimPresent || !!fragmentClaims.ownerTransferClaimToken;
  const claimPurposeCount =
    Number(activationClaimPresent) +
    Number(ownerRecoveryClaimPresent) +
    Number(ownerTransferClaimPresent);
  const claimReloadGuard = claimPurposeCount > 0 ? capturePendingClaimReloadGuard() : null;
  let retainClaimForReload = false;

  try {
    // Reject damaged, duplicated, or mixed one-time credentials locally. They
    // must never encounter an outage retry dialog before their terminal result.
    if (
      claimPurposeCount > 1 ||
      (activationClaimPresent && !fragmentClaims.activationClaimToken) ||
      (ownerRecoveryClaimPresent && !fragmentClaims.ownerRecoveryClaimToken) ||
      (ownerTransferClaimPresent && !fragmentClaims.ownerTransferClaimToken)
    ) {
      await showNewClaimLinkGuidance();
      return false;
    }

    const ownerTransferRequestId = ownerTransferClaimPresent ? createProRoomIdempotencyKey() : null;
    const existingOwnerLoginPolicy = {
      // Recovery is also bound to the room's already linked owner account. Only
      // first activation may legitimately continue through profile creation.
      requiresExistingAccount: ownerTransferClaimPresent || ownerRecoveryClaimPresent,
    } as const;
    const hasClaimCredential = claimPurposeCount === 1;
    // Lazy-load the runtime after the setup/guest module graph has initialized;
    // the runtime bridges back into peer.ts and would otherwise form an eager
    // guest -> runtime -> peer -> guest evaluation cycle at app startup.
    const runtimeResult = hasClaimCredential
      ? await runClaimProtectedOperation(loadProRoomRuntime, existingOwnerLoginPolicy)
      : { ok: true as const, value: await loadProRoomRuntime() };
    if (!runtimeResult.ok) return false;
    const runtime = runtimeResult.value;
    const resumeExistingSession = async (options: { takeover?: boolean } = {}) => {
      const result = await runEntryOperation(
        (signal) => runtime.resumeProRoom(code, { ...options, signal }),
        { retryTransientFailures: 'entry' },
      );
      // A successful cookie-backed resume proves that no earlier PIN admission
      // remains outcome-unknown. Retaining its request id would let a later,
      // unrelated PIN entry replay stale admission state after the cookie expires.
      clearPendingSessionRequestId(code);
      clearProRoomRemovalAcknowledgement(code);
      return result;
    };
    // Consume this one-time route hint before any network turn. Only a marker
    // retained by this exact browsing context may silently reclaim its
    // pre-OAuth presence; a durable PWA-relaunch hint keeps the normal active-tab
    // confirmation boundary.
    const accountLoginReturn = consumeAccountLoginReturnForRoom(code);
    const returningFromSameTabLogin = accountLoginReturn?.allowSilentTakeover === true;
    const readBootstrap = () =>
      runEntryOperation((signal) => runtime.getProRoomBootstrap(code, signal), {
        retryTransientFailures: 'read',
      });
    const bootstrapResult = hasClaimCredential
      ? await runClaimProtectedOperation(readBootstrap, existingOwnerLoginPolicy)
      : { ok: true as const, value: await readBootstrap() };
    if (!bootstrapResult.ok) return false;
    const bootstrap = bootstrapResult.value;

    if (ownerTransferClaimPresent) {
      const ownerTransferClaimToken = fragmentClaims.ownerTransferClaimToken;
      if (!ownerTransferClaimToken || !ownerTransferRequestId) {
        await showNewClaimLinkGuidance();
        return false;
      }
      // Owner decision 2026-10-23: a transfer leaves the room without an
      // entry password, so the link asks for nothing, like recovery. The new
      // owner can turn a password on in room settings.
      // The App facade and room object replay this exact request id after an
      // uncertain prepare/commit response. Retrying a different operation first
      // could strand a completed transfer before its final cookies are released.
      const transfer = await runClaimProtectedOperation(async () => {
        await claimReloadGuard?.fenceOutcomeUnknownMutation();
        return runEntryOperation((signal) =>
          runtime.transferProRoomOwner(
            {
              code,
              claimToken: ownerTransferClaimToken,
              requestId: ownerTransferRequestId,
            },
            signal,
          ),
        );
      }, existingOwnerLoginPolicy);
      if (transfer.ok) clearPendingSessionRequestId(code);
      return transfer.ok;
    }

    if (ownerRecoveryClaimPresent) {
      // Recovery is meaningful only for the active incarnation that issued it.
      // Resolve recycled, suspended, or otherwise stale links locally instead
      // of turning a registry/account-assertion refusal into a retryable outage.
      if (bootstrap.status !== 'pin_required' && bootstrap.status !== 'open') {
        await showNewClaimLinkGuidance();
        return false;
      }
      const ownerRecoveryClaimToken = fragmentClaims.ownerRecoveryClaimToken!;
      let recoveryMayHaveCommitted = false;
      const recovery = await runClaimProtectedOperation(async () => {
        if (recoveryMayHaveCommitted) {
          try {
            return await resumeExistingSession();
          } catch (error) {
            if (!isMissingCookieSession(error)) throw error;
            recoveryMayHaveCommitted = false;
          }
        }
        try {
          await claimReloadGuard?.fenceOutcomeUnknownMutation();
          return await runEntryOperation((signal) =>
            runtime.recoverProRoomOwner(
              {
                code,
                claimToken: ownerRecoveryClaimToken,
              },
              signal,
            ),
          );
        } catch (error) {
          // Only an uncertain transport/service result may have committed while
          // losing its response. ACCOUNT_SESSION_REQUIRED must retry the actual
          // claim after login so an unrelated stale owner cookie cannot bypass
          // the account-link conflict check.
          recoveryMayHaveCommitted = isTransientClaimFailure(error);
          throw error;
        }
      }, existingOwnerLoginPolicy);
      if (recovery.ok) clearPendingSessionRequestId(code);
      return recovery.ok;
    }

    // Activation claims are meaningful only while the room still awaits its
    // first activation. A recycled or already-used link must not fall through
    // to cookie resume/PIN entry or generic suspended-room guidance.
    if (activationClaimPresent && bootstrap.status !== 'activation_required') {
      await showNewClaimLinkGuidance();
      return false;
    }

    if (bootstrap.status === 'suspended') {
      await showUnavailable(t('pro.suspended_title'), t('pro.suspended_message'));
      return false;
    }

    if (bootstrap.status === 'activation_required') {
      const activationClaimToken = fragmentClaims.activationClaimToken;
      if (!activationClaimToken) {
        if (fragmentClaims.activationClaimPresent) await showNewClaimLinkGuidance();
        else await showUnavailable(t('pro.not_ready_title'), t('pro.not_ready_message'));
        return false;
      }
      while (true) {
        const expectedAccountScope = await confirmProRoomActivationAccount();
        if (!expectedAccountScope) return false;
        const accountIntent = captureActivationAccountIntent(expectedAccountScope);
        try {
          let activationAttempts = 0;
          const activation = await runClaimProtectedOperation(
            async () => {
              if (!accountIntent.isCurrent())
                throw new ProRoomApiError('ACCOUNT_SESSION_CHANGED', 409);
              if (activationAttempts > 0) {
                const freshBootstrap = await readBootstrap();
                if (freshBootstrap.status === 'pin_required' || freshBootstrap.status === 'open') {
                  try {
                    return await resumeExistingSession();
                  } catch (error) {
                    if (isMissingCookieSession(error)) {
                      throw new ProRoomApiError('ACTIVATION_UNAVAILABLE', 409);
                    }
                    throw error;
                  }
                }
              }
              activationAttempts += 1;
              await claimReloadGuard?.fenceOutcomeUnknownMutation();
              if (!accountIntent.isCurrent())
                throw new ProRoomApiError('ACCOUNT_SESSION_CHANGED', 409);
              return runEntryOperation((signal) =>
                runtime.activateProRoom(
                  {
                    code,
                    claimToken: activationClaimToken,
                    expectedAccountScope,
                    ownerName: getState('network.myDeviceLabel') || 'Owner',
                  },
                  signal,
                ),
              );
            },
            { confirmedActivationAccount: true },
          );
          if (activation.ok) clearPendingSessionRequestId(code);
          return activation.ok;
        } catch (error) {
          if (
            error instanceof ProRoomApiError &&
            (error.code === 'ACCOUNT_SESSION_CHANGED' || error.code === 'ACCOUNT_SESSION_REQUIRED')
          )
            continue;
          throw error;
        } finally {
          accountIntent.dispose();
        }
      }
    }

    // A host-only HttpOnly cookie survives a reload. Try it before asking for
    // the 8-digit PIN again; only an authentication miss falls through.
    let resumeError: unknown;
    try {
      await resumeExistingSession();
      return true;
    } catch (error) {
      resumeError = error;
    }

    if (isActiveInAnotherTab(resumeError)) {
      if (returningFromSameTabLogin) {
        await resumeExistingSession({ takeover: true });
        announceProRoomTabTakeover(code);
        return true;
      }

      // A refresh/update can race the previous document's unload keepalive.
      // Retry once without takeover so a real sibling tab remains protected.
      await waitForActiveTabRelease();
      try {
        await resumeExistingSession();
        return true;
      } catch (error) {
        resumeError = error;
      }
    }

    if (isActiveInAnotherTab(resumeError)) {
      const result = await showDialog({
        title: t('pro.active_tab_title'),
        message: t('pro.active_tab_message'),
        buttonText: t('pro.use_this_tab'),
        secondaryText: t('common.cancel'),
        defaultFocus: 'secondary',
      });
      if (result.action !== 'ok') return false;
      await resumeExistingSession({ takeover: true });
      // The server is the source of truth. Broadcast only after it commits the
      // new incarnation so the previous tab can stop immediately instead of
      // waiting for its next signaling/heartbeat failure.
      announceProRoomTabTakeover(code);
      return true;
    }
    if (!isMissingCookieSession(resumeError)) throw resumeError;

    // The owner, an administrator, or a sibling device removed this cookie.
    // Explain it once per tab and go home instead of silently re-admitting
    // this browser to a public room. After that acknowledgement a deliberate
    // second open is an ordinary admission: the notice is never a ban.
    const sessionEndReason =
      resumeError instanceof ProRoomApiError ? resumeError.sessionEndReason : null;
    if (isProRoomRemovalReason(sessionEndReason) && !hasProRoomRemovalAcknowledgement(code)) {
      await showProRoomRemovalNotice(sessionEndReason);
      acknowledgeProRoomRemoval(code);
      clearPendingSessionRequestId(code);
      navigateHome(t('dialog.leaving_session'), { history: 'replace' });
      return false;
    }
    // After a "make everyone rejoin" PIN change, the first prompt says why.
    let firstPinMessageKey: Parameters<typeof t>[0] = isProRoomPinRemovalReason(sessionEndReason)
      ? proRoomPinRemovalPromptMessageKey(sessionEndReason)
      : 'pro.pin_message';

    let retry = false;
    // Probe server-verified ownership even if the independent account UI read
    // is still loading. Never replace an outcome-unknown PIN admission with
    // a different no-PIN request: retain its mode alongside its replay ID.
    let attemptWithoutPin = !hasPendingPinAdmission(code);
    // Keep one logical admission ID across an uncertain App/DO response. The
    // value is not a credential and sessionStorage is deliberately tab-scoped;
    // it survives a reload without letting another tab silently inherit the
    // pending admission. A definitive PIN result or successful cookie response
    // clears it below.
    while (true) {
      let pin: string | null | undefined;
      if (attemptWithoutPin) {
        pin = undefined;
      } else {
        // A refused PIN is a wrong value: the prompt keeps its own sentence
        // and the refusal is the red line under the boxes (owner decision
        // 2026-11-03).
        pin = await promptPin({
          title: t('pro.pin_title'),
          message: t(firstPinMessageKey),
          initialError: retry ? t('pro.pin_retry_message') : undefined,
          autocomplete: 'current-password',
        });
        firstPinMessageKey = 'pro.pin_message';
      }
      if (pin === null) {
        clearPendingSessionRequestId(code);
        return false;
      }
      const requestId = getOrCreatePendingSessionRequestId(code, pin !== undefined);
      try {
        // A retry replays this admission under the same request id.
        await runEntryOperation(
          (signal) =>
            runtime.joinProRoom(
              {
                code,
                ...(pin === undefined ? {} : { pin }),
                requestId,
              },
              signal,
            ),
          { retryTransientFailures: 'entry' },
        );
        clearPendingSessionRequestId(code);
        clearProRoomRemovalAcknowledgement(code);
        return true;
      } catch (error) {
        if (
          error instanceof ProRoomApiError &&
          (error.code === 'PIN_INVALID' || error.code === 'PIN_REQUIRED')
        ) {
          attemptWithoutPin = false;
          clearPendingSessionRequestId(code);
          retry = error.code === 'PIN_INVALID';
          continue;
        }
        // A canonical 4xx proves that this logical admission did not produce a
        // usable cookie. Do not poison later attempts with a requestId that will
        // deterministically replay the same conflict/fence. Transport failures,
        // local deadlines, invalid success responses, and 5xx responses retain
        // the ID because their mutation outcome is unknown.
        if (isDefinitiveSessionAdmissionError(error)) {
          clearPendingSessionRequestId(code);
        }
        throw error;
      }
    }
  } catch (error) {
    // Below the App build floor (forced update, train 9.0.14): the forced
    // update dialog answers it. A page holding a claim is already on /CODE and
    // reloads in place, the claim fence carrying the claim across; any other
    // returns to this room's start screen. When the machine declines (the loop
    // guard), the ordinary connection failure shows.
    const forcedUpdate =
      isAppUpdateRequired(error) &&
      requestForcedAppUpdate({
        minAppBuild: error.minAppBuild,
        admitted: false,
        returnCode: claimReloadGuard ? null : code,
      });
    if (isLazyFeatureLoadError(error) || forcedUpdate) {
      if (claimReloadGuard) {
        retainClaimForReload = true;
        claimReloadGuard.restoreAfterLazyFeatureFailure();
      }
      return 'reload-required';
    }
    throw error;
  } finally {
    if (!retainClaimForReload) claimReloadGuard?.release();
  }
}
