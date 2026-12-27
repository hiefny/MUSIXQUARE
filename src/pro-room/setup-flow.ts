import { getState } from '../core/state.ts';
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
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
import { isProRoomTransportFailure, isProRoomUnreachable, ProRoomApiError } from './api-error.ts';
import { takeProRoomClaimsFromFragment } from './claim-fragment.ts';
import { createProRoomIdempotencyKey } from './idempotency.ts';
import {
  captureActivationAccountIntent,
  confirmProRoomActivationAccount,
} from './activation-account.ts';
import { isProRoomCode, normalizeProRoomPin } from './room-code.ts';
import { reloadMissedProRoomRuntime } from './runtime-prefetch.ts';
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
import { getAccountSnapshot } from '../account/state.ts';
import {
  requestAccountLoginPopup,
  type AccountLoginPopupOutcome,
  type AccountLoginPopupOptions,
} from '../account/session.ts';

const PRO_ROOM_ENTRY_OPERATION_TIMEOUT_MS = 20_000;
// Automatic retry of a transient failure of the Start screen's bootstrap read
// (owner decision 2026-12-01): at most twice, each after a random 1 to 3 s,
// inside the read's own 20 s deadline, and only while the retried read still
// fits in it. A cookie resume and an admission are not retried (see
// PRO_ROOM_READ_RETRY_MIN_ATTEMPT_MS).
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
 * How much of the deadline a read retry must still have left to start, so the
 * deadline never cuts the read it starts: one request, answered within the
 * App's wait. A cookie resume or an admission is never retried. Its whole
 * entry is the entry request and, when its answer brought no ticket, the
 * ticket request, each answered within the App's wait, then the signaling socket's open, which the bridge allows up to
 * its SOCKET_OPEN_TIMEOUT_MS (15 s): 25 s in the worst case, more than the
 * 20 s deadline. A retry that the deadline cut after its presence entry
 * committed would send the fenced close and revoke the cookie session (the
 * next Start then asks for the PIN again).
 */
const PRO_ROOM_READ_RETRY_MIN_ATTEMPT_MS = PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS;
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

async function importProRoomRuntime(): Promise<ProRoomRuntimeModule> {
  await reloadMissedProRoomRuntime();
  return import('./runtime.ts');
}

function loadProRoomRuntime(): Promise<ProRoomRuntimeModule> {
  if (proRoomRuntimeFailed) {
    bus.emit('app:lazy-feature-load-failed', 'pro-room', proRoomRuntimeFailure);
  }
  proRoomRuntimeFlight ??= importProRoomRuntime().catch((error: unknown) => {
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

/** The PRO room Worker answered that no room has this code. */
export function isUnknownProRoomCode(error: unknown): boolean {
  return (
    error instanceof ProRoomApiError && error.status === 404 && error.code === 'ROOM_NOT_FOUND'
  );
}

/**
 * Describe a failed PRO join or cookie resume for the setup screen. A code no
 * room has gets the Standard-room sentence for it. A full room (the owner
 * always keeps one of the 100 places), the server's join throttle and a
 * maintenance window each have their own guidance; every other failure keeps
 * the generic connection message. The wait is shown in whole minutes, rounded up, so the
 * user never retries before the server's Retry-After has passed. Offline room
 * guidance: a failure that no server answered names the network when the
 * browser reports none as the failure is described, which is when the entry
 * failed. Nothing is checked before the entry.
 */
export function describeProRoomJoinFailure(error: unknown): string {
  if (isBrowserReportedOffline() && isProRoomTransportFailure(error)) {
    return t('error.network_issue');
  }
  if (isUnknownProRoomCode(error)) return t('error.peer_unavailable');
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
    if (error.code === 'SERVICE_MAINTENANCE') return t('error.service_maintenance');
  }
  return t('pro.connect_failed');
}

export function clearPendingSessionRequestIdsForTests(): void {
  pendingSessionRequestIds.clear();
  pendingPinAdmissions.clear();
}

/**
 * An entry failure that the network or a server may clear in a moment: a room
 * that could not be reached, or a PRO room Worker that could not read the
 * maintenance state, the room owner's account or the room registry in time.
 * Every answer about this entry itself (a PIN or password, a full room, another
 * open tab, an update requirement, a throttle, a maintenance window) is final
 * for this attempt.
 */
function isTransientEntryFailure(error: unknown): boolean {
  if (!(error instanceof ProRoomApiError)) return false;
  if (isProRoomUnreachable(error)) return true;
  return (
    error.status === 503 &&
    (error.code === 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE' ||
      error.code === 'ACCOUNT_AUTHORITY_UNAVAILABLE' ||
      error.code === 'PRO_ROOM_REGISTRY_UNAVAILABLE')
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
 * of it left than one read needs (PRO_ROOM_READ_RETRY_MIN_ATTEMPT_MS) is not
 * started, and the failure stands. Only the bootstrap read opts in: a cookie
 * resume and an admission are whole entries whose worst case does not fit the
 * deadline, and a one-time claim keeps its own retry dialog.
 */
async function runEntryOperation<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: { retryTransientFailures?: boolean } = {},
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
  const retryable = options.retryTransientFailures === true;
  const attempts = async (): Promise<T> => {
    for (let retries = 0; ; retries += 1) {
      try {
        return await operation(abort.signal);
      } catch (error) {
        if (
          !retryable ||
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
          elapsedMs + delayMs + PRO_ROOM_READ_RETRY_MIN_ATTEMPT_MS >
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

/**
 * A transfer turns the room password off, so the new owner hears that anyone
 * with the code can enter. It holds up nothing: the room opens behind it.
 */
function showTransferDone(): void {
  void showDialog({
    title: () => t('pro.transfer_done_title'),
    message: () => t('pro.transfer_done_message'),
    buttonText: () => t('common.ok'),
  }).catch((error) => log.warn('[PRO] The transfer notice failed', error));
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

function isSpentRecoveryRefusal(error: unknown): boolean {
  return (
    error instanceof ProRoomApiError &&
    (error.code === 'RECOVERY_INVALID' || error.code === 'RECOVERY_CLAIM_USED')
  );
}

function isClaimAccountRequired(error: unknown): boolean {
  return error instanceof ProRoomApiError && error.code === 'ACCOUNT_SESSION_REQUIRED';
}

function isClaimAccountConflict(error: unknown): boolean {
  return error instanceof ProRoomApiError && CLAIM_ACCOUNT_CONFLICT_ERROR_CODES.has(error.code);
}

function isClaimAccountCapacityFailure(error: unknown): error is ProRoomApiError {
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

export async function showNewClaimLinkGuidance(): Promise<void> {
  await showDialog({
    title: t('pro.claim_unavailable_title'),
    message: t('pro.new_link_message'),
    buttonText: t('common.ok'),
  });
}

async function showClaimAccountCapacityFailure(anotherAccountFits: boolean): Promise<void> {
  await showDialog({
    title: t('pro.claim_account_capacity_title'),
    message: t(
      anotherAccountFits
        ? 'pro.claim_account_capacity_message'
        : 'pro.claim_account_capacity_contact_message',
    ),
    buttonText: t('common.ok'),
  });
}

async function showClaimRequestRejected(message = t('pro.claim_failed_message')): Promise<void> {
  await showDialog({
    title: t('pro.claim_failed_title'),
    message,
    buttonText: t('common.ok'),
  });
}

async function requestClaimAccountLogin(options: {
  requiresExistingAccount: boolean;
  /** This browser is signed in, but not with the account of the link. */
  chooseAnotherAccount?: boolean;
}): Promise<boolean> {
  let popupWasBlocked = false;
  let chooseAnotherAccount = options.chooseAnotherAccount === true;
  let failedLogin: 'account.login_cancelled' | 'account.login_failed' | null = null;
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
    const message = t(
      popupWasBlocked
        ? 'pro.claim_popup_blocked_message'
        : showingExistingAccountGuidance
          ? 'pro.claim_existing_account_message'
          : 'pro.claim_login_message',
    );
    const result = await showDialog({
      title: t(
        showingExistingAccountGuidance
          ? 'pro.claim_existing_account_title'
          : 'pro.claim_login_title',
      ),
      message: failedLogin ? `${message}\n\n${t(failedLogin)}` : message,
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
    if (result.action !== 'ok') return false;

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
      failedLogin = null;
      continue;
    }
    // The link is still good after a closed or failed login window, so the same
    // prompt comes back and says what happened. Only its Cancel ends the flow.
    popupWasBlocked = outcome === 'blocked';
    failedLogin =
      outcome === 'blocked'
        ? null
        : outcome === 'cancelled'
          ? 'account.login_cancelled'
          : 'account.login_failed';
  }
}

async function runClaimProtectedOperation<T>(
  operation: () => Promise<T>,
  options: {
    requiresExistingAccount?: boolean;
    confirmedActivationAccount?: boolean;
    /** Whether the claim has done its part, so that no claim dialog applies any more. */
    isClaimSpent?: () => boolean;
  } = {},
): Promise<{ ok: true; value: T } | { ok: false }> {
  let accountLoginCompleted = false;
  while (true) {
    try {
      return { ok: true, value: await operation() };
    } catch (error) {
      // The room already belongs to this account. Only its connection failed,
      // so the setup screen says that and enters the ordinary way on a retry.
      if (options.isClaimSpent?.()) throw error;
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

      // Suspending a room ends the links issued before, also after it reopens.
      if (error instanceof ProRoomApiError && error.code === 'ROOM_SUSPENDED') {
        await showUnavailable(t('pro.suspended_title'), t('pro.suspended_link_message'));
        return { ok: false };
      }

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
        // The link is good, only the account is another one. An activation
        // confirms the chosen account anew, because its intent no longer holds.
        if (
          await requestClaimAccountLogin({
            requiresExistingAccount: true,
            chooseAnotherAccount: true,
          })
        ) {
          continue;
        }
        return { ok: false };
      }

      if (isClaimAccountCapacityFailure(error)) {
        // An activation link works with any account that has no PRO room yet.
        // Recovery and transfer links are bound to one account, and a full
        // member list belongs to the room, so another account does not help.
        await showClaimAccountCapacityFailure(
          !options.requiresExistingAccount && error.code === 'ACCOUNT_PRO_ROOM_LIMIT_REACHED',
        );
        return { ok: false };
      }

      if (
        !options.requiresExistingAccount &&
        error instanceof ProRoomApiError &&
        error.code === 'RATE_LIMITED'
      ) {
        // An activation link lives for a day and the throttle for an hour, so
        // the same link works again after the wait. A recovery or transfer
        // link has expired by then: those keep the message below.
        await showClaimRequestRejected(describeProRoomJoinFailure(error));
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
  message: string | (() => string);
  autocomplete: string;
  signal?: AbortSignal;
  buttonText?: string;
  /** The server's refusal of the last PIN, as the red line under the boxes. */
  initialError?: string;
  /** Opens the login popup inside the tap; the prompt then ends with `link`. */
  onOwnerLogin?: () => void;
  /** Re-reads the message while the prompt is open. */
  refreshOn?: (refresh: () => void) => () => void;
}): Promise<{ action: string; pin: string | null }> {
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
    refreshOn: options.refreshOn,
    ...(options.onOwnerLogin
      ? { linkText: t('pro.pin_owner_login'), onLinkActivation: options.onOwnerLogin }
      : {}),
  });
  return {
    action: result.action,
    pin: result.action === 'ok' ? normalizeProRoomPin(result.inputValue) : null,
  };
}

function isMissingCookieSession(error: unknown): boolean {
  return (
    error instanceof ProRoomApiError && (error.status === 401 || error.code === 'SESSION_REQUIRED')
  );
}

function isActiveInAnotherTab(error: unknown): boolean {
  return error instanceof ProRoomApiError && error.code === 'PRESENCE_ACTIVE_ELSEWHERE';
}

function isRoomFull(error: unknown): boolean {
  return error instanceof ProRoomApiError && error.code === 'ROOM_FULL';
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
  let claimSpent = false;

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
    const isClaimSpent = () => claimSpent;
    const spendClaim = () => {
      claimSpent = true;
      clearPendingSessionRequestId(code);
    };
    // Lazy-load the runtime after the setup/guest module graph has initialized;
    // the runtime bridges back into peer.ts and would otherwise form an eager
    // guest -> runtime -> peer -> guest evaluation cycle at app startup.
    const runtimeResult = hasClaimCredential
      ? await runClaimProtectedOperation(loadProRoomRuntime, existingOwnerLoginPolicy)
      : { ok: true as const, value: await loadProRoomRuntime() };
    if (!runtimeResult.ok) return false;
    const runtime = runtimeResult.value;
    const resumeExistingSession = async (options: { takeover?: boolean } = {}) => {
      const result = await runEntryOperation((signal) =>
        runtime.resumeProRoom(code, { ...options, signal }),
      );
      // A successful cookie-backed resume proves that no earlier PIN admission
      // remains outcome-unknown. Retaining its request id would let a later,
      // unrelated PIN entry replay stale admission state after the cookie expires.
      clearPendingSessionRequestId(code);
      clearProRoomRemovalAcknowledgement(code);
      return result;
    };
    const admit = async (pin: string | undefined): Promise<void> => {
      const enter = () => {
        const requestId = getOrCreatePendingSessionRequestId(code, pin !== undefined);
        return runEntryOperation((signal) =>
          runtime.joinProRoom({ code, ...(pin === undefined ? {} : { pin }), requestId }, signal),
        );
      };
      try {
        await enter();
      } catch (error) {
        // The room no longer has the session that this ID created. That is so
        // after an entry whose connection failed, because the App then closes
        // the session itself. Nothing is left to replay, so the same entry
        // goes on as a new admission.
        if (
          !(error instanceof ProRoomApiError) ||
          error.code !== 'SESSION_REPLAY_UNAVAILABLE' ||
          error.status !== 409
        )
          throw error;
        clearPendingSessionRequestId(code);
        await enter();
      }
      clearPendingSessionRequestId(code);
      clearProRoomRemovalAcknowledgement(code);
    };
    // Consume this one-time route hint before any network turn. Only a marker
    // retained by this exact browsing context may silently reclaim its
    // pre-OAuth presence; a durable PWA-relaunch hint keeps the normal active-tab
    // confirmation boundary.
    const accountLoginReturn = consumeAccountLoginReturnForRoom(code);
    const returningFromSameTabLogin = accountLoginReturn?.allowSilentTakeover === true;
    const readBootstrap = () =>
      runEntryOperation((signal) => runtime.getProRoomBootstrap(code, signal), {
        retryTransientFailures: true,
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
      let passwordOff = false;
      try {
        const transfer = await runClaimProtectedOperation(
          async () => {
            await claimReloadGuard?.fenceOutcomeUnknownMutation();
            return runEntryOperation((signal) =>
              runtime.transferProRoomOwner(
                {
                  code,
                  claimToken: ownerTransferClaimToken,
                  requestId: ownerTransferRequestId,
                },
                signal,
                (snapshot) => {
                  spendClaim();
                  passwordOff = snapshot.passwordRequired === false;
                },
              ),
            );
          },
          { ...existingOwnerLoginPolicy, isClaimSpent },
        );
        return transfer.ok;
      } finally {
        // Also when only the connection failed: the retry is an ordinary entry
        // that no longer knows about the transfer.
        if (passwordOff) showTransferDone();
      }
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
      let recoveryAnswerWasLost = false;
      const recovery = await runClaimProtectedOperation(
        async () => {
          if (recoveryMayHaveCommitted) {
            try {
              return await resumeExistingSession();
            } catch (error) {
              if (!isMissingCookieSession(error)) {
                // The room was reached with a session and only the entry
                // failed. That asks for another try, not for a new link.
                if (!isTransientClaimFailure(error)) spendClaim();
                throw error;
              }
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
                spendClaim,
              ),
            );
          } catch (error) {
            // Only an uncertain transport/service result may have committed while
            // losing its response. ACCOUNT_SESSION_REQUIRED must retry the actual
            // claim after login so an unrelated stale owner cookie cannot bypass
            // the account-link conflict check.
            recoveryMayHaveCommitted = isTransientClaimFailure(error);
            // Such a claim that is refused as used or outdated now has most
            // likely recovered the room. The linked owner account enters by
            // itself either way, so no new link is needed.
            if (recoveryAnswerWasLost && isSpentRecoveryRefusal(error)) spendClaim();
            recoveryAnswerWasLost ||= recoveryMayHaveCommitted;
            throw error;
          }
        },
        { ...existingOwnerLoginPolicy, isClaimSpent },
      );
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
                  // The room was activated although the answer was lost. The
                  // claim cannot be used again, but the account behind it
                  // enters by itself, so a resume that fails here (no session
                  // in this browser, no connection) needs no new link.
                  spendClaim();
                  return await resumeExistingSession();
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
                  spendClaim,
                ),
              );
            },
            { confirmedActivationAccount: true, isClaimSpent },
          );
          return activation.ok;
        } catch (error) {
          if (
            !claimSpent &&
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

    // The other tab can leave the room, or be removed from it, before this one
    // takes over. That ends the session both share, so a failed takeover goes
    // on below like any other failed resume.
    const takeOverActiveTab = async (): Promise<boolean> => {
      try {
        await resumeExistingSession({ takeover: true });
      } catch (error) {
        resumeError = error;
        return false;
      }
      // The server is the source of truth. Broadcast only after it commits the
      // new incarnation so the previous tab can stop immediately instead of
      // waiting for its next signaling/heartbeat failure.
      announceProRoomTabTakeover(code);
      return true;
    };

    if (isActiveInAnotherTab(resumeError)) {
      if (returningFromSameTabLogin) {
        if (await takeOverActiveTab()) return true;
      } else {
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
      if (await takeOverActiveTab()) return true;
    }
    if (isRoomFull(resumeError) && getAccountSnapshot().status !== 'anonymous') {
      // A session kept from an earlier visit is a participant's until the
      // account behind it is proven again, so even the owner's is refused here
      // while the owner's place is free. An admission proves the account.
      // Everyone else is refused there too and still reads that the room is full.
      if (hasPendingPinAdmission(code)) clearPendingSessionRequestId(code);
      try {
        await admit(undefined);
        return true;
      } catch (error) {
        if (!isDefinitiveSessionAdmissionError(error)) throw error;
        clearPendingSessionRequestId(code);
      }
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
    // The room owner enters without the PIN, so the prompt offers the login.
    // What came of the last one is said above the boxes. The login window can
    // stay open for as long as the person likes (a phone opens it as a tab), so
    // nothing waits for it: the prompt comes back at once, and only a finished
    // login ends it. A PIN or Cancel in the meantime wins.
    let ownerLoginNotice: Parameters<typeof t>[0] | null = null;
    let ownerLoginDone = new AbortController();
    let refreshPinPrompt: (() => void) | null = null;
    let enteringAfterOwnerLogin = false;
    const openOwnerLogin = () => {
      const done = ownerLoginDone;
      const settle = (outcome: AccountLoginPopupOutcome) => {
        if (outcome === 'authenticated' || outcome === 'profile-incomplete') {
          done.abort();
          return;
        }
        ownerLoginNotice =
          outcome === 'blocked'
            ? 'pro.claim_popup_blocked_message'
            : outcome === 'cancelled'
              ? 'account.login_cancelled'
              : 'account.login_failed';
        refreshPinPrompt?.();
      };
      ownerLoginNotice = null;
      // This browser may hold another account, so Google always asks which. The
      // room judges an account without a nickname too, so that no nickname
      // dialog waits behind the prompt.
      requestAccountLoginPopup({
        forceGoogleAccountChooser: true,
        acceptIncompleteProfile: true,
      }).then(settle, () => settle('error'));
    };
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
        const messageKey = firstPinMessageKey;
        const prompt = await promptPin({
          title: t('pro.pin_title'),
          message: () =>
            ownerLoginNotice ? `${t(messageKey)}\n\n${t(ownerLoginNotice)}` : t(messageKey),
          initialError: retry ? t('pro.pin_retry_message') : undefined,
          autocomplete: 'current-password',
          signal: ownerLoginDone.signal,
          onOwnerLogin: openOwnerLogin,
          refreshOn: (refresh) => {
            refreshPinPrompt = refresh;
            return () => {
              refreshPinPrompt = null;
            };
          },
        });
        if (prompt.action === 'link') {
          retry = false;
          continue;
        }
        firstPinMessageKey = 'pro.pin_message';
        ownerLoginNotice = null;
        if (prompt.action === 'superseded') {
          // A request without a PIN must not reuse the ID of a PIN admission.
          clearPendingSessionRequestId(code);
          ownerLoginDone = new AbortController();
          attemptWithoutPin = true;
          enteringAfterOwnerLogin = true;
          continue;
        }
        pin = prompt.pin;
      }
      if (pin === null) {
        clearPendingSessionRequestId(code);
        return false;
      }
      try {
        await admit(pin);
        return true;
      } catch (error) {
        if (
          error instanceof ProRoomApiError &&
          (error.code === 'PIN_INVALID' || error.code === 'PIN_REQUIRED')
        ) {
          attemptWithoutPin = false;
          clearPendingSessionRequestId(code);
          retry = error.code === 'PIN_INVALID';
          if (enteringAfterOwnerLogin) ownerLoginNotice = 'pro.pin_owner_login_other_account';
          enteringAfterOwnerLogin = false;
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
        returnCode: claimReloadGuard && !claimSpent ? null : code,
      });
    if (isLazyFeatureLoadError(error) || forcedUpdate) {
      if (claimReloadGuard && !claimSpent) {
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
