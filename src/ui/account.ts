/** Optional Google account UI. Authentication never gates room playback. */

import { accountStorage } from '../account/account-storage.ts';
import { bus, createBusScope } from '../core/events.ts';
import {
  ACCOUNT_REQUEST_TIMEOUT_MS,
  buildGoogleLoginUrl,
  AccountApiError,
  getAccountStats,
  type AccountSessionResponse,
  type AccountStats,
} from '../account/api.ts';
import { flushAccountActivityStatsForRead } from '../account/activity-stats-port.ts';
import type { AccountAuthOutcome } from '../account/account-sync-protocol.ts';
import {
  getAccountStatsScope,
  getAccountSnapshot,
  isAccountAuthenticated,
  subscribeAccount,
  type AccountSnapshot,
} from '../account/state.ts';
import {
  noteAccountSessionRefused,
  removeAccount,
  reconcileAccountLoginSession,
  refreshAfterUserReturns,
  reconcileAccountLoginResult,
  retryAccountSessionRefresh,
  setAccountLoginPopupHandler,
  signOutAccount,
  startAccountSessionRefresh,
  subscribeAccountAuthResults,
  type AccountAuthResult,
  type AccountLoginPopupOptions,
  type AccountLoginPopupOutcome,
} from '../account/session.ts';
import {
  accountNicknameMutationErrorMessage,
  ACCOUNT_NICKNAME_MAX_CODE_POINTS,
  normalizeAccountNickname,
  updateCurrentAccountNickname,
  validateAccountNickname,
} from '../account/nickname.ts';
import {
  clearAccountLoginReturn,
  rememberAccountLoginReturn,
  restoreAccountLoginReturnPath,
  sanitizeAccountLoginReturnPath,
} from '../account/login-return.ts';
import { claimUnloadExemption } from '../core/page-lifecycle.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { getResolvedLanguage, t } from '../i18n/index.ts';
import { getRoomContext } from '../rooms/authority.ts';
import { showDialog } from './dialog.ts';
import {
  getFocusableWithin,
  onWindowBack,
  syncOverlayState,
  trackClosingCssTransition,
  wrapFocusWithin,
} from './dom.ts';
import { showToast } from './toast.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';

const _busScope = createBusScope();
const ACCOUNT_COMPLETION_PATH = '/account-complete.html';
const ACCOUNT_SAME_TAB_WELCOME_INTENT_TTL_MS = 10 * 60 * 1000;
const ACCOUNT_LOGIN_POPUP_POLL_MS = 250;
const ACCOUNT_STATS_PLACEHOLDER = '-';
const ACCOUNT_STATS_COUNT_UP_DURATION_MS = 1_200;
type AccountNicknameChangeOutcome = 'completed' | 'cancelled' | 'error';
type CompletedAccount = NonNullable<AccountSnapshot['account']>;
type AccountStatsOwner = string;
type AccountStatValueElements = {
  sessionCount: HTMLElement | null;
  listeningTime: HTMLElement | null;
  trackCount: HTMLElement | null;
};

function createAccountClientId(): string {
  try {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // Fall through to a non-authoritative UI correlation token.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

const ACCOUNT_CLIENT_ID = createAccountClientId();

let _unsubscribeAccount: (() => void) | null = null;
let _previousFocus: HTMLElement | null = null;
/** The open login asks for a nickname change, which only an account can make. */
let _loginForNickname = false;
let _finishAccountDialogClose: (() => void) | null = null;
let _profilePromptShownScope: string | null | undefined;
let _profilePromptActive: ReturnType<typeof captureAccountMutationIntent> | null = null;
let _profilePromptOperation: Promise<AccountNicknameChangeOutcome> | null = null;
// Log out and account deletion hold the whole dialog until they settle.
let _accountActionPending = false;
// A sign-in Retry is only a session read: it holds its own button, never
// the dialog's Close.
let _accountRetryPending = false;
/**
 * From a log out, or an account that has no nickname, until the dialog has
 * faded: it leaves with the view it showed.
 */
let _accountViewLeaving = false;
let _accountLoginPopup: Window | null = null;
let _accountLoginPopupMonitor: ReturnType<typeof setInterval> | null = null;
let _accountLoginPopupAttempt: {
  popup: Window | null;
  popupClosed: boolean;
  acceptIncompleteProfile: boolean;
  waitsForPopupReconciliation: boolean;
  reconciliationStarted: boolean;
  successReconciliation: Promise<AccountSessionResponse> | null;
  promise: Promise<AccountLoginPopupOutcome>;
  resolve: (outcome: AccountLoginPopupOutcome) => void;
  unsubscribe: () => void;
} | null = null;
let _accountLoginNavigationGuard: ReturnType<typeof setTimeout> | null = null;
let _unsubscribeAccountAuthResults: (() => void) | null = null;
/** The same-tab login's own unload-exemption claim (C6-7). */
let _accountLoginUnloadExemption: (() => void) | null = null;
let _profilePromptVisibilityBound = false;
let _accountStats: AccountStats | null = null;
let _accountStatsOwner: AccountStatsOwner | null = null;
let _accountStatsLoading = false;
let _accountStatsRequestId = 0;
let _accountStatsDialogEpoch = 0;
let _accountStatsAnimatedDialogEpoch: number | null = null;
let _accountStatsAnimationFrame: number | null = null;
let _accountStatsAnimationOwner: AccountStatsOwner | null = null;
let _accountStatsAnimationEpoch: number | null = null;
let _accountStatsAnimationTarget: AccountStats | null = null;
let _accountStatsReducedMotionQuery: MediaQueryList | null = null;
let _accountStatsNumberFormatterLocale: string | null = null;
let _accountStatsNumberFormatter: Intl.NumberFormat | null = null;
const _handledAccountResultIds = new Set<string>();
let _pendingWelcomeAccountResultId: string | null = null;

function armSameTabWelcomeIntent(): void {
  try {
    window.sessionStorage.setItem(
      accountStorage.welcomeIntent,
      JSON.stringify({ createdAt: Date.now() }),
    );
  } catch {
    // The login itself must remain available when session storage is blocked.
  }
}

function clearSameTabWelcomeIntent(): void {
  try {
    window.sessionStorage.removeItem(accountStorage.welcomeIntent);
  } catch {
    // Nothing else relies on this optional UI correlation hint.
  }
}

function consumeSameTabWelcomeIntent(): boolean {
  let createdAt: unknown = null;
  try {
    const raw = window.sessionStorage.getItem(accountStorage.welcomeIntent);
    window.sessionStorage.removeItem(accountStorage.welcomeIntent);
    if (raw) createdAt = (JSON.parse(raw) as { createdAt?: unknown }).createdAt;
  } catch {
    clearSameTabWelcomeIntent();
    return false;
  }
  return (
    typeof createdAt === 'number' &&
    Number.isFinite(createdAt) &&
    createdAt <= Date.now() &&
    Date.now() - createdAt <= ACCOUNT_SAME_TAB_WELCOME_INTENT_TTL_MS
  );
}

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function getCompletedAccount(snapshot: Readonly<AccountSnapshot>): CompletedAccount | null {
  return snapshot.status === 'authenticated' && snapshot.account?.profileComplete === true
    ? snapshot.account
    : null;
}

/** Signed in, but without a nickname yet: only the nickname window serves this account. */
function lacksNickname(snapshot: Readonly<AccountSnapshot>): boolean {
  return snapshot.status === 'authenticated' && snapshot.account?.profileComplete === false;
}

function getAccountStatsOwner(snapshot: Readonly<AccountSnapshot>): AccountStatsOwner | null {
  if (!getCompletedAccount(snapshot)) return null;

  const statsScope = getAccountStatsScope();
  return statsScope;
}

function focusWithoutScroll(element: HTMLElement | null): void {
  try {
    element?.focus({ preventScroll: true });
  } catch {
    element?.focus();
  }
}

function formatAccountStatNumber(value: number): string {
  const locale = document.documentElement.lang || getResolvedLanguage();
  if (_accountStatsNumberFormatterLocale !== locale) {
    _accountStatsNumberFormatterLocale = locale;
    try {
      // Persian, Bengali and Marathi have digits of their own; the app writes 1, 2, 3 everywhere.
      _accountStatsNumberFormatter = new Intl.NumberFormat(locale, { numberingSystem: 'latn' });
    } catch {
      _accountStatsNumberFormatter = null;
    }
  }
  return _accountStatsNumberFormatter?.format(value) ?? String(value);
}

function formatAccountListeningTime(
  listeningSeconds: number,
  unitReferenceSeconds = listeningSeconds,
): string {
  if (unitReferenceSeconds < 60) {
    return t('account.stats_seconds_value', {
      seconds: formatAccountStatNumber(listeningSeconds),
    });
  }

  const totalMinutes = Math.floor(listeningSeconds / 60);
  if (unitReferenceSeconds < 60 * 60) {
    return t('account.stats_minutes_value', {
      minutes: formatAccountStatNumber(totalMinutes),
    });
  }

  return t('account.stats_hours_minutes_value', {
    hours: formatAccountStatNumber(Math.floor(totalMinutes / 60)),
    minutes: formatAccountStatNumber(totalMinutes % 60),
  });
}

function renderAccountStatValues(
  elements: AccountStatValueElements,
  stats: Readonly<AccountStats>,
  listeningTimeUnitReference = stats.listeningSeconds,
): void {
  if (elements.sessionCount) {
    elements.sessionCount.textContent = t('account.stats_count_value', {
      count: formatAccountStatNumber(stats.sessionCount),
    });
  }
  if (elements.listeningTime) {
    elements.listeningTime.textContent = formatAccountListeningTime(
      stats.listeningSeconds,
      listeningTimeUnitReference,
    );
  }
  if (elements.trackCount) {
    elements.trackCount.textContent = t('account.stats_count_value', {
      count: formatAccountStatNumber(stats.trackCount),
    });
  }
}

function renderAccountStatPlaceholders(elements: AccountStatValueElements): void {
  if (elements.sessionCount) elements.sessionCount.textContent = ACCOUNT_STATS_PLACEHOLDER;
  if (elements.listeningTime) elements.listeningTime.textContent = ACCOUNT_STATS_PLACEHOLDER;
  if (elements.trackCount) elements.trackCount.textContent = ACCOUNT_STATS_PLACEHOLDER;
}

function resetAccountStatsAnimation(): void {
  if (_accountStatsAnimationFrame !== null && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(_accountStatsAnimationFrame);
  }
  _accountStatsAnimationFrame = null;
  _accountStatsAnimationOwner = null;
  _accountStatsAnimationEpoch = null;
  _accountStatsAnimationTarget = null;
}

function supportsAccountStatsAnimation(): boolean {
  if (
    typeof window.requestAnimationFrame !== 'function' ||
    typeof window.cancelAnimationFrame !== 'function'
  ) {
    return false;
  }
  try {
    _accountStatsReducedMotionQuery ??=
      window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    return _accountStatsReducedMotionQuery?.matches !== true;
  } catch {
    return true;
  }
}

function animateAccountStatValues(
  owner: AccountStatsOwner,
  target: Readonly<AccountStats>,
  elements: AccountStatValueElements,
  statsContainer: HTMLElement,
): boolean {
  if (_accountStatsAnimationFrame !== null) {
    if (
      _accountStatsAnimationOwner === owner &&
      _accountStatsAnimationEpoch === _accountStatsDialogEpoch
    ) {
      // A refreshed aggregate belongs to the same visible opening. Let the
      // already-running curve pursue its latest target instead of replaying 0.
      _accountStatsAnimationTarget = { ...target };
      return true;
    }
    resetAccountStatsAnimation();
  }

  if (_accountStatsAnimatedDialogEpoch === _accountStatsDialogEpoch) return false;

  const animationEpoch = _accountStatsDialogEpoch;
  _accountStatsAnimatedDialogEpoch = animationEpoch;
  _accountStatsAnimationOwner = owner;
  _accountStatsAnimationEpoch = animationEpoch;
  _accountStatsAnimationTarget = { ...target };
  statsContainer.setAttribute('aria-busy', 'true');
  renderAccountStatValues(
    elements,
    {
      sessionCount: 0,
      listeningSeconds: 0,
      trackCount: 0,
    },
    target.listeningSeconds,
  );

  let startedAt: number | null = null;
  const step = (now: number): void => {
    const currentTarget = _accountStatsAnimationTarget;
    if (
      _accountStatsAnimationOwner !== owner ||
      _accountStatsAnimationEpoch !== animationEpoch ||
      _accountStatsDialogEpoch !== animationEpoch ||
      !currentTarget ||
      !byId<HTMLElement>('account-dialog-overlay')?.classList.contains('show')
    ) {
      return;
    }
    if (_accountStatsReducedMotionQuery?.matches === true) {
      _accountStatsAnimationFrame = null;
      renderAccountStatValues(elements, currentTarget);
      statsContainer.setAttribute(
        'aria-busy',
        String(_accountStatsOwner === owner && _accountStatsLoading),
      );
      return;
    }

    startedAt ??= now;
    const progress = Math.min(
      1,
      Math.max(0, (now - startedAt) / ACCOUNT_STATS_COUNT_UP_DURATION_MS),
    );
    // A quadratic ease-out keeps the opening responsive while letting the
    // values decelerate naturally, without holding back a forced final tick.
    const easedProgress = 1 - Math.pow(1 - progress, 2);
    renderAccountStatValues(
      elements,
      {
        sessionCount: Math.round(currentTarget.sessionCount * easedProgress),
        listeningSeconds: Math.round(currentTarget.listeningSeconds * easedProgress),
        trackCount: Math.round(currentTarget.trackCount * easedProgress),
      },
      currentTarget.listeningSeconds,
    );

    if (progress < 1) {
      _accountStatsAnimationFrame = window.requestAnimationFrame(step);
      return;
    }

    _accountStatsAnimationFrame = null;
    renderAccountStatValues(elements, currentTarget);
    statsContainer.setAttribute(
      'aria-busy',
      String(_accountStatsOwner === owner && _accountStatsLoading),
    );
  };

  try {
    _accountStatsAnimationFrame = window.requestAnimationFrame(step);
    return true;
  } catch {
    resetAccountStatsAnimation();
    return false;
  }
}

function renderAccountStats(snapshot: Readonly<AccountSnapshot>): void {
  const stats = byId<HTMLElement>('account-dialog-stats');
  if (!stats) return;

  const completedAccount = getCompletedAccount(snapshot);
  const statsOwner = getAccountStatsOwner(snapshot);
  stats.hidden = completedAccount === null;
  const loadingCurrentStats =
    statsOwner !== null && _accountStatsOwner === statsOwner && _accountStatsLoading;

  const sessionsLabel = byId<HTMLElement>('account-stats-sessions-label');
  const listeningLabel = byId<HTMLElement>('account-stats-listening-label');
  const tracksLabel = byId<HTMLElement>('account-stats-tracks-label');
  if (sessionsLabel) sessionsLabel.textContent = t('account.stats_sessions_label');
  if (listeningLabel) listeningLabel.textContent = t('account.stats_listening_label');
  if (tracksLabel) tracksLabel.textContent = t('account.stats_tracks_label');

  const currentStats =
    statsOwner !== null && _accountStatsOwner === statsOwner ? _accountStats : null;
  const valueElements: AccountStatValueElements = {
    sessionCount: byId<HTMLElement>('account-stats-session-count'),
    listeningTime: byId<HTMLElement>('account-stats-listening-time'),
    trackCount: byId<HTMLElement>('account-stats-track-count'),
  };
  if (!currentStats) {
    resetAccountStatsAnimation();
    renderAccountStatPlaceholders(valueElements);
    stats.setAttribute('aria-busy', String(loadingCurrentStats));
    return;
  }

  const dialogShown =
    byId<HTMLElement>('account-dialog-overlay')?.classList.contains('show') === true;
  if (dialogShown && statsOwner && supportsAccountStatsAnimation()) {
    if (animateAccountStatValues(statsOwner, currentStats, valueElements, stats)) return;
  } else {
    resetAccountStatsAnimation();
  }

  renderAccountStatValues(valueElements, currentStats);
  stats.setAttribute('aria-busy', String(loadingCurrentStats));
}

async function loadAccountStats(owner: AccountStatsOwner, requestId: number): Promise<void> {
  let stats: AccountStats | null = null;
  try {
    const flushResult = await flushAccountActivityStatsForRead();
    if (flushResult.status === 'updated') {
      stats = flushResult.stats;
    } else if (flushResult.status === 'idle') {
      stats = await getAccountStats(owner);
    }
  } catch (error) {
    if (
      error instanceof AccountApiError &&
      error.code === 'ACCOUNT_STATS_SCOPE_MISMATCH' &&
      requestId === _accountStatsRequestId &&
      getAccountStatsOwner(getAccountSnapshot()) === owner
    ) {
      startAccountSessionRefresh();
    } else {
      refreshChangedAccountSession(error);
    }
    // Account statistics are optional and never gate account or playback UI.
  }

  if (
    requestId !== _accountStatsRequestId ||
    getAccountStatsOwner(getAccountSnapshot()) !== owner ||
    !byId<HTMLElement>('account-dialog-overlay')?.classList.contains('show')
  ) {
    return;
  }

  if (stats) {
    _accountStats = stats;
  }
  _accountStatsLoading = false;
  renderAccountStats(getAccountSnapshot());
}

function beginAccountStatsLoad(owner: AccountStatsOwner): void {
  const requestId = ++_accountStatsRequestId;
  if (_accountStatsOwner !== owner) _accountStats = null;
  _accountStatsOwner = owner;
  _accountStatsLoading = true;
  renderAccountStats(getAccountSnapshot());
  loadAccountStats(owner, requestId).catch((error) => {
    log.warn('[Account] Statistics load escaped its request boundary', error);
  });
}

function setPending(pending: boolean): void {
  _accountActionPending = pending;
  const dialog = byId<HTMLElement>('account-dialog');
  if (dialog) dialog.setAttribute('aria-busy', String(pending));
  for (const button of document.querySelectorAll<HTMLElement>(
    '#account-dialog button, #account-dialog .account-google-button',
  )) {
    if (button instanceof HTMLButtonElement) {
      button.disabled = pending || button.dataset.accountStateDisabled === 'true';
    } else button.setAttribute('aria-disabled', String(pending));
  }
  const overlay = byId<HTMLElement>('account-dialog-overlay');
  if (pending && overlay?.classList.contains('show')) focusWithoutScroll(dialog);
}

function handleAccountAuthOutcome(
  outcome: AccountAuthOutcome,
  id: string,
  welcomeEligible = true,
): void {
  if (_handledAccountResultIds.has(id)) return;
  _handledAccountResultIds.add(id);
  if (_handledAccountResultIds.size > 16) {
    const oldest = _handledAccountResultIds.values().next().value;
    if (typeof oldest === 'string') _handledAccountResultIds.delete(oldest);
  }
  if (outcome === 'success') {
    // This is only a per-tab correlation intent. The authoritative account
    // identity still comes from the session lifecycle's post-completion read.
    // In particular, never start a competing read or settle a protected popup
    // from the marker itself.
    // The ordinary Account Center popup has completed; disarm its close poll
    // now so auto-close cannot launch a second session GET. A protected popup
    // attempt deliberately keeps its close/reconciliation boundary.
    if (!_accountLoginPopupAttempt) {
      _accountLoginPopup = null;
      stopAccountLoginPopupMonitor();
    }
    _pendingWelcomeAccountResultId = welcomeEligible ? id : null;
    const reconciliation = reconcileAccountLoginResult(id);
    if (!reconciliation) {
      if (_pendingWelcomeAccountResultId === id) _pendingWelcomeAccountResultId = null;
      return;
    }
    const popupAttempt = _accountLoginPopupAttempt;
    if (popupAttempt && !popupAttempt.waitsForPopupReconciliation) {
      // A protected non-force popup normally settles from this exact
      // post-completion read. If the completion page auto-closes first, let the
      // close monitor reuse the same authority result instead of starting a
      // generic refresh that would advance the session generation and fence it.
      popupAttempt.successReconciliation = reconciliation;
    }
    // A same-tab marker without a live one-shot intent still reconciles the
    // HttpOnly session, but cannot produce a welcome from a crafted/stale URL.
    if (!welcomeEligible) {
      void reconciliation.catch(() => undefined);
      return;
    }
    void reconciliation.then(
      (response) => {
        if (_pendingWelcomeAccountResultId !== id) return;
        _pendingWelcomeAccountResultId = null;
        if (response.authenticated && response.account?.profileComplete === true) {
          // Signing in can end administrator rights, and that notice stays.
          showToast(t('account.welcome_back', { name: response.account.nickname }), {
            givesWay: true,
          });
        }
      },
      () => {
        if (_pendingWelcomeAccountResultId === id) _pendingWelcomeAccountResultId = null;
      },
    );
    return;
  }
  _accountLoginPopup = null;
  stopAccountLoginPopupMonitor();
  _pendingWelcomeAccountResultId = null;
  if (_accountLoginPopupAttempt) {
    settleAccountLoginPopupAttempt(outcome);
    return;
  }
  openAccountDialog();
  showToast(t(outcome === 'cancelled' ? 'account.login_cancelled' : 'account.login_failed'));
}

function settleAccountLoginPopupAttempt(outcome: AccountLoginPopupOutcome): void {
  const attempt = _accountLoginPopupAttempt;
  if (!attempt) return;
  _accountLoginPopupAttempt = null;
  if (attempt.popup && _accountLoginPopup === attempt.popup) {
    _accountLoginPopup = null;
    stopAccountLoginPopupMonitor();
  }
  attempt.unsubscribe();
  attempt.resolve(outcome);
}

function observeAccountLoginPopupAttempt(snapshot: Readonly<AccountSnapshot>): void {
  const attempt = _accountLoginPopupAttempt;
  if (!attempt) return;
  if (attempt.waitsForPopupReconciliation) return;
  if (getCompletedAccount(snapshot)) {
    _accountLoginPopup = null;
    stopAccountLoginPopupMonitor();
    settleAccountLoginPopupAttempt('authenticated');
    return;
  }
  if (snapshot.status === 'authenticated' && snapshot.account) {
    if (!attempt.acceptIncompleteProfile) return;
    // The claim flow, rather than the ordinary first-login profile dialog,
    // owns this result. Keep the incomplete account usable from Account
    // Center, but do not stack or schedule a nickname prompt over the claim's
    // identity guidance.
    _profilePromptShownScope = getAccountStatsScope();
    _accountLoginPopup = null;
    stopAccountLoginPopupMonitor();
    settleAccountLoginPopupAttempt('profile-incomplete');
    return;
  }
  if (!attempt.popupClosed || snapshot.status === 'loading') return;
  settleAccountLoginPopupAttempt(snapshot.status === 'anonymous' ? 'cancelled' : 'error');
}

function accountSnapshotFromSessionResponse(
  response: Readonly<AccountSessionResponse>,
): Readonly<AccountSnapshot> {
  return response.authenticated && response.account
    ? { status: 'authenticated', configured: true, account: response.account }
    : { status: 'anonymous', configured: response.configured, account: null };
}

async function reconcileAccountLoginPopupAttempt(
  attempt: NonNullable<typeof _accountLoginPopupAttempt>,
): Promise<void> {
  if (_accountLoginPopupAttempt !== attempt || attempt.reconciliationStarted) return;
  attempt.reconciliationStarted = true;
  try {
    const response = await (attempt.successReconciliation ?? reconcileAccountLoginSession());
    if (_accountLoginPopupAttempt !== attempt) return;
    attempt.waitsForPopupReconciliation = false;
    observeAccountLoginPopupAttempt(accountSnapshotFromSessionResponse(response));
  } catch (error) {
    log.warn('[Account] Session read after sign-in failed', error);
    if (_accountLoginPopupAttempt === attempt) settleAccountLoginPopupAttempt('error');
  }
}

function createAccountLoginPopupAttempt(
  popup: Window | null,
  options: Readonly<AccountLoginPopupOptions> = {},
): Promise<AccountLoginPopupOutcome> {
  let resolveAttempt!: (outcome: AccountLoginPopupOutcome) => void;
  const promise = new Promise<AccountLoginPopupOutcome>((resolve) => {
    resolveAttempt = resolve;
  });
  _accountLoginPopupAttempt = {
    popup,
    popupClosed: false,
    acceptIncompleteProfile: options.acceptIncompleteProfile === true,
    waitsForPopupReconciliation: popup !== null && options.forceGoogleAccountChooser === true,
    reconciliationStarted: false,
    successReconciliation: null,
    promise,
    resolve: resolveAttempt,
    unsubscribe: () => undefined,
  };
  _accountLoginPopupAttempt.unsubscribe = subscribeAccount(observeAccountLoginPopupAttempt);
  return promise;
}

function stopAccountLoginPopupMonitor(): void {
  if (_accountLoginPopupMonitor === null) return;
  globalThis.clearInterval(_accountLoginPopupMonitor);
  _accountLoginPopupMonitor = null;
}

function stopAccountLoginNavigationGuard(): void {
  if (_accountLoginNavigationGuard === null) return;
  globalThis.clearTimeout(_accountLoginNavigationGuard);
  _accountLoginNavigationGuard = null;
}

function releaseAccountLoginUnloadExemption(): void {
  const release = _accountLoginUnloadExemption;
  _accountLoginUnloadExemption = null;
  release?.();
}

/** Prepare an anchor fallback that will replace this browsing context. */
function prepareSameTabAccountLogin(anchor: HTMLAnchorElement, activationEvent: MouseEvent): void {
  const context = getRoomContext();
  const pathnameRoomCode = window.location.pathname.match(/^\/(0\d{5})\/?$/)?.[1] ?? null;
  const roomCode =
    context.kind === 'pro' && context.roomId && /^0\d{5}$/.test(context.roomId)
      ? context.roomId
      : pathnameRoomCode;
  const rawReturnTo = roomCode
    ? `/${roomCode}${window.location.search}${window.location.hash}`
    : `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const returnTo = sanitizeAccountLoginReturnPath(rawReturnTo) ?? (roomCode ? `/${roomCode}` : '/');
  const attemptId = rememberAccountLoginReturn(returnTo, roomCode, {
    allowSilentTakeover:
      context.kind === 'pro' && context.roomId === roomCode && context.role !== 'idle',
  });
  // The href may have been rendered before room context projection completed.
  anchor.href = buildGoogleLoginUrl(location, returnTo);
  armSameTabWelcomeIntent();
  // The login holds its own claim: a session reset that recovers meanwhile
  // cannot end it, and it ends only this login's exemption.
  releaseAccountLoginUnloadExemption();
  _accountLoginUnloadExemption = claimUnloadExemption('account-login');
  stopAccountLoginNavigationGuard();
  // Some native shells can abandon an anchor activation without exposing
  // preventDefault(). Bound that otherwise-unobservable case to the same
  // lifetime as the OAuth return intent. The recovery hint remains available
  // for its own parser/TTL cleanup; only the unload-prompt exemption expires.
  _accountLoginNavigationGuard = globalThis.setTimeout(
    () => {
      _accountLoginNavigationGuard = null;
      releaseAccountLoginUnloadExemption();
    },
    10 * 60 * 1000,
  );
  // Inspect cancellation only after every click listener has run. A timeout is
  // not a safe navigation signal: on a slow mobile network the old document
  // can remain alive for several seconds before its eventual pagehide. Keep
  // both the unload exemption and the TTL-bounded recovery hint until the
  // navigation actually commits, unless another listener explicitly cancels
  // this exact activation.
  globalThis.queueMicrotask(() => {
    if (!activationEvent.defaultPrevented) return;
    stopAccountLoginNavigationGuard();
    releaseAccountLoginUnloadExemption();
    clearSameTabWelcomeIntent();
    if (attemptId) clearAccountLoginReturn(attemptId);
  });
}

function preserveActiveRoomOrPrepareSameTabAccountLogin(
  anchor: HTMLAnchorElement,
  activationEvent: MouseEvent,
  popupOutcome: 'blocked' | 'error',
): void {
  // Standard rooms retain an idle provider-neutral context, so
  // setup.sessionStarted is the cross-room signal that the live page owns a
  // joined session. The context check also covers a projected PRO room during
  // short lifecycle transitions around the shared setup flag.
  if (getState('setup.sessionStarted') || getRoomContext().role !== 'idle') {
    activationEvent.preventDefault();
    showToast(
      t(popupOutcome === 'blocked' ? 'account.login_popup_blocked' : 'account.login_failed'),
    );
    return;
  }
  prepareSameTabAccountLogin(anchor, activationEvent);
}

function focusAccountLoginPopup(popup: Window): void {
  try {
    popup.focus?.();
  } catch {
    // The provider may already own a cross-origin window. Login can continue
    // even when a constrained shell refuses to focus it.
  }
}

function openIsolatedAccountLoginPopup():
  { outcome: 'opened'; popup: Window } | { outcome: 'blocked' | 'error' } {
  let loginUrl: string;
  let popup: Window | null;
  try {
    loginUrl = buildGoogleLoginUrl(
      location,
      `${ACCOUNT_COMPLETION_PATH}?accountClient=${encodeURIComponent(ACCOUNT_CLIENT_ID)}`,
    );
    // Start with a same-origin blank document so the opener can be severed
    // before Google owns the popup.
    popup = window.open(
      'about:blank',
      `mxqr-google-login-${ACCOUNT_CLIENT_ID}`,
      'popup=yes,width=520,height=720,resizable=yes,scrollbars=yes',
    );
  } catch {
    return { outcome: 'error' };
  }
  if (!popup) return { outcome: 'blocked' };

  try {
    // The completion page uses BroadcastChannel/storage, so it does not need
    // a live opener reference while visiting the OAuth provider.
    popup.opener = null;
    popup.location.replace(loginUrl);
  } catch {
    try {
      popup.close();
    } catch {
      // Best-effort cleanup only.
    }
    return { outcome: 'error' };
  }
  return { outcome: 'opened', popup };
}

/**
 * Open the existing account OAuth popup without any same-tab fallback. This
 * synchronous function is safe to call from a real click/Enter activation and
 * lets security-sensitive callers retain one-time credentials only in memory.
 */
function requestAccountLoginPopupOnly(
  options: Readonly<AccountLoginPopupOptions> = {},
): Promise<AccountLoginPopupOutcome> {
  subscribeToAccountAuthResults();
  const snapshot = getAccountSnapshot();
  if (getCompletedAccount(snapshot) && !options.forceGoogleAccountChooser) {
    return Promise.resolve('authenticated');
  }

  const pending = _accountLoginPopupAttempt;
  if (pending) {
    if (pending.popup) focusAccountLoginPopup(pending.popup);
    return pending.promise;
  }

  if (
    snapshot.status === 'authenticated' &&
    snapshot.account &&
    !options.forceGoogleAccountChooser
  ) {
    if (options.acceptIncompleteProfile) return Promise.resolve('profile-incomplete');
    const promise = createAccountLoginPopupAttempt(null, options);
    const attempt = _accountLoginPopupAttempt;
    if (!_profilePromptActive) _profilePromptShownScope = getAccountStatsScope();
    requestAccountNicknameChange()
      .then((outcome) => {
        if (_accountLoginPopupAttempt !== attempt) return;
        if (outcome === 'completed') {
          observeAccountLoginPopupAttempt(getAccountSnapshot());
          return;
        }
        settleAccountLoginPopupAttempt(outcome === 'cancelled' ? 'cancelled' : 'error');
      })
      .catch((error) => {
        log.warn('[Account] Required nickname prompt failed', error);
        if (_accountLoginPopupAttempt === attempt) settleAccountLoginPopupAttempt('error');
      });
    return promise;
  }

  const existingPopup = _accountLoginPopup;
  if (existingPopup) {
    try {
      if (!existingPopup.closed) {
        const promise = createAccountLoginPopupAttempt(existingPopup, options);
        focusAccountLoginPopup(existingPopup);
        return promise;
      }
    } catch {
      // An unreadable provider-owned handle is still live enough to await.
      const promise = createAccountLoginPopupAttempt(existingPopup, options);
      focusAccountLoginPopup(existingPopup);
      return promise;
    }
    _accountLoginPopup = null;
    stopAccountLoginPopupMonitor();
  }

  const opened = openIsolatedAccountLoginPopup();
  if (opened.outcome !== 'opened') return Promise.resolve(opened.outcome);

  const promise = createAccountLoginPopupAttempt(opened.popup, options);
  _accountLoginPopup = opened.popup;
  monitorAccountLoginPopup(opened.popup);
  focusAccountLoginPopup(opened.popup);
  return promise;
}

setAccountLoginPopupHandler(requestAccountLoginPopupOnly);

function monitorAccountLoginPopup(popup: Window): void {
  stopAccountLoginPopupMonitor();
  const monitor = globalThis.setInterval(() => {
    if (_accountLoginPopup !== popup) {
      globalThis.clearInterval(monitor);
      if (_accountLoginPopupMonitor === monitor) _accountLoginPopupMonitor = null;
      return;
    }

    let closed: boolean;
    try {
      closed = popup.closed;
    } catch {
      // Reading `closed` is normally cross-origin safe, but constrained
      // WebViews can still reject access while the provider owns the window.
      return;
    }
    if (!closed) return;

    _accountLoginPopup = null;
    globalThis.clearInterval(monitor);
    if (_accountLoginPopupMonitor === monitor) _accountLoginPopupMonitor = null;
    // A manually closed provider window cannot run the completion page, so it
    // emits no BroadcastChannel/storage pulse. Reconcile the HttpOnly cookie
    // directly; startAccountSessionRefresh also queues a follow-up if another
    // account read happens to be in flight.
    if (_accountLoginPopupAttempt?.popup === popup) {
      const attempt = _accountLoginPopupAttempt;
      attempt.popupClosed = true;
      if (attempt.waitsForPopupReconciliation || attempt.successReconciliation) {
        reconcileAccountLoginPopupAttempt(attempt).catch((error) => {
          log.warn('[Account] Popup reconciliation escaped its request boundary', error);
          if (_accountLoginPopupAttempt === attempt) settleAccountLoginPopupAttempt('error');
        });
        return;
      }
    }
    startAccountSessionRefresh();
  }, ACCOUNT_LOGIN_POPUP_POLL_MS);
  _accountLoginPopupMonitor = monitor;
}

function handleAccountAuthResult(result: AccountAuthResult): void {
  // Only the login this tab opened. Another tab's result reaches this tab's
  // session as an ordinary refresh.
  if (result.accountClient === ACCOUNT_CLIENT_ID) {
    handleAccountAuthOutcome(result.outcome, result.id);
  }
}

/**
 * Login results come from the session's single pulse receiver (C8-I10). It
 * hands them over before it reconciles, so this UI still classifies its own
 * popup's result first. Subscribing the same handler again is a no-op.
 */
function subscribeToAccountAuthResults(): void {
  _unsubscribeAccountAuthResults = subscribeAccountAuthResults(handleAccountAuthResult);
}

function consumeAccountAuthOutcomeFromUrl(): {
  outcome: AccountAuthOutcome;
  id: string;
  welcomeEligible: boolean;
} | null {
  const url = new URL(window.location.href);
  const markers = url.searchParams.getAll('accountAuth');
  if (markers.length === 0) return null;

  url.searchParams.delete('accountAuth');
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  } catch {
    // A stale marker is harmless if constrained WebViews deny History API.
  }

  const outcome = markers.length === 1 ? markers[0] : null;
  const welcomeEligible = consumeSameTabWelcomeIntent();
  if (outcome !== 'success' && outcome !== 'cancelled' && outcome !== 'error') return null;
  return {
    outcome,
    id: `url:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`,
    welcomeEligible: outcome === 'success' && welcomeEligible,
  };
}

function renderAccountDialog(snapshot: Readonly<AccountSnapshot> = getAccountSnapshot()): void {
  // The dialog has no view for it: an open one closes with the view it has.
  if (lacksNickname(snapshot)) return;
  const dialog = byId<HTMLElement>('account-dialog');
  const title = byId<HTMLElement>('account-dialog-title');
  const titleEdit = byId<HTMLButtonElement>('btn-account-title-edit');
  const titleEditLabel = byId<HTMLElement>('account-dialog-title-edit-label');
  const message = byId<HTMLElement>('account-dialog-message');
  const content = byId<HTMLElement>('account-dialog-content');
  const loginActions = byId<HTMLElement>('account-dialog-login-actions');
  const google = byId<HTMLAnchorElement>('btn-account-google');
  const googleLabel = byId<HTMLElement>('account-google-label');
  const loginClose = byId<HTMLButtonElement>('btn-account-login-close');
  const loginRetry = byId<HTMLButtonElement>('btn-account-login-retry');
  const legal = byId<HTMLElement>('account-legal-links');
  const actions = byId<HTMLElement>('account-dialog-actions');
  const logout = byId<HTMLButtonElement>('btn-account-logout');
  const remove = byId<HTMLButtonElement>('btn-account-delete');
  const centerClose = byId<HTMLButtonElement>('btn-account-center-close');
  if (
    !dialog ||
    !title ||
    !titleEdit ||
    !titleEditLabel ||
    !message ||
    !content ||
    !loginActions ||
    !google ||
    !googleLabel ||
    !loginClose ||
    !loginRetry ||
    !legal ||
    !actions ||
    !logout ||
    !remove ||
    !centerClose
  )
    return;

  const syncRenderedTextFonts = () => {
    applyUserTextFontFallback(title, title.textContent || '');
    applyUserTextFontFallback(titleEditLabel, titleEditLabel.textContent || '');
    applyUserTextFontFallback(message, message.textContent || '');
  };

  dialog.setAttribute('aria-labelledby', 'account-dialog-title');
  dialog.dataset.accountView =
    snapshot.status === 'authenticated' && snapshot.account ? 'account' : 'login';
  title.hidden = false;
  titleEditLabel.textContent = '';
  content.hidden = false;
  loginActions.hidden = true;
  message.hidden = false;
  message.removeAttribute('data-account-waiting');
  google.hidden = true;
  loginClose.hidden = true;
  loginClose.textContent = t('common.close');
  loginClose.classList.remove('dialog-primary');
  loginClose.classList.add('dialog-secondary');
  loginActions.classList.remove('adaptive-action-group');
  // A running Retry keeps its label; only the button itself waits.
  loginRetry.hidden = true;
  loginRetry.textContent = t('common.retry');
  loginRetry.dataset.accountStateDisabled = String(_accountRetryPending);
  loginRetry.disabled = _accountRetryPending || _accountActionPending;
  if (_accountRetryPending) loginRetry.setAttribute('aria-busy', 'true');
  else loginRetry.removeAttribute('aria-busy');
  legal.hidden = true;
  actions.hidden = true;
  centerClose.textContent = t('common.close');
  titleEdit.dataset.accountStateDisabled = 'true';
  titleEdit.disabled = true;
  titleEdit.hidden = true;
  titleEdit.removeAttribute('aria-label');
  renderAccountStats(snapshot);

  if (snapshot.status === 'authenticated' && snapshot.account) {
    title.textContent = snapshot.account.nickname;
    title.hidden = true;
    titleEditLabel.dir = 'auto';
    titleEditLabel.textContent = snapshot.account.nickname;
    dialog.setAttribute('aria-labelledby', 'account-dialog-title-edit-label');
    message.textContent = '';
    message.hidden = true;
    content.hidden = true;
    actions.hidden = false;
    titleEdit.dataset.accountStateDisabled = 'false';
    titleEdit.disabled = _accountActionPending;
    titleEdit.hidden = false;
    titleEdit.setAttribute('aria-label', t('account.change_nickname'));
    logout.textContent = t('account.logout');
    remove.textContent = t('account.delete_account');
    syncRenderedTextFonts();
    return;
  }

  // Only a resolved, configured anonymous snapshot is a login screen. During
  // initial reconciliation (or a temporary endpoint outage) presenting a
  // "Sign in" title falsely projects an authenticated cookie as logged out.
  const canOfferLogin = snapshot.status === 'anonymous' && snapshot.configured !== false;
  title.textContent = t(canOfferLogin ? 'account.login_title' : 'account.account_title');
  loginActions.hidden = false;
  loginClose.hidden = false;
  if (isAccountRetryView(snapshot)) {
    // Owner policy (2026-10-28): a leavable state always shows its exit.
    // Close stays on the left of Retry, and a running Retry (a loading
    // snapshot) keeps this view instead of the loading one.
    message.textContent = t('account.unavailable');
    loginActions.classList.add('adaptive-action-group');
    loginRetry.hidden = false;
    syncRenderedTextFonts();
    return;
  }

  if (snapshot.status === 'loading' || snapshot.configured === false) {
    const waiting = snapshot.status === 'loading';
    message.textContent = t(waiting ? 'common.wait' : 'account.unavailable');
    // The waiting line takes the label weight while it lasts (css/style.css).
    message.toggleAttribute('data-account-waiting', waiting);
    loginClose.classList.remove('dialog-secondary');
    loginClose.classList.add('dialog-primary');
    syncRenderedTextFonts();
    return;
  }

  message.textContent = t(
    _loginForNickname ? 'account.login_message_nickname' : 'account.login_message',
  );
  googleLabel.textContent = t('account.google_continue');
  google.href = buildGoogleLoginUrl();
  google.hidden = false;
  legal.hidden = false;
  syncRenderedTextFonts();
}

/** Sign-in is unavailable, or the user's Retry of it is still reading. */
function isAccountRetryView(snapshot: Readonly<AccountSnapshot>): boolean {
  return (
    snapshot.status === 'unavailable' || (_accountRetryPending && snapshot.status === 'loading')
  );
}

function closeAccountDialog(): void {
  const overlay = byId<HTMLElement>('account-dialog-overlay');
  // Only log out and deletion hold the dialog open; a running Retry does not.
  if (!overlay?.classList.contains('show') || _accountActionPending) return;
  overlay.classList.remove('show');
  _finishAccountDialogClose?.();
  _finishAccountDialogClose = trackClosingCssTransition(overlay, () => {
    if (!_accountViewLeaving) return;
    _accountViewLeaving = false;
    renderAccountDialog();
  });
  overlay.setAttribute('aria-hidden', 'true');
  _accountStatsRequestId += 1;
  _accountStatsLoading = false;
  if (_accountViewLeaving) resetAccountStatsAnimation();
  else renderAccountStats(getAccountSnapshot());
  syncOverlayState();
  const focus = _previousFocus;
  _previousFocus = null;
  focus?.focus?.();
}

function getPreferredAccountDialogFocus(snapshot: Readonly<AccountSnapshot>): HTMLElement | null {
  if (snapshot.status === 'anonymous' && snapshot.configured) {
    return byId<HTMLElement>('btn-account-google');
  }
  if (snapshot.status === 'authenticated') {
    return byId<HTMLElement>('btn-account-title-edit');
  }
  if (isAccountRetryView(snapshot)) {
    // While Retry reads, focus waits on the dialog: a repeated Enter on the
    // disabled Retry must not fall through to Close.
    return byId<HTMLElement>(_accountRetryPending ? 'account-dialog' : 'btn-account-login-retry');
  }
  return byId<HTMLElement>('btn-account-login-close');
}

export function openAccountDialog(reason?: 'nickname'): void {
  const snapshot = getAccountSnapshot();
  if (lacksNickname(snapshot)) {
    // The nickname comes first (owner decision 2026-12-26): its window opens at
    // once, and Later or Back only closes it.
    requestAccountNicknameChange().catch((error) => {
      log.warn('[Account] Nickname window failed', error);
    });
    return;
  }
  const overlay = byId<HTMLElement>('account-dialog-overlay');
  if (!overlay) return;
  _finishAccountDialogClose?.();
  _finishAccountDialogClose = null;
  _accountViewLeaving = false;
  const openingNewEpoch = !overlay.classList.contains('show');
  // An open dialog keeps the reason it was opened for.
  if (openingNewEpoch || reason) _loginForNickname = reason === 'nickname';
  if (openingNewEpoch) {
    _accountStatsDialogEpoch += 1;
    // A cancelled Google sign-in opens the dialog that is already open. Focus is
    // on its own button then, and Close goes back to the first opener.
    _previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  renderAccountDialog(snapshot);
  const content = byId<HTMLElement>('account-dialog-content');
  if (content) content.scrollTop = 0;
  overlay.classList.add('show');
  overlay.setAttribute('aria-hidden', 'false');
  syncOverlayState('account-dialog-overlay');
  const statsOwner = getAccountStatsOwner(snapshot);
  if (openingNewEpoch && statsOwner) {
    beginAccountStatsLoad(statsOwner);
    // The nickname may have been changed on another device since the last read.
    refreshAfterUserReturns();
  }
  queueMicrotask(() => {
    focusWithoutScroll(getPreferredAccountDialogFocus(snapshot));
  });
}

function captureAccountMutationIntent() {
  const expectedScope = getAccountStatsScope();
  const controller = new AbortController();
  const matchesSession = () => isAccountAuthenticated() && getAccountStatsScope() === expectedScope;
  const unsubscribe = subscribeAccount(() => {
    if (!matchesSession()) controller.abort();
  });
  return {
    expectedScope,
    signal: controller.signal,
    isCurrent: () => !controller.signal.aborted && matchesSession(),
    dispose: unsubscribe,
  };
}

/** The server refused the sign-in itself, not what was asked with it. */
function isAccountSessionRefusal(error: unknown): boolean {
  return (
    error instanceof AccountApiError &&
    (error.code === 'ACCOUNT_SESSION_CHANGED' || error.status === 401)
  );
}

function refreshChangedAccountSession(error: unknown): void {
  if (!(error instanceof AccountApiError)) return;
  if (error.code === 'ACCOUNT_SESSION_CHANGED') startAccountSessionRefresh();
  else if (error.status === 401) noteAccountSessionRefused();
}

export function requestAccountNicknameChange(): Promise<AccountNicknameChangeOutcome> {
  if (!isAccountAuthenticated()) {
    openAccountDialog('nickname');
    return Promise.resolve('cancelled');
  }
  if (_profilePromptActive) {
    // A claim flow may encounter the nickname prompt already opened by the
    // account subscriber. Share its exact result, including Later or failure,
    // only while it still belongs to this uninterrupted account session.
    return _profilePromptActive.isCurrent() && _profilePromptOperation
      ? _profilePromptOperation
      : Promise.resolve('cancelled');
  }
  const intent = captureAccountMutationIntent();
  _profilePromptActive = intent;
  const operation = runAccountNicknameChange(intent);
  _profilePromptOperation = operation;
  return operation;
}

/** Signs out, or says that it could not: the window that asked stays for another try. */
async function signOutOrTell(): Promise<boolean> {
  try {
    await signOutAccount();
    return true;
  } catch (error) {
    log.warn('[Account] Sign-out failed', error);
    showToast(t('account.logout_failed'));
    return false;
  }
}

async function runAccountNicknameChange(
  intent: ReturnType<typeof captureAccountMutationIntent>,
): Promise<AccountNicknameChangeOutcome> {
  try {
    const account = getAccountSnapshot().account;
    let outcome: AccountNicknameChangeOutcome = 'cancelled';
    let savedNickname: string | null = null;
    const submit = async (value: string): Promise<(() => string) | null> => {
      if (account?.profileComplete && normalizeAccountNickname(value) === account.nickname) {
        // The box was left as it was filled. Saving it would change nothing, or
        // undo a nickname that another device has changed since.
        outcome = 'completed';
        return null;
      }
      try {
        savedNickname = await updateCurrentAccountNickname(value, intent.expectedScope);
        outcome = 'completed';
        return null;
      } catch (error) {
        if (!intent.isCurrent()) return null;
        refreshChangedAccountSession(error);
        const refusal = () => accountNicknameMutationErrorMessage(error);
        if (isAccountSessionRefusal(error)) {
          // This sign-in cannot save any name, so there is nothing to retry
          // here: the box closes, and the reason goes with it as a toast.
          showToast(refusal());
          outcome = 'error';
          return null;
        }
        // A taken name or a lost connection: the typed name stays for another
        // try, with the reason as the red line under it, and the hint stays the
        // rule (owner decision 2026-11-03).
        return refusal;
      }
    };
    const result = await showDialog({
      title: () => t('account.nickname_title'),
      message: () => t('account.nickname_message'),
      inputField: {
        placeholder: () => t('account.nickname_placeholder'),
        defaultValue: account?.nickname || '',
        // HTML maxLength counts UTF-16 code units. Leave room for 12 astral
        // code points (for example emoji); the validator enforces the exact
        // server-side code-point contract.
        maxLength: ACCOUNT_NICKNAME_MAX_CODE_POINTS * 2,
        hint: () => t('account.nickname_hint'),
        validator: validateAccountNickname,
        submit,
        preserveWhitespace: true,
      },
      buttonText: () => t('common.ok'),
      secondaryText: () => (account?.profileComplete ? t('common.cancel') : t('common.later')),
      // The account window, with its Sign out, opens only for an account that
      // has a nickname. Without one, this window signs out (owner decision
      // 2026-12-27).
      ...(account?.profileComplete
        ? {}
        : { linkText: () => t('account.logout'), linkSubmit: signOutOrTell }),
      defaultFocus: 'primary',
      signal: intent.signal,
    });
    if (result.action !== 'ok' || !intent.isCurrent()) return 'cancelled';
    if (savedNickname !== null) {
      showToast(t('account.nickname_saved', { name: savedNickname }), { givesWay: true });
    }
    return outcome;
  } finally {
    intent.dispose();
    if (_profilePromptActive === intent) {
      _profilePromptActive = null;
      _profilePromptOperation = null;
      // A successor account waits for the predecessor's dialog to retire.
      // Same-session cancellation still keeps the existing Later deferral.
      if (_unsubscribeAccount && getAccountStatsScope() !== intent.expectedScope) {
        handleAccountState(getAccountSnapshot());
      }
    }
  }
}

async function retryAccountSignIn(): Promise<void> {
  if (_accountRetryPending || _accountActionPending) return;
  if (getAccountSnapshot().status !== 'unavailable') return;
  _accountRetryPending = true;
  renderAccountDialog();
  const isOpen = () => byId<HTMLElement>('account-dialog-overlay')?.classList.contains('show');
  if (isOpen()) focusWithoutScroll(getPreferredAccountDialogFocus(getAccountSnapshot()));
  try {
    await retryAccountSessionRefresh();
  } finally {
    _accountRetryPending = false;
    renderAccountDialog();
    // A dialog closed during the read keeps the focus its close restored.
    if (isOpen() && getAccountSnapshot().status === 'unavailable') {
      focusWithoutScroll(byId<HTMLButtonElement>('btn-account-login-retry'));
      showToast(t('account.still_unavailable'));
    }
  }
}

function bindAccountDialog(): void {
  const overlay = byId<HTMLElement>('account-dialog-overlay');
  if (!overlay || overlay.dataset.accountBound === '1') return;
  overlay.dataset.accountBound = '1';

  const reportUnhandledAccountDialogAction = (error: unknown): void => {
    log.warn('[Account] Dialog action failed outside its operation boundary', error);
    setPending(false);
    showToast(t('account.action_failed'));
  };

  byId<HTMLButtonElement>('btn-account-login-close')?.addEventListener('click', closeAccountDialog);
  byId<HTMLButtonElement>('btn-account-login-retry')?.addEventListener('click', () => {
    retryAccountSignIn().catch(reportUnhandledAccountDialogAction);
  });
  byId<HTMLButtonElement>('btn-account-center-close')?.addEventListener(
    'click',
    closeAccountDialog,
  );
  byId<HTMLAnchorElement>('btn-account-google')?.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const anchor = event.currentTarget as HTMLAnchorElement;
    const existingPopup = _accountLoginPopup;
    if (existingPopup) {
      try {
        if (!existingPopup.closed) {
          event.preventDefault();
          focusAccountLoginPopup(existingPopup);
          return;
        }
      } catch {
        // Treat an unreadable provider-owned handle as live. Starting another
        // OAuth attempt could overwrite the first attempt's state.
        event.preventDefault();
        focusAccountLoginPopup(existingPopup);
        return;
      }
      _accountLoginPopup = null;
      stopAccountLoginPopupMonitor();
    }

    const opened = openIsolatedAccountLoginPopup();
    if (opened.outcome !== 'opened') {
      preserveActiveRoomOrPrepareSameTabAccountLogin(anchor, event, opened.outcome);
      return;
    }
    event.preventDefault();
    _accountLoginPopup = opened.popup;
    monitorAccountLoginPopup(opened.popup);
    focusAccountLoginPopup(opened.popup);
  });
  // Owner policy (2026-10-28): the backdrop never closes the dialog. Every
  // view has a visible Close, and Back and Escape close it as that Close.
  onWindowBack(overlay, () => {
    if (!overlay.classList.contains('show')) return false;
    closeAccountDialog();
    return true;
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const dialog = byId<HTMLElement>('account-dialog');
    if (dialog) wrapFocusWithin(event, getFocusableWithin(dialog), dialog);
  });

  byId<HTMLButtonElement>('btn-account-title-edit')?.addEventListener('click', () => {
    if (!isAccountAuthenticated()) return;
    closeAccountDialog();
    requestAccountNicknameChange().catch(reportUnhandledAccountDialogAction);
  });
  byId<HTMLButtonElement>('btn-account-logout')?.addEventListener('click', () => {
    const signOut = async (): Promise<void> => {
      if (_accountActionPending) return;
      setPending(true);
      _accountViewLeaving = true;
      const signedOut = await signOutOrTell();
      if (!signedOut) _accountViewLeaving = false;
      setPending(false);
      if (signedOut) closeAccountDialog();
      else focusWithoutScroll(byId<HTMLButtonElement>('btn-account-logout'));
    };
    signOut().catch(reportUnhandledAccountDialogAction);
  });
  byId<HTMLButtonElement>('btn-account-delete')?.addEventListener('click', () => {
    const removeCurrentAccount = async (): Promise<void> => {
      if (_accountActionPending) return;
      closeAccountDialog();
      const intent = captureAccountMutationIntent();
      try {
        const confirmation = await showDialog({
          title: t('account.delete_confirm_title'),
          message: t('account.delete_confirm_message'),
          buttonText: t('account.delete_account'),
          secondaryText: t('common.cancel'),
          tone: 'danger',
          defaultFocus: 'secondary',
          signal: intent.signal,
        });
        if (confirmation.action !== 'ok' || !intent.isCurrent()) return;
        setPending(true);
        // The account window is closed, so this notice alone shows the wait. It
        // stays until the answer below replaces it.
        showToast(t('account.deleting'), { durationMs: ACCOUNT_REQUEST_TIMEOUT_MS });
        try {
          const result = await removeAccount(intent.expectedScope);
          setPending(false);
          if (getAccountSnapshot().status === 'anonymous') {
            showToast(t(result.pending ? 'account.delete_pending' : 'account.deleted'));
          }
        } catch (error) {
          log.warn('[Account] Account deletion failed', error);
          setPending(false);
          if (!intent.isCurrent()) return;
          // The deletion may have worked although its answer was lost, so the
          // session is read again and the account window then shows which.
          startAccountSessionRefresh();
          showToast(t('account.delete_failed'));
        }
      } finally {
        intent.dispose();
      }
    };
    removeCurrentAccount().catch(reportUnhandledAccountDialogAction);
  });
}

function handleAccountState(snapshot: Readonly<AccountSnapshot>): void {
  const overlay = byId<HTMLElement>('account-dialog-overlay');
  const dialog = byId<HTMLElement>('account-dialog');
  const statsOwner = getAccountStatsOwner(snapshot);
  const activeDialogElement =
    document.activeElement instanceof HTMLElement && dialog?.contains(document.activeElement)
      ? document.activeElement
      : null;
  const viewLeaving = _accountViewLeaving && snapshot.status !== 'authenticated';
  if (!viewLeaving) renderAccountDialog(snapshot);
  if (lacksNickname(snapshot) && overlay?.classList.contains('show') && !_accountActionPending) {
    // Another sign-in, or a lost nickname, under the open dialog. The prompt
    // below, a sign-in for a PRO room or the next press asks for the nickname.
    _accountViewLeaving = true;
    closeAccountDialog();
  }
  if (activeDialogElement && !viewLeaving) {
    queueMicrotask(() => {
      if (!overlay?.classList.contains('show')) return;
      if (!dialog || !getFocusableWithin(dialog).includes(activeDialogElement)) {
        focusWithoutScroll(getPreferredAccountDialogFocus(snapshot));
      } else if (document.activeElement === document.body) {
        // The render hides every button and shows its own again, and Chromium
        // drops focus at the hide. Someone who moved on is not on the body.
        focusWithoutScroll(activeDialogElement);
      }
    });
  }
  if (
    overlay?.classList.contains('show') === true &&
    statsOwner !== null &&
    _accountStatsOwner !== statsOwner
  ) {
    beginAccountStatsLoad(statsOwner);
  }
  bus.emit('network:role-badge-update');
  if (
    snapshot.status !== 'authenticated' ||
    !snapshot.account ||
    snapshot.account.profileComplete
  ) {
    // A later Google account in the same tab must still receive its own first
    // nickname prompt after the previous account signed out or was deleted.
    _profilePromptShownScope = undefined;
    return;
  }
  if (_accountLoginPopupAttempt?.acceptIncompleteProfile) {
    // A target-bound claim is waiting to classify this identity. Its caller
    // must be able to offer Google's account chooser before the generic
    // nickname flow turns an accidental identity into a second account.
    return;
  }
  const promptScope = getAccountStatsScope();
  if (
    !_profilePromptActive &&
    _profilePromptShownScope !== promptScope &&
    (typeof document === 'undefined' || document.visibilityState !== 'hidden')
  ) {
    _profilePromptShownScope = promptScope;
    const popupAttempt = _accountLoginPopupAttempt;
    // Popup OAuth leaves the account dialog open in the source tab. It closed
    // above, so the nickname dialog replaces it instead of stacking two modal
    // focus traps over each other.
    requestAccountNicknameChange()
      .then((outcome) => {
        if (
          !popupAttempt ||
          _accountLoginPopupAttempt !== popupAttempt ||
          getAccountStatsScope() !== promptScope ||
          outcome === 'completed'
        )
          return;
        settleAccountLoginPopupAttempt(outcome === 'cancelled' ? 'cancelled' : 'error');
      })
      .catch((error) => {
        log.warn('[Account] Profile completion prompt failed', error);
        if (_accountLoginPopupAttempt === popupAttempt && getAccountStatsScope() === promptScope) {
          settleAccountLoginPopupAttempt('error');
        }
      });
  }
}

function handleProfilePromptVisibility(): void {
  if (document.visibilityState === 'visible') handleAccountState(getAccountSnapshot());
}

export function initAccount(): void {
  _finishAccountDialogClose?.();
  _finishAccountDialogClose = null;
  // initAccount runs before setup.ts. Recover a standalone-PWA room route now
  // so invite parsing and the automatic PRO resume see the intended room.
  restoreAccountLoginReturnPath();
  subscribeToAccountAuthResults();
  const returnedAuthOutcome = consumeAccountAuthOutcomeFromUrl();
  bindAccountDialog();
  _unsubscribeAccount?.();
  _unsubscribeAccount = subscribeAccount(handleAccountState);
  _busScope.dispose();
  _busScope.on('i18n:changed', () => renderAccountDialog());
  _busScope.on('account:open', openAccountDialog);
  _busScope.on('account:session-ended', () => showToast(t('account.session_ended')));
  if (!_profilePromptVisibilityBound) {
    document.addEventListener('visibilitychange', handleProfilePromptVisibility);
    _profilePromptVisibilityBound = true;
  }
  handleAccountState(getAccountSnapshot());
  if (returnedAuthOutcome?.outcome === 'success') {
    handleAccountAuthOutcome(
      returnedAuthOutcome.outcome,
      returnedAuthOutcome.id,
      returnedAuthOutcome.welcomeEligible,
    );
  } else {
    startAccountSessionRefresh();
  }
  if (returnedAuthOutcome && returnedAuthOutcome.outcome !== 'success') {
    handleAccountAuthOutcome(returnedAuthOutcome.outcome, returnedAuthOutcome.id);
  }
}

/** Reset module-owned UI guards between isolated DOM tests. */
export function __resetAccountUiForTests(): void {
  _finishAccountDialogClose?.();
  _finishAccountDialogClose = null;
  _unsubscribeAccount?.();
  _unsubscribeAccount = null;
  _busScope.dispose();
  _previousFocus = null;
  _loginForNickname = false;
  _profilePromptShownScope = undefined;
  _profilePromptActive = null;
  _profilePromptOperation = null;
  _accountActionPending = false;
  _accountRetryPending = false;
  _accountViewLeaving = false;
  _accountStats = null;
  _accountStatsOwner = null;
  _accountStatsLoading = false;
  _accountStatsRequestId = 0;
  _accountStatsDialogEpoch = 0;
  _accountStatsAnimatedDialogEpoch = null;
  resetAccountStatsAnimation();
  _accountStatsReducedMotionQuery = null;
  _accountStatsNumberFormatterLocale = null;
  _accountStatsNumberFormatter = null;
  _accountLoginPopup = null;
  if (_accountLoginPopupAttempt) settleAccountLoginPopupAttempt('error');
  stopAccountLoginPopupMonitor();
  stopAccountLoginNavigationGuard();
  releaseAccountLoginUnloadExemption();
  _handledAccountResultIds.clear();
  _pendingWelcomeAccountResultId = null;
  clearSameTabWelcomeIntent();
  _unsubscribeAccountAuthResults?.();
  _unsubscribeAccountAuthResults = null;
  if (_profilePromptVisibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleProfilePromptVisibility);
  }
  _profilePromptVisibilityBound = false;
}
