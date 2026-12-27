/** @vitest-environment jsdom */

import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { log } from '../../core/log.ts';
import { t } from '../../i18n/index.ts';
import {
  __resetAccountStateForTests,
  applyAccountSession,
  getAccountSnapshot,
} from '../../account/state.ts';
import { ACCOUNT_REQUEST_TIMEOUT_MS } from '../../account/api.ts';
import { showDialog } from '../dialog.ts';
import { showToast } from '../toast.ts';
import {
  __resetAccountUiForTests,
  initAccount,
  openAccountDialog,
  requestAccountNicknameChange,
} from '../account.ts';
import {
  __resetAccountSessionForTests,
  reconcileAccountLoginSession,
  requestAccountLoginPopup,
} from '../../account/session.ts';
import { updateCurrentAccountNickname } from '../../account/nickname.ts';
import {
  __resetUnloadExemptionsForTests,
  initPageLifecycleHandlers,
} from '../../core/page-lifecycle.ts';
import {
  __accountLoginReturnForTests,
  rememberAccountLoginReturn,
} from '../../account/login-return.ts';
import { flushAccountActivityStatsForRead } from '../../account/activity-stats-port.ts';
import { resetState, setState } from '../../core/state.ts';
import { offerBackToTopWindow, whenBackSurfaceSettled } from '../dom.ts';

const STATS_SCOPE = 's'.repeat(43);
const DELETION_UNCONFIRMED =
  'Could not confirm that your account was deleted\nOpen the account window again shortly to check';

vi.mock('../dialog.ts', () => ({ showDialog: vi.fn() }));
vi.mock('../toast.ts', () => ({ showToast: vi.fn() }));
vi.mock('../../account/activity-stats-port.ts', () => ({
  flushAccountActivityStatsForRead: vi.fn().mockResolvedValue({ status: 'idle' }),
}));

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * A person at the nickname dialog: each value goes to `submit` with OK, as the
 * dialog does, until one is accepted. After the last refusal they leave.
 */
function answerNickname(...values: string[]) {
  return async (options?: Parameters<typeof showDialog>[0]) => {
    const submit = typeof options === 'object' ? options.inputField?.submit : undefined;
    if (!submit) throw new Error('Expected a dialog that saves its value');
    for (const value of values) {
      if ((await submit(value)) === null) return { action: 'ok', inputValue: value };
    }
    return { action: 'secondary' };
  };
}

function renderAccountDialog(): void {
  document.body.innerHTML = `
    <button id="opener">open</button>
    <div id="account-dialog-overlay" aria-hidden="true">
      <div id="account-dialog" aria-busy="false" tabindex="-1">
        <span
          class="dialog-title account-dialog-static-title"
          id="account-dialog-title"
        ></span>
        <button class="account-dialog-title-edit" id="btn-account-title-edit" hidden>
          <span
            class="dialog-title account-dialog-title-edit-label"
            id="account-dialog-title-edit-label"
          ></span>
          <svg id="account-dialog-title-edit-icon"></svg>
        </button>
        <div id="account-dialog-content">
          <p id="account-dialog-message"></p>
        </div>
        <div id="account-dialog-login-actions" hidden>
          <a id="btn-account-google" hidden><span id="account-google-label"></span></a>
          <button
            class="dialog-secondary account-dialog-login-close"
            id="btn-account-login-close"
            hidden
          ></button>
          <button
            class="dialog-primary account-dialog-login-retry"
            id="btn-account-login-retry"
            hidden
          ></button>
          <nav id="account-legal-links" hidden>
            <a id="account-privacy" href="/privacy"></a>
            <a id="account-terms" href="/terms"></a>
          </nav>
        </div>
        <dl id="account-dialog-stats" aria-live="polite" aria-busy="false" hidden>
          <div class="account-dialog-stat-row">
            <dt id="account-stats-sessions-label"></dt>
            <dd id="account-stats-session-count">-</dd>
          </div>
          <div class="account-dialog-stat-row">
            <dt id="account-stats-listening-label"></dt>
            <dd id="account-stats-listening-time">-</dd>
          </div>
          <div class="account-dialog-stat-row">
            <dt id="account-stats-tracks-label"></dt>
            <dd id="account-stats-track-count">-</dd>
          </div>
        </dl>
        <div id="account-dialog-actions" hidden>
          <button id="btn-account-logout"></button>
          <button id="btn-account-delete"></button>
          <button
            class="dialog-primary account-dialog-account-close"
            id="btn-account-center-close"
          ></button>
        </div>
      </div>
    </div>
  `;
}

/** A press on a backdrop: the browser moves focus off the dialog to the page body. */
function pressBackdrop(overlay: HTMLElement): void {
  overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

/**
 * Whether this document's unload is exempt from the leave confirmation: a
 * beforeunload in a room is not cancelled (page-lifecycle's own handler).
 */
function isUnloadExempt(): boolean {
  const lifecycle = initPageLifecycleHandlers({
    getRole: () => 'host',
    isRoomOpen: () => true,
    leaveSession: vi.fn(),
  });
  try {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return !event.defaultPrevented;
  } finally {
    lifecycle.dispose();
  }
}

beforeEach(() => {
  __resetAccountSessionForTests();
  __resetAccountUiForTests();
  __resetAccountStateForTests();
  resetState();
  bus.clear();
  vi.clearAllMocks();
  vi.mocked(flushAccountActivityStatsForRead).mockResolvedValue({ status: 'idle' });
  renderAccountDialog();
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' })),
  );
  document.documentElement.lang = 'en-US';
  sessionStorage.clear();
  localStorage.clear();
  __resetUnloadExemptionsForTests();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  __resetAccountSessionForTests();
  __resetAccountUiForTests();
  resetState();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('optional account UI', () => {
  it.each(['back', 'button'] as const)('waits for account fade-out after %s', async (source) => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    openAccountDialog();
    const overlay = document.getElementById('account-dialog-overlay')!;
    overlay.style.transitionProperty = 'opacity, visibility';
    overlay.style.transitionDuration = '0.2s, 0s';
    overlay.style.transitionDelay = '0s, 0.2s';
    if (source === 'back') expect(offerBackToTopWindow().handled).toBe(true);
    else document.getElementById('btn-account-login-close')!.click();
    const observed = vi.fn();
    const settled = whenBackSurfaceSettled().then(observed);
    await Promise.resolve();
    expect(overlay.classList.contains('show')).toBe(false);
    expect(observed).not.toHaveBeenCalled();
    const end = new Event('transitionend');
    Object.defineProperty(end, 'propertyName', { value: 'opacity' });
    overlay.dispatchEvent(end);
    await settled;
    expect(observed).toHaveBeenCalledOnce();
  });

  it('says that a nickname change needs the sign-in when that is what opened it', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    const message = document.getElementById('account-dialog-message')!;
    bus.emit('account:open', 'nickname');
    await vi.waitFor(() => expect(message.textContent).toBe(t('account.login_message_nickname')));

    document.getElementById('btn-account-login-close')!.click();
    openAccountDialog();
    expect(message.textContent).toBe(t('account.login_message'));
  });

  it('cancels the old account close when reopened', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    openAccountDialog();
    const overlay = document.getElementById('account-dialog-overlay')!;
    overlay.style.transitionProperty = 'opacity';
    overlay.style.transitionDuration = '0.2s';
    document.getElementById('btn-account-login-close')!.click();
    const settled = whenBackSurfaceSettled();
    openAccountDialog();
    await settled;
    expect(overlay.classList.contains('show')).toBe(true);
  });

  it('rejects cookie B statistics under snapshot A and reconciles the changed session', async () => {
    let cookieOwner = 'A';
    let resolveRefresh!: (response: Response) => void;
    const sessionResponse = () =>
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: cookieOwner, profileComplete: true },
        statsScope: (cookieOwner === 'A' ? 's' : 'n').repeat(43),
      });
    const requestedScopes: (string | null)[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input) === '/api/auth/session') {
        if (cookieOwner === 'A') return sessionResponse();
        return new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      if (String(input) === '/api/auth/stats') {
        const scope = new Headers(init?.headers).get('X-MXQR-Account-Stats-Scope');
        requestedScopes.push(scope);
        if (scope !== (cookieOwner === 'A' ? 's' : 'n').repeat(43)) {
          return jsonResponse({ error: 'ACCOUNT_STATS_SCOPE_MISMATCH' }, 409);
        }
        return jsonResponse({
          stats: {
            sessionCount: cookieOwner === 'A' ? 11 : 987,
            listeningSeconds: 60,
            trackCount: 9,
          },
        });
      }
      throw new Error('unexpected request');
    });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().account?.nickname).toBe('A'));
    // Another tab completed OAuth before this tab receives a refresh pulse.
    cookieOwner = 'B';
    openAccountDialog();
    await vi.waitFor(() => expect(resolveRefresh).toBeTypeOf('function'));
    expect(document.getElementById('account-dialog-title-edit-label')?.textContent).toBe('A');
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('-');
    expect(requestedScopes).toEqual([STATS_SCOPE]);
    resolveRefresh(sessionResponse());
    await vi.waitFor(() =>
      expect(document.getElementById('account-stats-session-count')?.textContent).toBe('987'),
    );
    expect(document.getElementById('account-dialog-title-edit-label')?.textContent).toBe('B');
    expect(requestedScopes).toEqual([STATS_SCOPE, 'n'.repeat(43)]);
  });

  it.each(['pending', 'deferred'] as const)(
    'offers incomplete B its own prompt after incomplete A was %s, preserving same-scope Later',
    async (firstPrompt) => {
      let cookieScope = STATS_SCOPE;
      vi.mocked(fetch).mockImplementation(async () =>
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: '', profileComplete: false },
          statsScope: cookieScope,
        }),
      );
      vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' });
      let firstSignal: AbortSignal | undefined;
      if (firstPrompt === 'pending') {
        vi.mocked(showDialog).mockImplementationOnce(
          (options) =>
            new Promise((resolve) => {
              if (typeof options !== 'object') throw new Error('expected dialog options');
              firstSignal = options.signal;
              firstSignal?.addEventListener('abort', () => resolve({ action: 'superseded' }), {
                once: true,
              });
            }),
        );
      }
      initAccount();
      await vi.waitFor(() => expect(showDialog).toHaveBeenCalledTimes(1));
      const predecessor = firstPrompt === 'pending' ? requestAccountNicknameChange() : null;
      cookieScope = 'n'.repeat(43);
      await reconcileAccountLoginSession();
      await vi.waitFor(() => expect(showDialog).toHaveBeenCalledTimes(2));
      if (firstPrompt === 'pending') expect(firstSignal?.aborted).toBe(true);
      if (predecessor) await expect(predecessor).resolves.toBe('cancelled');
      await reconcileAccountLoginSession();
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      expect(showDialog).toHaveBeenCalledTimes(2);
    },
  );

  it.each(['rename', 'delete'])(
    'retires a pending %s confirmation after account replacement',
    async (action) => {
      vi.mocked(fetch).mockResolvedValue(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'First', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      );
      initAccount();
      await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
      let answer!: (result: { action: string; inputValue?: string }) => void;
      vi.mocked(showDialog).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const operation = action === 'rename' ? requestAccountNicknameChange() : null;
      if (action === 'delete') document.getElementById('btn-account-delete')!.click();
      const options = vi.mocked(showDialog).mock.calls.at(-1)![0];
      if (!options || typeof options === 'string') throw new Error('Expected dialog options');
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Second', profileComplete: true },
        statsScope: 'n'.repeat(43),
      });
      expect(options.signal?.aborted).toBe(true);
      vi.mocked(fetch).mockClear();
      answer({ action: 'ok', inputValue: 'OldIntent' });
      if (operation) expect(await operation).toBe('cancelled');
      else await Promise.resolve();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each(['rename', 'delete'])(
    'keeps a %s confirmation valid through a same-session refresh',
    async (action) => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === '/api/auth/session')
          return jsonResponse({
            configured: true,
            authenticated: true,
            account: { nickname: 'First', profileComplete: true },
            statsScope: STATS_SCOPE,
          });
        expect(new Headers(init?.headers).get('X-MXQR-Account-Expected-Scope')).toBe(STATS_SCOPE);
        return action === 'rename'
          ? jsonResponse({
              configured: true,
              authenticated: true,
              account: { nickname: 'NewName', profileComplete: true },
              statsScope: STATS_SCOPE,
            })
          : jsonResponse({ ok: true, pending: true }, 202);
      });
      vi.stubGlobal('fetch', fetchMock);
      initAccount();
      await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
      let answer!: (result: { action: string; inputValue?: string }) => void;
      vi.mocked(showDialog).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const operation = action === 'rename' ? requestAccountNicknameChange() : null;
      if (action === 'delete') document.getElementById('btn-account-delete')!.click();
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Refreshed', profileComplete: true },
        statsScope: STATS_SCOPE,
      });
      const options = vi.mocked(showDialog).mock.calls.at(-1)![0];
      if (!options || typeof options === 'string') throw new Error('Expected dialog options');
      expect(options.signal?.aborted).toBe(false);
      if (action === 'rename') await options.inputField?.submit?.('NewName');
      answer({ action: 'ok', inputValue: 'NewName' });
      if (operation) expect(await operation).toBe('completed');
      else await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(showToast).toHaveBeenCalledTimes(action === 'rename' ? 1 : 2);
    },
  );

  it.each(['rename', 'delete'])(
    'carries the %s intent fence while a changed cookie has not reached the UI',
    async (action) => {
      let serverScope = STATS_SCOPE;
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === '/api/auth/session')
          return jsonResponse({
            configured: true,
            authenticated: true,
            account: {
              nickname: serverScope === STATS_SCOPE ? 'First' : 'Second',
              profileComplete: true,
            },
            statsScope: serverScope,
          });
        expect(new Headers(init?.headers).get('X-MXQR-Account-Expected-Scope')).toBe(STATS_SCOPE);
        return jsonResponse({ error: 'ACCOUNT_SESSION_CHANGED' }, 409);
      });
      vi.stubGlobal('fetch', fetchMock);
      initAccount();
      await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
      if (action === 'rename') {
        vi.mocked(showDialog).mockImplementationOnce(answerNickname('OldIntent'));
      } else vi.mocked(showDialog).mockResolvedValueOnce({ action: 'ok' });
      serverScope = 'n'.repeat(43);
      if (action === 'rename') expect(await requestAccountNicknameChange()).toBe('error');
      else document.getElementById('btn-account-delete')!.click();
      await vi.waitFor(() => expect(getAccountSnapshot().account?.nickname).toBe('Second'));
      expect(showToast).toHaveBeenCalledWith(
        action === 'rename'
          ? "Couldn't update your account\nPlease try again"
          : DELETION_UNCONFIRMED,
      );
      expect(
        fetchMock.mock.calls.filter(([input]) => String(input) !== '/api/auth/session'),
      ).toHaveLength(1);
    },
  );

  it('fails closed without same-tab storage when the protected login popup is blocked', async () => {
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    vi.spyOn(window, 'open').mockReturnValue(null);

    await expect(requestAccountLoginPopup()).resolves.toBe('blocked');

    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
    expect(isUnloadExempt()).toBe(false);
  });

  it('resolves protected popup login only after a completed account profile exists', async () => {
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    const popup = {
      closed: false,
      focus: vi.fn(),
      location: { replace: vi.fn() },
      opener: window,
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);

    const login = requestAccountLoginPopup();
    let settled = false;
    const observedLogin = login.then((outcome) => {
      settled = true;
      return outcome;
    });
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: {
        nickname: '',
        profileComplete: false,
      },
      statsScope: null,
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: {
        nickname: 'Owner',
        profileComplete: true,
      },
      statsScope: null,
    });

    await expect(observedLogin).resolves.toBe('authenticated');
  });

  it('reuses the exact non-force popup reconciliation after completion auto-close', async () => {
    vi.useFakeTimers();
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    let resolveSession!: (response: Response) => void;
    const fetchMock = vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveSession = resolve;
      }),
    );
    let popupClosed = false;
    const replace = vi.fn();
    const popup = {
      get closed() {
        return popupClosed;
      },
      focus: vi.fn(),
      location: { replace },
      opener: window,
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);

    const login = requestAccountLoginPopup();
    const startUrl = String(replace.mock.calls[0]?.[0] || '');
    const returnTo = new URL(startUrl, window.location.origin).searchParams.get('returnTo') || '';
    const accountClient = new URL(returnTo, window.location.origin).searchParams.get(
      'accountClient',
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'refresh',
          accountAuth: 'success',
          id: 'result:non-force-deferred',
          accountClient,
        },
      }),
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    popupClosed = true;
    await vi.advanceTimersByTimeAsync(250);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getAccountSnapshot().status).toBe('anonymous');

    resolveSession(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Owner', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    await expect(login).resolves.toBe('authenticated');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getAccountSnapshot()).toMatchObject({
      status: 'authenticated',
      account: { nickname: 'Owner', profileComplete: true },
    });
  });

  it('returns an incomplete protected identity without a nickname prompt and can force the Google chooser again', async () => {
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null, statsScope: null }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Linked owner', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Linked owner', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Linked owner', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));

    let popupClosed = false;
    const replace = vi.fn();
    const firstPopup = {
      get closed() {
        return popupClosed;
      },
      focus: vi.fn(),
      location: { replace },
      opener: window,
    } as unknown as Window;
    // Browsers may reuse a still-open named completion window. The second
    // user gesture must nevertheless call window.open and navigate that shell
    // back through Google's explicit account chooser.
    const open = vi.spyOn(window, 'open').mockReturnValue(firstPopup);

    const firstLogin = requestAccountLoginPopup({ acceptIncompleteProfile: true });
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: null,
    });

    await expect(firstLogin).resolves.toBe('profile-incomplete');
    expect(showDialog).not.toHaveBeenCalled();

    // Cancelling the claim after this outcome must not allow a delayed
    // visibility/session notification to surface the generic nickname modal.
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: null,
    });
    await Promise.resolve();
    expect(showDialog).not.toHaveBeenCalled();

    vi.useFakeTimers();
    const switchedLogin = requestAccountLoginPopup({
      acceptIncompleteProfile: true,
      forceGoogleAccountChooser: true,
    });
    expect(open).toHaveBeenCalledTimes(2);
    expect(firstPopup.location.replace).toHaveBeenCalledTimes(2);
    expect(firstPopup.location.replace).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/auth/google/start?'),
    );

    let switchedSettled = false;
    const observedSwitchedLogin = switchedLogin.then((outcome) => {
      switchedSettled = true;
      return outcome;
    });
    // A duplicate refresh from the first OAuth completion must not be
    // mistaken for the forced chooser's result while that popup is live.
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: null,
    });
    await Promise.resolve();
    expect(switchedSettled).toBe(false);

    const switchedStartUrl = String(replace.mock.calls.at(-1)?.[0] || '');
    const switchedReturnTo =
      new URL(switchedStartUrl, window.location.origin).searchParams.get('returnTo') || '';
    const accountClient = new URL(switchedReturnTo, window.location.origin).searchParams.get(
      'accountClient',
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'refresh',
          accountAuth: 'success',
          id: 'result:protected-1234',
          accountClient,
        },
      }),
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    // A success marker only correlates the welcome. It must not settle the
    // protected authorization promise before the popup-close reconciliation.
    expect(switchedSettled).toBe(false);

    popupClosed = true;
    await vi.advanceTimersByTimeAsync(250);
    vi.useRealTimers();

    await expect(observedSwitchedLogin).resolves.toBe('authenticated');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getAccountSnapshot().account).toMatchObject({
      nickname: 'Linked owner',
      profileComplete: true,
    });
  });

  it('treats declining nickname completion as a cancelled protected login', async () => {
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: {
        nickname: '',
        profileComplete: false,
      },
      statsScope: null,
    });
    vi.mocked(showDialog).mockResolvedValueOnce({ action: 'secondary' });
    const open = vi.spyOn(window, 'open');

    await expect(requestAccountLoginPopup()).resolves.toBe('cancelled');

    expect(open).not.toHaveBeenCalled();
  });

  it('renders Google login and legal links for an anonymous configured app', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));

    openAccountDialog();

    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    expect(document.getElementById('btn-account-google')?.hidden).toBe(false);
    expect(document.getElementById('btn-account-google')?.getAttribute('href')).toContain(
      '/api/auth/google/start?returnTo=',
    );
    expect(document.getElementById('account-google-label')?.textContent).not.toBe('');
    expect(document.getElementById('account-legal-links')?.hidden).toBe(false);
    expect(document.getElementById('account-dialog-title')?.hidden).toBe(false);
    expect(document.getElementById('account-dialog-login-actions')?.hidden).toBe(false);
    expect(document.getElementById('account-dialog')?.dataset.accountView).toBe('login');
    expect(document.getElementById('account-dialog')?.getAttribute('aria-labelledby')).toBe(
      'account-dialog-title',
    );
    expect(document.getElementById('btn-account-title-edit')?.hidden).toBe(true);
    const close = document.getElementById('btn-account-login-close');
    expect(close?.hidden).toBe(false);
    expect(close?.textContent).toBe('Close');
    expect(close?.classList.contains('dialog-secondary')).toBe(true);
    expect(close?.classList.contains('dialog-primary')).toBe(false);
    expect(
      document.getElementById('btn-account-google')?.compareDocumentPosition(close as Node),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('shows a primary close action while account availability is loading', async () => {
    let resolveSession!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveSession = resolve;
      }),
    );
    initAccount();

    openAccountDialog();

    const close = document.getElementById('btn-account-login-close') as HTMLButtonElement;
    expect(getAccountSnapshot().status).toBe('loading');
    expect(document.getElementById('account-dialog-title')?.textContent).toBe('Account');
    expect(document.getElementById('account-dialog-login-actions')?.hidden).toBe(false);
    expect(document.getElementById('btn-account-google')?.hidden).toBe(true);
    expect(close.hidden).toBe(false);
    expect(close.classList.contains('dialog-primary')).toBe(true);
    expect(close.classList.contains('dialog-secondary')).toBe(false);

    close.click();
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );

    resolveSession(jsonResponse({ configured: true, authenticated: false, account: null }));
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
  });

  it('marks the waiting line while the account loads, and only then', async () => {
    // Owner rule (2026-10-29): the waiting line reads at the label weight
    // while it lasts (weight-role-contract.test.ts); the sign-in and
    // unavailable text stay body.
    let resolveSession!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveSession = resolve;
      }),
    );
    initAccount();

    openAccountDialog();

    const message = document.getElementById('account-dialog-message')!;
    expect(getAccountSnapshot().status).toBe('loading');
    expect(message.textContent).toBe('Please wait...');
    expect(message.hasAttribute('data-account-waiting')).toBe(true);

    resolveSession(jsonResponse({ configured: true, authenticated: false, account: null }));
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    await vi.waitFor(() => expect(message.textContent).not.toBe('Please wait...'));
    expect(message.hasAttribute('data-account-waiting')).toBe(false);
  });

  it('uses a completion popup from an installed PWA so an active room stays live', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    setState('setup.sessionStarted', true);
    const focus = vi.fn();
    const replace = vi.fn();
    const popup = {
      closed: false,
      focus,
      location: { replace },
      opener: window,
    } as unknown as Window;
    const open = vi.spyOn(window, 'open').mockReturnValue(popup);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    let preventedByAccountHandler = false;
    google.addEventListener('click', (event) => {
      preventedByAccountHandler = event.defaultPrevented;
      event.preventDefault();
    });
    google.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));

    expect(open).toHaveBeenCalledWith(
      'about:blank',
      expect.stringMatching(/^mxqr-google-login-/),
      expect.stringContaining('popup=yes'),
    );
    expect(replace).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\/api\/auth\/google\/start\?returnTo=%2Faccount-complete\.html%3FaccountClient%3D/,
      ),
    );
    expect(popup.opener).toBeNull();
    expect(focus).toHaveBeenCalledOnce();
    expect(preventedByAccountHandler).toBe(true);
  });

  it('falls back to ordinary same-tab navigation when an idle PWA popup is blocked', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    let preventedByAccountHandler = true;
    google.addEventListener('click', (event) => {
      preventedByAccountHandler = event.defaultPrevented;
      event.preventDefault();
    });
    const click = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    google.dispatchEvent(click);

    expect(open).toHaveBeenCalledOnce();
    expect(preventedByAccountHandler).toBe(false);
    expect(google.getAttribute('href')).toContain('returnTo=%2F');
  });

  it('keeps an active PWA room in place when the login popup is blocked', async () => {
    window.history.replaceState({}, '', '/?panel=connect#account');
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    setState('setup.sessionStarted', true);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    let preventedByAccountHandler = false;
    google.addEventListener('click', (event) => {
      preventedByAccountHandler = event.defaultPrevented;
    });
    const click = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    google.dispatchEvent(click);

    expect(open).toHaveBeenCalledOnce();
    expect(preventedByAccountHandler).toBe(true);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/?panel=connect#account',
    );
    expect(isUnloadExempt()).toBe(false);
    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.getItem('mxqr-account-welcome-intent-v1')).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
    expect(showToast).toHaveBeenCalledWith(
      'Your browser blocked the sign-in window\nAllow pop-ups and try again',
    );
  });

  it('keeps an active room in place when opening the login popup throws', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    setState('setup.sessionStarted', true);
    vi.spyOn(window, 'open').mockImplementation(() => {
      throw new Error('popup unavailable');
    });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    const click = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    google.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(isUnloadExempt()).toBe(false);
    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
    expect(showToast).toHaveBeenCalledWith("Couldn't sign in\nPlease try again");
  });

  it('closes a failed popup bootstrap without replacing an active room', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    setState('setup.sessionStarted', true);
    const close = vi.fn();
    const popup = {
      closed: false,
      close,
      focus: vi.fn(),
      location: {
        replace: vi.fn(() => {
          throw new Error('navigation unavailable');
        }),
      },
      opener: window,
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    const click = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    google.dispatchEvent(click);

    expect(close).toHaveBeenCalledOnce();
    expect(click.defaultPrevented).toBe(true);
    expect(isUnloadExempt()).toBe(false);
    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
    expect(showToast).toHaveBeenCalledWith("Couldn't sign in\nPlease try again");
  });

  it('preserves the PRO route in a PWA even before room context projection is ready', async () => {
    window.history.replaceState({}, '', '/000001?panel=connect#account');
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    vi.spyOn(window, 'open').mockReturnValue(null);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    let hrefAtActivation = '';
    google.addEventListener('click', (event) => {
      hrefAtActivation = google.getAttribute('href') || '';
      event.preventDefault();
    });
    google.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));

    const returnTo = new URL(hrefAtActivation, window.location.origin).searchParams.get('returnTo');
    expect(returnTo).toBe('/000001?panel=connect#account');
  });

  it('restores an anonymous PRO route when a closed PWA relaunches at the manifest start URL', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    rememberAccountLoginReturn('/000001?panel=connect#account', '000001');
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );

    initAccount();

    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/000001',
    );
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    expect(getAccountSnapshot().account).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).not.toBeNull();
  });

  it('leaves the room and return storage untouched when only the in-app modal is closed', async () => {
    window.history.replaceState({}, '', '/000001?panel=connect#account');
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    document.getElementById('btn-account-login-close')?.click();

    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/000001?panel=connect#account',
    );
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cleans a same-tab fallback marker when the OAuth anchor navigation is cancelled', async () => {
    window.history.replaceState({}, '', '/000001');
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    google.addEventListener('click', (event) => event.preventDefault());

    google.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));
    await Promise.resolve();

    expect(window.location.pathname).toBe('/000001');
    expect(isUnloadExempt()).toBe(false);
    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
  });

  it('keeps a slow same-tab OAuth navigation recoverable beyond two seconds', async () => {
    window.history.replaceState({}, '', '/000001');
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    // Keep jsdom on this document without cancelling the activation. The app's
    // cancellation microtask must therefore treat it like a slow, still-live
    // navigation rather than deleting its recovery state on elapsed time.
    google.addEventListener('click', () => google.removeAttribute('href'));

    vi.useFakeTimers();
    google.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(2_500);

    expect(isUnloadExempt()).toBe(true);
    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).not.toBeNull();
    expect(sessionStorage.getItem('mxqr-account-welcome-intent-v1')).not.toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).not.toBeNull();

    await vi.advanceTimersByTimeAsync(10 * 60 * 1000 - 2_500);
    expect(isUnloadExempt()).toBe(false);
    // The guard timer owns only the unload exemption. Stored recovery state is
    // independently validated and expired by the login-return parser.
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).not.toBeNull();
    vi.useRealTimers();
  });

  it('focuses one live login popup instead of overwriting its OAuth state', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    const focus = vi.fn();
    const popup = {
      closed: false,
      focus,
      location: { replace: vi.fn() },
      opener: window,
    } as unknown as Window;
    const open = vi.spyOn(window, 'open').mockReturnValue(popup);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;

    google.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));
    google.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));

    expect(open).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it('forces a session reconciliation when the login popup is manually closed', async () => {
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null }),
      );
    let popupClosed = false;
    const popup = {
      get closed() {
        return popupClosed;
      },
      focus: vi.fn(),
      location: { replace: vi.fn() },
      opener: window,
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();

    vi.useFakeTimers();
    document.getElementById('btn-account-google')?.click();
    popupClosed = true;
    await vi.advanceTimersByTimeAsync(250);
    vi.useRealTimers();

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(getAccountSnapshot().status).toBe('anonymous');
  });

  it('restores the login dialog after a same-tab PWA cancellation and removes only its marker', async () => {
    window.history.replaceState({}, '', '/000001?panel=chat&accountAuth=cancelled#messages');
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );

    initAccount();

    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/000001?panel=chat#messages',
    );
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    expect(showToast).toHaveBeenCalledWith('Sign-in was cancelled');
  });

  it('deduplicates popup auth errors delivered over multiple completion channels', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    const focus = vi.fn();
    const replace = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({
      closed: false,
      focus,
      location: { replace },
      opener: window,
    } as unknown as Window);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    document.getElementById('btn-account-google')?.click();
    const startUrl = String(replace.mock.calls[0]?.[0] || '');
    const returnTo = new URL(startUrl, window.location.origin).searchParams.get('returnTo') || '';
    const accountClient = new URL(returnTo, window.location.origin).searchParams.get(
      'accountClient',
    );
    const data = {
      type: 'refresh',
      accountAuth: 'error',
      id: 'result:dedupe-1234',
      accountClient,
    };

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: { ...data, id: 'result:another-tab', accountClient: 'another-tab-client' },
      }),
    );
    expect(showToast).not.toHaveBeenCalled();

    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, data }));
    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, data }));

    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Couldn't sign in\nPlease try again");
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    // The first unrelated same-origin refresh starts immediately. The two
    // matching completion messages arrive while it is in flight and coalesce
    // into one follow-up refresh, which must settle before test teardown.
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  });

  it('welcomes an existing user once after this tab completes popup OAuth', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null, statsScope: null }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Minsu', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Minsu', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      );
    const replace = vi.fn();
    let popupClosed = false;
    vi.spyOn(window, 'open').mockReturnValue({
      get closed() {
        return popupClosed;
      },
      focus: vi.fn(),
      location: { replace },
      opener: window,
    } as unknown as Window);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));

    document.getElementById('btn-account-google')?.click();
    const startUrl = String(replace.mock.calls[0]?.[0] || '');
    const returnTo = new URL(startUrl, window.location.origin).searchParams.get('returnTo') || '';
    const accountClient = new URL(returnTo, window.location.origin).searchParams.get(
      'accountClient',
    );
    const data = {
      type: 'refresh',
      accountAuth: 'success',
      id: 'result:welcome-1234',
      accountClient,
    };

    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, data }));
    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, data }));
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'mxqr-account-refresh',
        newValue: JSON.stringify(data),
      }),
    );

    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith('Welcome back\nMinsu', { givesWay: true }),
    );
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);

    popupClosed = true;
    await vi.advanceTimersByTimeAsync(250);
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('does not welcome this tab after another tab completes OAuth', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null, statsScope: null }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Minsu', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'refresh',
          accountAuth: 'success',
          id: 'result:external-1234',
          accountClient: 'another-tab-client',
        },
      }),
    );

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    expect(showToast).not.toHaveBeenCalled();
  });

  it('consumes a popup welcome intent when the new account profile is incomplete', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null, statsScope: null }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: '', profileComplete: false },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: '', profileComplete: false },
          statsScope: STATS_SCOPE,
        }),
      );
    const replace = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({
      closed: false,
      focus: vi.fn(),
      location: { replace },
      opener: window,
    } as unknown as Window);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    document.getElementById('btn-account-google')?.click();
    const startUrl = String(replace.mock.calls[0]?.[0] || '');
    const returnTo = new URL(startUrl, window.location.origin).searchParams.get('returnTo') || '';
    const accountClient = new URL(returnTo, window.location.origin).searchParams.get(
      'accountClient',
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'refresh',
          accountAuth: 'success',
          id: 'result:new-account-1234',
          accountClient,
        },
      }),
    );

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    expect(getAccountSnapshot().account?.profileComplete).toBe(false);
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'New nickname', profileComplete: true },
      statsScope: STATS_SCOPE,
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not defer a failed post-OAuth classification until a later recovery', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null, statsScope: null }),
      )
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockRejectedValueOnce(new TypeError('offline'));
    const replace = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({
      closed: false,
      focus: vi.fn(),
      location: { replace },
      opener: window,
    } as unknown as Window);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    document.getElementById('btn-account-google')?.click();
    const startUrl = String(replace.mock.calls[0]?.[0] || '');
    const returnTo = new URL(startUrl, window.location.origin).searchParams.get('returnTo') || '';
    const accountClient = new URL(returnTo, window.location.origin).searchParams.get(
      'accountClient',
    );

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'refresh',
          accountAuth: 'success',
          id: 'result:offline-1234',
          accountClient,
        },
      }),
    );

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Minsu', profileComplete: true },
      statsScope: STATS_SCOPE,
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('clears a failed welcome intent even when an older authenticated snapshot stays visible', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Old account', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockRejectedValueOnce(new TypeError('offline'));
    const replace = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({
      closed: false,
      focus: vi.fn(),
      location: { replace },
      opener: window,
    } as unknown as Window);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    let loginError: unknown = null;
    requestAccountLoginPopup({ forceGoogleAccountChooser: true }).then(undefined, (error) => {
      loginError = error;
    });
    const startUrl = String(replace.mock.calls[0]?.[0] || '');
    const returnTo = new URL(startUrl, window.location.origin).searchParams.get('returnTo') || '';
    const accountClient = new URL(returnTo, window.location.origin).searchParams.get(
      'accountClient',
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: {
          type: 'refresh',
          accountAuth: 'success',
          id: 'result:authenticated-offline-1234',
          accountClient,
        },
      }),
    );

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(getAccountSnapshot().account?.nickname).toBe('Old account');
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Later recovery', profileComplete: true },
      statsScope: STATS_SCOPE,
    });
    expect(loginError).toBeNull();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('welcomes an existing user after an armed same-tab OAuth success return', async () => {
    sessionStorage.setItem(
      'mxqr-account-welcome-intent-v1',
      JSON.stringify({ createdAt: Date.now() }),
    );
    window.history.replaceState({}, '', '/?panel=connect&accountAuth=success#account');
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );

    initAccount();

    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith('Welcome back\nMinsu', { givesWay: true }),
    );
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/?panel=connect#account',
    );
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('mxqr-account-welcome-intent-v1')).toBeNull();
  });

  it('reconciles but does not welcome from an unarmed same-tab success URL', async () => {
    window.history.replaceState({}, '', '/?accountAuth=success');
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );

    initAccount();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('consumes an expired same-tab welcome intent without showing a toast', async () => {
    sessionStorage.setItem(
      'mxqr-account-welcome-intent-v1',
      JSON.stringify({ createdAt: Date.now() - 10 * 60 * 1000 - 1 }),
    );
    window.history.replaceState({}, '', '/?accountAuth=success');
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );

    initAccount();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    expect(showToast).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('mxqr-account-welcome-intent-v1')).toBeNull();
  });

  it('does not welcome an existing user during an ordinary session restore', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );

    initAccount();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    expect(showToast).not.toHaveBeenCalled();
  });

  it('fails open when the account endpoint is unavailable', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    initAccount();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    openAccountDialog();

    expect(document.getElementById('account-dialog-message')?.textContent).toContain(
      'temporarily unavailable',
    );
    expect(document.getElementById('account-dialog-title')?.textContent).toBe('Account');
    expect(document.getElementById('btn-account-google')?.hidden).toBe(true);
    const actions = document.getElementById('account-dialog-login-actions')!;
    expect(actions.hidden).toBe(false);
    // Owner report (2026-10-28): this view offered only Retry. It is a pair
    // now, Close on the left and Retry on the right, laid out by the shared
    // adaptive action group.
    expect(actions.classList.contains('adaptive-action-group')).toBe(true);
    const close = document.getElementById('btn-account-login-close') as HTMLButtonElement;
    const retry = document.getElementById('btn-account-login-retry') as HTMLButtonElement;
    expect(close.hidden).toBe(false);
    expect(close.textContent).toBe('Close');
    expect(close.classList.contains('dialog-secondary')).toBe(true);
    expect(close.classList.contains('dialog-primary')).toBe(false);
    expect(retry.hidden).toBe(false);
    expect(retry.disabled).toBe(false);
    expect(retry.textContent).toBe('Retry');
    expect(retry.classList.contains('dialog-primary')).toBe(true);
    expect(close.compareDocumentPosition(retry)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await Promise.resolve();
    expect(document.activeElement).toBe(retry);
  });

  it('closes the unavailable view with its Close action without retrying', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    const calls = vi.mocked(fetch).mock.calls.length;
    openAccountDialog();

    document.getElementById('btn-account-login-close')?.click();

    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
  });

  it('keeps Close working while a retry reads, without taking focus back afterwards', async () => {
    let rejectRetry!: (error: unknown) => void;
    vi.mocked(fetch)
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockReturnValueOnce(
        new Promise<Response>((_resolve, reject) => {
          rejectRetry = reject;
        }),
      )
      .mockRejectedValue(new TypeError('offline'));
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    const opener = document.getElementById('opener') as HTMLButtonElement;
    opener.focus();
    openAccountDialog();
    const close = document.getElementById('btn-account-login-close') as HTMLButtonElement;
    const retry = document.getElementById('btn-account-login-retry') as HTMLButtonElement;

    retry.click();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    // Only Retry waits: it keeps its label, and Close stays usable on the left.
    // The message keeps the unavailable text, which is not a waiting line.
    const message = document.getElementById('account-dialog-message')!;
    expect(message.textContent).toContain('temporarily unavailable');
    expect(message.hasAttribute('data-account-waiting')).toBe(false);
    expect(retry.hidden).toBe(false);
    expect(retry.disabled).toBe(true);
    expect(retry.getAttribute('aria-busy')).toBe('true');
    expect(retry.textContent).toBe('Retry');
    expect(close.hidden).toBe(false);
    expect(close.disabled).toBe(false);
    expect(close.textContent).toBe('Close');
    expect(document.getElementById('account-dialog')?.getAttribute('aria-busy')).toBe('false');

    close.click();
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
    expect(document.activeElement).toBe(opener);

    rejectRetry(new TypeError('offline'));
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    await vi.waitFor(() => expect(retry.disabled).toBe(false));
    await Promise.resolve();
    expect(retry.hasAttribute('aria-busy')).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it.each(['login', 'unavailable'] as const)(
    'stays open when the backdrop around the %s view is clicked',
    async (view) => {
      if (view === 'login') {
        vi.mocked(fetch).mockResolvedValue(
          jsonResponse({ configured: true, authenticated: false, account: null }),
        );
      } else {
        vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
      }
      initAccount();
      await vi.waitFor(() =>
        expect(getAccountSnapshot().status).toBe(view === 'login' ? 'anonymous' : 'unavailable'),
      );
      openAccountDialog();
      const overlay = document.getElementById('account-dialog-overlay')!;

      // Policy (2026-10-28): a modal never closes on an outside click or tap.
      overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

      expect(overlay.classList.contains('show')).toBe(true);
      expect(overlay.getAttribute('aria-hidden')).toBe('false');
    },
  );

  // A press on the backdrop moves focus off the dialog to the page body,
  // where a listener on the overlay never hears the key. Back still closes
  // the dialog from there, and Escape behaves exactly like Back (owner
  // decision 2026-10-28).
  it('closes the unavailable view on Escape after a backdrop click, as Back does', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    const opener = document.getElementById('opener') as HTMLButtonElement;
    opener.focus();
    openAccountDialog();
    await Promise.resolve();
    const overlay = document.getElementById('account-dialog-overlay')!;

    pressBackdrop(overlay);
    expect(overlay.classList.contains('show')).toBe(true);
    expect(document.activeElement).toBe(document.body);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(overlay.classList.contains('show')).toBe(false);
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(opener);
  });

  it('offers an explicit retry and restores sign-in without closing the dialog', async () => {
    vi.mocked(fetch)
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null, statsScope: null }),
      );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    openAccountDialog();

    document.getElementById('btn-account-login-retry')?.click();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    expect(document.getElementById('btn-account-google')?.hidden).toBe(false);
  });

  it('re-enables and refocuses explicit retry when recovery still fails', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('unavailable'));
    openAccountDialog();
    const retry = document.getElementById('btn-account-login-retry') as HTMLButtonElement;

    retry.click();

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(retry.disabled).toBe(false));
    expect(retry.textContent).toBe('Retry');
    expect(document.activeElement).toBe(retry);
    // The view looks the same as before the press, so the result is said.
    expect(showToast).toHaveBeenCalledWith("Sign-in still isn't available\nPlease try again later");
  });

  it('keeps the sign-in button while a known signed-out answer is read again', async () => {
    let answer!: (response: Response) => void;
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ configured: true, authenticated: false, account: null }),
      )
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
      );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    expect(google.hidden).toBe(false);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(getAccountSnapshot().status).toBe('anonymous');
    expect(google.hidden).toBe(false);

    answer(jsonResponse({ configured: true, authenticated: false, account: null }));
    await vi.waitFor(() => expect(google.hidden).toBe(false));
  });

  it('signs out of a login the server no longer has', async () => {
    const calls: string[] = [];
    vi.mocked(fetch).mockImplementation(async (input) => {
      calls.push(String(input));
      return String(input) === '/api/auth/logout'
        ? jsonResponse({ error: 'AUTH_REQUIRED' }, 401)
        : jsonResponse({
            configured: true,
            authenticated: true,
            account: { nickname: 'Minsu', profileComplete: true },
            statsScope: STATS_SCOPE,
          });
    });
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({ status: 'uncertain' });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    openAccountDialog();
    document.getElementById('btn-account-logout')!.click();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    await vi.waitFor(() =>
      expect(document.getElementById('account-dialog-overlay')!.classList.contains('show')).toBe(
        false,
      ),
    );
    expect(calls).toContain('/api/auth/logout');
    expect(showToast).not.toHaveBeenCalled();
  });

  it('leaves with the account view it showed after a log out', async () => {
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input) === '/api/auth/logout'
        ? jsonResponse({ ok: true })
        : jsonResponse({
            configured: true,
            authenticated: true,
            account: { nickname: 'Minsu', profileComplete: true },
            statsScope: STATS_SCOPE,
          }),
    );
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({ status: 'uncertain' });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    openAccountDialog();
    const overlay = document.getElementById('account-dialog-overlay')!;
    overlay.style.transitionProperty = 'opacity';
    overlay.style.transitionDuration = '0.2s';
    document.getElementById('btn-account-logout')!.click();
    await vi.waitFor(() => expect(overlay.classList.contains('show')).toBe(false));

    // Fading out: the sign-in button and the shorter window never flash by.
    expect(getAccountSnapshot().status).toBe('anonymous');
    expect(document.getElementById('btn-account-google')!.hidden).toBe(true);
    expect(document.getElementById('account-dialog-stats')!.hidden).toBe(false);
    expect(document.getElementById('account-dialog-title-edit-label')!.textContent).toBe('Minsu');

    await whenBackSurfaceSettled();
    expect(document.getElementById('btn-account-google')!.hidden).toBe(false);
    expect(document.getElementById('account-dialog-stats')!.hidden).toBe(true);
  });

  it('says that a login ended when the server refuses it, and shows sign-in', async () => {
    let alive = true;
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        return jsonResponse(
          alive
            ? {
                configured: true,
                authenticated: true,
                account: { nickname: 'Minsu', profileComplete: true },
                statsScope: STATS_SCOPE,
              }
            : { configured: true, authenticated: false, account: null, statsScope: null },
        );
      }
      return jsonResponse({ error: 'AUTH_REQUIRED' }, 401);
    });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    alive = false;
    openAccountDialog();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    expect(showToast).toHaveBeenCalledExactlyOnceWith(
      'Your sign-in has ended\nPlease sign in again',
    );
    expect(document.getElementById('btn-account-google')!.hidden).toBe(false);
  });

  it('does not save a nickname box that was left as it was filled', async () => {
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'OldName', profileComplete: true },
      statsScope: STATS_SCOPE,
    });
    vi.mocked(showDialog).mockImplementationOnce(async (options) => {
      // Another device changed the nickname while the box was open.
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'NewName', profileComplete: true },
        statsScope: STATS_SCOPE,
      });
      return answerNickname('OldName')(options);
    });

    await expect(requestAccountNicknameChange()).resolves.toBe('completed');
    expect(fetch).not.toHaveBeenCalled();
    expect(getAccountSnapshot().account?.nickname).toBe('NewName');
  });

  it('shows an authenticated nickname and restores focus after close', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    const opener = document.getElementById('opener') as HTMLButtonElement;
    opener.focus();

    openAccountDialog();
    expect(document.getElementById('account-dialog-title')?.textContent).toBe('Minsu');
    expect(document.getElementById('account-dialog-title')?.hidden).toBe(true);
    expect(document.getElementById('account-dialog-title-edit-label')?.textContent).toBe('Minsu');
    expect(document.getElementById('account-dialog')?.getAttribute('aria-labelledby')).toBe(
      'account-dialog-title-edit-label',
    );
    expect(document.getElementById('account-dialog-content')?.hidden).toBe(true);
    expect(document.getElementById('account-dialog-login-actions')?.hidden).toBe(true);
    expect(document.getElementById('account-dialog')?.dataset.accountView).toBe('account');
    expect(document.getElementById('account-dialog-actions')?.hidden).toBe(false);
    const titleEdit = document.getElementById('btn-account-title-edit') as HTMLButtonElement;
    expect(titleEdit.disabled).toBe(false);
    expect(titleEdit.hidden).toBe(false);
    expect(titleEdit.getAttribute('aria-label')).toBe('Change nickname');
    expect(document.getElementById('account-dialog-title-edit-icon')?.hasAttribute('hidden')).toBe(
      false,
    );
    const centerClose = document.getElementById('btn-account-center-close') as HTMLButtonElement;
    expect(centerClose.textContent).toBe('Close');
    expect(centerClose.classList.contains('dialog-primary')).toBe(true);

    centerClose.click();
    expect(document.activeElement).toBe(opener);
  });

  it('opens nickname editing from the account title and removes the account modal first', async () => {
    vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' });
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    openAccountDialog();
    document.getElementById('account-dialog-title-edit-label')?.click();

    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
    await vi.waitFor(() => expect(showDialog).toHaveBeenCalledOnce());
    expect(showDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.any(Function),
        inputField: expect.objectContaining({ defaultValue: 'Minsu' }),
      }),
    );
  });

  it.each([
    ['de-DE', '12.345', '9.876'],
    // The rest of the app writes 1, 2, 3 in Persian too.
    ['fa', '12,345', '9,876'],
  ])(
    'loads and formats account statistics in %s only when a completed account opens the dialog',
    async (documentLanguage, sessions, tracks) => {
      let resolveStats: ((response: Response) => void) | null = null;
      vi.mocked(fetch)
        .mockResolvedValueOnce(
          jsonResponse({
            configured: true,
            authenticated: true,
            statsScope: STATS_SCOPE,
            account: { nickname: 'Minsu', profileComplete: true },
          }),
        )
        .mockImplementationOnce(
          () =>
            new Promise<Response>((resolve) => {
              resolveStats = resolve;
            }),
        );
      initAccount();
      await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(document.getElementById('account-dialog-stats')?.hidden).toBe(false);
      expect(flushAccountActivityStatsForRead).not.toHaveBeenCalled();

      document.documentElement.lang = documentLanguage;
      openAccountDialog();

      expect(document.getElementById('account-dialog-stats')?.hidden).toBe(false);
      expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
        'true',
      );
      expect(document.getElementById('account-stats-session-count')?.textContent).toBe('-');
      expect(document.getElementById('account-stats-listening-time')?.textContent).toBe('-');
      expect(document.getElementById('account-stats-track-count')?.textContent).toBe('-');
      await vi.waitFor(() => expect(flushAccountActivityStatsForRead).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(resolveStats).not.toBeNull());

      resolveStats!(
        jsonResponse({
          stats: {
            sessionCount: 12_345,
            listeningSeconds: 3_661,
            trackCount: 9_876,
          },
        }),
      );

      await vi.waitFor(() =>
        expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
          'false',
        ),
      );
      expect(document.getElementById('account-stats-session-count')?.textContent).toBe(sessions);
      expect(document.getElementById('account-stats-listening-time')?.textContent).toBe(
        '1 hr 1 min',
      );
      expect(document.getElementById('account-stats-track-count')?.textContent).toBe(tracks);
      expect(document.getElementById('account-stats-sessions-label')?.textContent).toBe(
        'Sessions joined',
      );
      expect(document.getElementById('account-stats-listening-label')?.textContent).toBe(
        'Listening time',
      );
      expect(document.getElementById('account-stats-tracks-label')?.textContent).toBe(
        'Media played',
      );
      expect(document.getElementById('account-dialog-actions')?.hidden).toBe(false);
    },
  );

  it('counts account statistics up smoothly before settling on the exact values', async () => {
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    const requestAnimationFrameMock = vi.fn((callback: FrameRequestCallback) => {
      const frameId = nextFrameId++;
      pendingFrames.set(frameId, callback);
      return frameId;
    });
    const cancelAnimationFrameMock = vi.fn((frameId: number) => {
      pendingFrames.delete(frameId);
    });
    vi.stubGlobal('requestAnimationFrame', requestAnimationFrameMock);
    vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrameMock);
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    );
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({
      status: 'updated',
      stats: { sessionCount: 14, listeningSeconds: 9_540, trackCount: 53 },
    });
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        statsScope: STATS_SCOPE,
        account: { nickname: 'Minsu', profileComplete: true },
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    openAccountDialog();

    await vi.waitFor(() => expect(requestAnimationFrameMock).toHaveBeenCalledOnce());
    expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe('true');
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('0');
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe('0 hr 0 min');
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('0');

    const runNextFrame = (now: number): void => {
      const nextFrame = pendingFrames.entries().next().value as
        [number, FrameRequestCallback] | undefined;
      expect(nextFrame).toBeDefined();
      if (!nextFrame) return;
      pendingFrames.delete(nextFrame[0]);
      nextFrame[1](now);
    };

    runNextFrame(100);
    runNextFrame(220);
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('3');
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe(
      '0 hr 30 min',
    );
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('10');

    runNextFrame(500);
    const intermediateSessions = Number(
      document.getElementById('account-stats-session-count')?.textContent,
    );
    const intermediateTracks = Number(
      document.getElementById('account-stats-track-count')?.textContent,
    );
    expect(intermediateSessions).toBeGreaterThan(0);
    expect(intermediateSessions).toBeLessThan(14);
    expect(intermediateTracks).toBeGreaterThan(0);
    expect(intermediateTracks).toBeLessThan(53);
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe(
      '1 hr 28 min',
    );

    runNextFrame(1_180);

    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('14');
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe(
      '2 hr 37 min',
    );
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('52');
    expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe('true');

    runNextFrame(1_300);

    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('14');
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe(
      '2 hr 39 min',
    );
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('53');
    expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
      'false',
    );
    expect(pendingFrames.size).toBe(0);

    document.getElementById('btn-account-center-close')?.click();
    openAccountDialog();
    await vi.waitFor(() => expect(requestAnimationFrameMock).toHaveBeenCalledTimes(6));
    expect(pendingFrames.size).toBe(1);

    document.getElementById('btn-account-center-close')?.click();

    expect(cancelAnimationFrameMock).toHaveBeenCalledOnce();
    expect(pendingFrames.size).toBe(0);
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
    expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
      'false',
    );
  });

  it('keeps one count-up when refreshed stats and a fresh profile object arrive', async () => {
    const pendingFrames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    const requestAnimationFrameMock = vi.fn((callback: FrameRequestCallback) => {
      const frameId = nextFrameId++;
      pendingFrames.set(frameId, callback);
      return frameId;
    });
    const cancelAnimationFrameMock = vi.fn((frameId: number) => {
      pendingFrames.delete(frameId);
    });
    vi.stubGlobal('requestAnimationFrame', requestAnimationFrameMock);
    vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrameMock);
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    );

    const statsScope = 's'.repeat(43);
    type FlushResult = Awaited<ReturnType<typeof flushAccountActivityStatsForRead>>;
    let resolveRefreshedStats!: (result: FlushResult) => void;
    const refreshedStats = new Promise<FlushResult>((resolve) => {
      resolveRefreshedStats = resolve;
    });
    vi.mocked(flushAccountActivityStatsForRead)
      .mockResolvedValueOnce({
        status: 'updated',
        stats: { sessionCount: 8, listeningSeconds: 3_600, trackCount: 20 },
      })
      .mockReturnValueOnce(refreshedStats);
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        statsScope,
        account: { nickname: 'Minsu', profileComplete: true },
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    const runNextFrame = (now: number): void => {
      const nextFrame = pendingFrames.entries().next().value as
        [number, FrameRequestCallback] | undefined;
      expect(nextFrame).toBeDefined();
      if (!nextFrame) return;
      pendingFrames.delete(nextFrame[0]);
      nextFrame[1](now);
    };

    openAccountDialog();
    await vi.waitFor(() => expect(requestAnimationFrameMock).toHaveBeenCalledOnce());
    runNextFrame(100);
    runNextFrame(1_300);
    document.getElementById('btn-account-center-close')?.click();

    openAccountDialog();
    await vi.waitFor(() => expect(flushAccountActivityStatsForRead).toHaveBeenCalledTimes(2));
    expect(requestAnimationFrameMock).toHaveBeenCalledTimes(3);
    runNextFrame(2_000);
    runNextFrame(2_300);
    const countBeforeRefresh = document.getElementById('account-stats-session-count')?.textContent;
    expect(Number(countBeforeRefresh)).toBeGreaterThan(0);

    resolveRefreshedStats({
      status: 'updated',
      stats: { sessionCount: 12, listeningSeconds: 7_200, trackCount: 30 },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(document.getElementById('account-stats-session-count')?.textContent).toBe(
      countBeforeRefresh,
    );
    expect(requestAnimationFrameMock).toHaveBeenCalledTimes(5);
    expect(cancelAnimationFrameMock).not.toHaveBeenCalled();

    applyAccountSession({
      configured: true,
      authenticated: true,
      statsScope,
      account: { nickname: 'Minsu', profileComplete: true },
    });

    expect(flushAccountActivityStatsForRead).toHaveBeenCalledTimes(2);
    expect(requestAnimationFrameMock).toHaveBeenCalledTimes(5);
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe(
      countBeforeRefresh,
    );

    runNextFrame(3_200);
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('12');
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe('2 hr 0 min');
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('30');
    expect(pendingFrames.size).toBe(0);
  });

  it('shows final account statistics immediately when reduced motion is preferred', async () => {
    const requestAnimationFrameMock = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', requestAnimationFrameMock);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' })),
    );
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({
      status: 'updated',
      stats: { sessionCount: 14, listeningSeconds: 9_540, trackCount: 53 },
    });
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        statsScope: STATS_SCOPE,
        account: { nickname: 'Minsu', profileComplete: true },
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    openAccountDialog();

    await vi.waitFor(() =>
      expect(document.getElementById('account-stats-session-count')?.textContent).toBe('14'),
    );
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe(
      '2 hr 39 min',
    );
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('53');
    expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
      'false',
    );
    expect(requestAnimationFrameMock).not.toHaveBeenCalled();
  });

  it('uses the PATCH aggregate directly without a redundant GET', async () => {
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({
      status: 'updated',
      stats: { sessionCount: 3, listeningSeconds: 42, trackCount: 7 },
    });
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        statsScope: STATS_SCOPE,
        account: { nickname: 'Minsu', profileComplete: true },
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    openAccountDialog();

    await vi.waitFor(() =>
      expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
        'false',
      ),
    );
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('3');
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe('42 sec');
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('7');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not stack a second network timeout after an uncertain activity write', async () => {
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({ status: 'uncertain' });
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    openAccountDialog();

    await vi.waitFor(() =>
      expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
        'false',
      ),
    );
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('-');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps unavailable statistics isolated as hyphen placeholders', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Minsu', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ error: 'unavailable' }, 503));
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    openAccountDialog();

    await vi.waitFor(() =>
      expect(document.getElementById('account-dialog-stats')?.getAttribute('aria-busy')).toBe(
        'false',
      ),
    );
    expect(document.getElementById('account-stats-session-count')?.textContent).toBe('-');
    expect(document.getElementById('account-stats-listening-time')?.textContent).toBe('-');
    expect(document.getElementById('account-stats-track-count')?.textContent).toBe('-');
    expect(document.getElementById('account-dialog-actions')?.hidden).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('moves focus from the hidden Google action to account actions after popup sign-in', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    await Promise.resolve();
    expect(document.activeElement).toBe(document.getElementById('btn-account-google'));

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Minsu', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    await Promise.resolve();

    expect(document.getElementById('btn-account-google')?.hidden).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('btn-account-title-edit'));
  });

  it('moves focus from Google to the primary close action if login becomes unavailable', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    await Promise.resolve();
    expect(document.activeElement).toBe(document.getElementById('btn-account-google'));

    applyAccountSession({
      configured: false,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    await Promise.resolve();

    const close = document.getElementById('btn-account-login-close') as HTMLButtonElement;
    expect(document.getElementById('btn-account-google')?.hidden).toBe(true);
    expect(close.classList.contains('dialog-primary')).toBe(true);
    expect(document.activeElement).toBe(close);
  });

  it('keeps focus on the button in use when the account is read again', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    openAccountDialog();
    await Promise.resolve();
    const edit = document.getElementById('btn-account-title-edit') as HTMLButtonElement;
    const logout = document.getElementById('btn-account-logout') as HTMLButtonElement;
    expect(document.activeElement).toBe(edit);
    const readAgain = () =>
      applyAccountSession({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      });

    // jsdom keeps focus on a hidden element, where Chromium moves it to the page.
    logout.focus();
    readAgain();
    logout.blur();
    await Promise.resolve();
    expect(document.activeElement).toBe(logout);

    // Someone who has moved on in between stays where they went.
    readAgain();
    edit.focus();
    await Promise.resolve();
    expect(document.activeElement).toBe(edit);
  });

  it('returns focus to the first opener after the open dialog is opened again', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    const opener = document.getElementById('opener') as HTMLButtonElement;
    opener.focus();
    openAccountDialog();
    await Promise.resolve();
    expect(document.activeElement).toBe(document.getElementById('btn-account-google'));

    // What a cancelled Google sign-in does.
    openAccountDialog();
    await Promise.resolve();
    document.getElementById('btn-account-login-close')!.click();

    expect(document.activeElement).toBe(opener);
  });

  it('repairs focus when an externally signed-out account hides the active action', async () => {
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({
      status: 'updated',
      stats: { sessionCount: 1, listeningSeconds: 1, trackCount: 1 },
    });
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    openAccountDialog();
    const remove = document.getElementById('btn-account-delete') as HTMLButtonElement;
    remove.focus();

    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    await Promise.resolve();

    expect(document.getElementById('account-dialog-actions')?.hidden).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('btn-account-google'));
  });

  it('shows safe in-progress copy when account deletion is accepted with 202', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === '/api/auth/session') {
        return jsonResponse({
          configured: true,
          authenticated: true,
          statsScope: STATS_SCOPE,
          account: { nickname: 'Minsu', profileComplete: true },
        });
      }
      if (path === '/api/auth/account') {
        expect(init?.method).toBe('DELETE');
        return jsonResponse({ ok: true, pending: true }, 202);
      }
      throw new Error(`unexpected request: ${path}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(showDialog).mockResolvedValueOnce({ action: 'ok' });
    const deleted = vi.fn();
    const pending = vi.fn();
    bus.on('account:deleted', deleted);
    bus.on('account:deletion-pending', pending);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    document.getElementById('btn-account-delete')?.click();

    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(
        'Your account is being deleted\nPRO permissions are being safely cleaned up, and deletion will finish automatically',
      ),
    );
    expect(deleted).not.toHaveBeenCalled();
    expect(pending).toHaveBeenCalledOnce();
    expect(getAccountSnapshot().status).toBe('anonymous');
  });

  it('says that the deletion runs until it says that it is done', async () => {
    let finish!: (response: Response) => void;
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input) === '/api/auth/session'
        ? jsonResponse({
            configured: true,
            authenticated: true,
            statsScope: STATS_SCOPE,
            account: { nickname: 'Minsu', profileComplete: true },
          })
        : new Promise<Response>((resolve) => {
            finish = resolve;
          }),
    );
    vi.mocked(showDialog).mockResolvedValueOnce({ action: 'ok' });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    document.getElementById('btn-account-delete')!.click();

    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    // It stays for as long as the request may take, until the answer replaces it.
    expect(showToast).toHaveBeenCalledExactlyOnceWith('Your account is being deleted', {
      durationMs: ACCOUNT_REQUEST_TIMEOUT_MS,
    });

    finish(jsonResponse({ ok: true }));
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));
    expect(showToast).toHaveBeenLastCalledWith('Your account was deleted');
  });

  it('asks for the deletion with a red button and the safe answer focused', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        statsScope: STATS_SCOPE,
        account: { nickname: 'Minsu', profileComplete: true },
      }),
    );
    vi.mocked(showDialog).mockResolvedValueOnce({ action: 'secondary' });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    document.getElementById('btn-account-delete')!.click();

    expect(showDialog).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        buttonText: 'Delete account',
        tone: 'danger',
        defaultFocus: 'secondary',
      }),
    );
  });

  it('asks to check, and checks itself, after a deletion whose answer was lost', async () => {
    let deleted = false;
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (String(input) === '/api/auth/account') {
        deleted = true;
        throw new TypeError('connection lost');
      }
      return deleted
        ? jsonResponse({ configured: true, authenticated: false, account: null })
        : jsonResponse({
            configured: true,
            authenticated: true,
            statsScope: STATS_SCOPE,
            account: { nickname: 'Minsu', profileComplete: true },
          });
    });
    vi.mocked(showDialog).mockResolvedValueOnce({ action: 'ok' });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    document.getElementById('btn-account-delete')!.click();

    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    expect(showToast).toHaveBeenLastCalledWith(DELETION_UNCONFIRMED);
  });

  it.each([
    ['logout', '[Account] Sign-out failed', 'Could not sign out\nPlease try again'],
    ['delete', '[Account] Account deletion failed', DELETION_UNCONFIRMED],
  ])('names the failed %s and logs its reason', async (action, line, toast) => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input) === '/api/auth/session'
        ? jsonResponse({
            configured: true,
            authenticated: true,
            statsScope: STATS_SCOPE,
            account: { nickname: 'Minsu', profileComplete: true },
          })
        : jsonResponse({ error: 'AUTH_TEMPORARILY_UNAVAILABLE' }, 503),
    );
    if (action === 'delete') vi.mocked(showDialog).mockResolvedValueOnce({ action: 'ok' });
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    document.getElementById(`btn-account-${action}`)!.click();

    await vi.waitFor(() => expect(showToast).toHaveBeenLastCalledWith(toast));
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      line,
      expect.objectContaining({ code: 'AUTH_TEMPORARILY_UNAVAILABLE', status: 503 }),
    );
  });

  it('logs the reason when the session read after a login window fails', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    const popup = {
      closed: false,
      focus: vi.fn(),
      location: { replace: vi.fn() },
      opener: window,
    };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    const login = requestAccountLoginPopup({ forceGoogleAccountChooser: true });

    popup.closed = true;
    await vi.advanceTimersByTimeAsync(250);

    await expect(login).resolves.toBe('error');
    expect(warn).toHaveBeenCalledWith(
      '[Account] Session read after sign-in failed',
      expect.objectContaining({ code: 'ACCOUNT_NETWORK_ERROR' }),
    );
  });

  it('owns a rejected delete-confirmation promise and restores the dialog pending state', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        statsScope: STATS_SCOPE,
        account: { nickname: 'Minsu', profileComplete: true },
      }),
    );
    vi.mocked(showDialog).mockRejectedValueOnce(new Error('dialog unavailable'));
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    document.getElementById('btn-account-delete')?.click();

    await vi.waitFor(() => expect(showToast).toHaveBeenCalledOnce());
    expect(document.getElementById('account-dialog')?.getAttribute('aria-busy')).toBe('false');
  });

  it('closes with Escape and restores focus to the element that opened it', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    const opener = document.getElementById('opener') as HTMLButtonElement;
    const overlay = document.getElementById('account-dialog-overlay') as HTMLElement;
    opener.focus();

    openAccountDialog();
    await Promise.resolve();
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    overlay.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(overlay.classList.contains('show')).toBe(false);
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab and Shift+Tab focus inside the open login dialog', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    const overlay = document.getElementById('account-dialog-overlay') as HTMLElement;
    const google = document.getElementById('btn-account-google') as HTMLAnchorElement;
    const terms = document.getElementById('account-terms') as HTMLAnchorElement;

    openAccountDialog();
    await Promise.resolve();
    expect(document.activeElement).toBe(google);

    // The terms link is last, after the privacy policy, matching Google's order.
    terms.focus();
    const forward = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    overlay.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(google);

    google.focus();
    const backward = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    overlay.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(terms);
  });

  it('keeps focus on the dialog while every account action is pending', async () => {
    let resolveLogout!: (response: Response) => void;
    vi.mocked(flushAccountActivityStatsForRead).mockResolvedValueOnce({
      status: 'updated',
      stats: { sessionCount: 1, listeningSeconds: 1, trackCount: 1 },
    });
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Minsu', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          resolveLogout = resolve;
        }),
      );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    const overlay = document.getElementById('account-dialog-overlay') as HTMLElement;
    const dialog = document.getElementById('account-dialog') as HTMLElement;

    openAccountDialog();
    document.getElementById('btn-account-logout')?.click();

    expect(dialog.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(dialog);
    const tab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    overlay.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dialog);

    resolveLogout(jsonResponse({ ok: true }));
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
  });

  it('opens login instead of a nickname editor for an anonymous user', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));

    await requestAccountNicknameChange();

    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );
    expect(document.getElementById('btn-account-google')?.hidden).toBe(false);
    expect(showDialog).not.toHaveBeenCalled();
  });

  it('persists a nickname through the account profile endpoint', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Old', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'New', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    await expect(updateCurrentAccountNickname('New')).resolves.toBe('New');

    expect(getAccountSnapshot().account?.nickname).toBe('New');
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/auth/profile',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('retires the whole nickname retry flow even if the original account session returns', async () => {
    const original = {
      configured: true,
      authenticated: true,
      account: { nickname: 'Old', profileComplete: true },
      statsScope: STATS_SCOPE,
    };
    applyAccountSession(original);
    let answer!: (result: { action: string; inputValue?: string }) => void;
    vi.mocked(showDialog).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ error: 'NICKNAME_TAKEN' }, 409));
    const operation = requestAccountNicknameChange();
    const options = vi.mocked(showDialog).mock.calls[0]?.[0];
    if (typeof options !== 'object') throw new Error('Expected dialog options');
    await expect(options.inputField?.submit?.('Taken')).resolves.toEqual(expect.any(Function));
    const joined = requestAccountNicknameChange();
    expect(joined).toBe(operation);
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    applyAccountSession(original);
    await expect(requestAccountNicknameChange()).resolves.toBe('cancelled');
    answer({ action: 'ok', inputValue: 'Retry' });
    expect(await operation).toBe('cancelled');
    expect(await joined).toBe('cancelled');
    expect(fetch).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    ['is taken', 409, 'NICKNAME_TAKEN', 'That nickname is already in use'],
    [
      'could not be saved',
      503,
      'AUTH_TEMPORARILY_UNAVAILABLE',
      "Couldn't update your account\nPlease try again",
    ],
  ])('keeps the typed nickname for another try when it %s', async (_, status, code, message) => {
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Old', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    const read = (text: string | (() => string) | null | undefined) =>
      typeof text === 'function' ? text() : text;
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse({ error: code }, status))
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Second', profileComplete: true },
          statsScope: 's'.repeat(43),
        }),
      );
    vi.mocked(showDialog).mockImplementationOnce(async (options) => {
      const field = typeof options === 'object' ? options.inputField : undefined;
      // Owner decision 2026-11-03: the refusal is the red line under the field,
      // and the hint stays the rule, so the first keystroke brings "Use up to
      // 12 characters" back. A toast would only say the same line again.
      expect(read(await field?.submit?.('First'))).toBe(message);
      expect(showToast).not.toHaveBeenCalled();
      expect(read(field?.hint)).toBe('Use up to 12 characters');
      expect(field?.preserveWhitespace).toBe(true);
      return answerNickname('Second')(options);
    });

    await expect(requestAccountNicknameChange()).resolves.toBe('completed');

    expect(showDialog).toHaveBeenCalledOnce();
    expect(getAccountSnapshot().account?.nickname).toBe('Second');
  });

  it('keeps first-login nickname setup retryable after a uniqueness collision', async () => {
    vi.mocked(showDialog).mockImplementationOnce(answerNickname('Taken', 'Free'));
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: '', profileComplete: false },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ error: 'NICKNAME_TAKEN' }, 409))
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: 'Free', profileComplete: true },
          statsScope: STATS_SCOPE,
        }),
      );

    initAccount();

    await vi.waitFor(() => expect(getAccountSnapshot().account?.nickname).toBe('Free'));
    expect(showDialog).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalledWith('That nickname is already in use');
  });

  it('says that a nickname is taken only in the window when a PRO room asks for one', async () => {
    const session = (nickname: string) => ({
      configured: true,
      authenticated: true,
      account: { nickname, profileComplete: nickname !== '' },
      statsScope: STATS_SCOPE,
    });
    applyAccountSession(session(''));
    vi.mocked(showDialog).mockImplementationOnce(answerNickname('Taken', 'Free'));
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse({ error: 'NICKNAME_TAKEN' }, 409))
      .mockResolvedValueOnce(jsonResponse(session('Free')));

    await expect(requestAccountLoginPopup()).resolves.toBe('authenticated');

    expect(showDialog).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalledWith('That nickname is already in use');
  });

  it('prompts once for an incomplete first-login profile without blocking the app', async () => {
    vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' });
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: '', profileComplete: false },
        statsScope: STATS_SCOPE,
      }),
    );

    initAccount();

    await vi.waitFor(() => expect(showDialog).toHaveBeenCalledTimes(1));
    expect(getAccountSnapshot().status).toBe('authenticated');
    expect(showToast).not.toHaveBeenCalled();
  });

  /** The nickname window as the mocked dialog received it. */
  function nicknameWindow() {
    const options = vi.mocked(showDialog).mock.calls.at(-1)?.[0];
    if (typeof options !== 'object') throw new Error('Expected dialog options');
    return options;
  }

  it('signs out from the nickname window of an account that has no nickname', async () => {
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: STATS_SCOPE,
    });
    let answer!: (result: { action: string }) => void;
    vi.mocked(showDialog).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse({ error: 'AUTH_TEMPORARILY_UNAVAILABLE' }, 503))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const operation = requestAccountNicknameChange();
    const { linkText, linkSubmit, secondaryText, signal } = nicknameWindow();
    expect([linkText, secondaryText].map((text) => (text as () => string)())).toEqual([
      'Sign out',
      'Later',
    ]);

    // A failed try says so and leaves the window for the next one.
    await expect(linkSubmit!()).resolves.toBe(false);
    expect(showToast).toHaveBeenCalledExactlyOnceWith('Could not sign out\nPlease try again');
    expect(getAccountSnapshot().status).toBe('authenticated');
    expect(signal!.aborted).toBe(false);

    await expect(linkSubmit!()).resolves.toBe(true);
    expect(getAccountSnapshot().status).toBe('anonymous');
    // The session behind the window is gone, so its signal closes it.
    expect(signal!.aborted).toBe(true);
    answer({ action: 'superseded' });
    await expect(operation).resolves.toBe('cancelled');
    expect(showToast).toHaveBeenCalledOnce();
    expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).toEqual([
      '/api/auth/logout',
      '/api/auth/logout',
    ]);
  });

  it('offers no sign-out in the window that changes a nickname', async () => {
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Minsu', profileComplete: true },
      statsScope: STATS_SCOPE,
    });
    vi.mocked(showDialog).mockResolvedValueOnce({ action: 'secondary' });
    await expect(requestAccountNicknameChange()).resolves.toBe('cancelled');
    expect(nicknameWindow()).not.toHaveProperty('linkText');
    expect(nicknameWindow()).not.toHaveProperty('linkSubmit');
  });

  it('ends a sign-in for a PRO room when the nickname window signs out', async () => {
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: STATS_SCOPE,
    });
    vi.mocked(showDialog).mockImplementationOnce(async (options) => {
      if (typeof options !== 'object') throw new Error('Expected dialog options');
      await options.linkSubmit!();
      return { action: 'superseded' };
    });
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ ok: true }));
    await expect(requestAccountLoginPopup()).resolves.toBe('cancelled');
    expect(getAccountSnapshot().status).toBe('anonymous');
    expect(showDialog).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each(['completed', 'cancelled', 'error'] as const)(
    'joins an automatic nickname prompt without OAuth and returns its %s result',
    async (outcome) => {
      let answer!: (result: { action: string; inputValue?: string }) => void;
      vi.mocked(showDialog).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      vi.mocked(fetch)
        .mockResolvedValueOnce(
          jsonResponse({
            configured: true,
            authenticated: true,
            account: { nickname: '', profileComplete: false },
            statsScope: STATS_SCOPE,
          }),
        )
        .mockResolvedValueOnce(
          outcome === 'error'
            ? jsonResponse({ error: 'ACCOUNT_SESSION_CHANGED' }, 409)
            : jsonResponse({
                configured: true,
                authenticated: true,
                account: { nickname: 'NewOwner', profileComplete: true },
                statsScope: STATS_SCOPE,
              }),
        );
      const open = vi.spyOn(window, 'open');
      initAccount();
      await vi.waitFor(() => expect(showDialog).toHaveBeenCalledOnce());
      const profile = requestAccountNicknameChange();
      const login = requestAccountLoginPopup();
      let settled = false;
      void login.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );
      await Promise.resolve();
      expect(settled).toBe(false);
      expect(showDialog).toHaveBeenCalledOnce();
      expect(open).not.toHaveBeenCalled();

      answer(
        outcome === 'cancelled'
          ? { action: 'secondary' }
          : await answerNickname('NewOwner')(vi.mocked(showDialog).mock.calls[0]?.[0]),
      );
      await expect(profile).resolves.toBe(outcome);
      await expect(login).resolves.toBe(outcome === 'completed' ? 'authenticated' : outcome);
      expect(showDialog).toHaveBeenCalledOnce();
      expect(open).not.toHaveBeenCalled();
      expect(
        vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/auth/profile'),
      ).toHaveLength(outcome === 'cancelled' ? 0 : 1);
      expect(getAccountSnapshot().account?.profileComplete).toBe(outcome === 'completed');
    },
  );

  it('joins nickname saving while its dialog waits without cancelling or posting twice', async () => {
    let finishSave!: (response: Response) => void;
    vi.mocked(showDialog).mockImplementationOnce(answerNickname('NewOwner'));
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          configured: true,
          authenticated: true,
          account: { nickname: '', profileComplete: false },
          statsScope: STATS_SCOPE,
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishSave = resolve;
        }),
      );
    const open = vi.spyOn(window, 'open');
    initAccount();
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenLastCalledWith(
        '/api/auth/profile',
        expect.objectContaining({ method: 'PATCH' }),
      ),
    );
    const completion = requestAccountLoginPopup();
    let settled = false;
    void completion.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(showDialog).toHaveBeenCalledOnce();

    finishSave(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'NewOwner', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    await expect(completion).resolves.toBe('authenticated');
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/auth/profile')).toHaveLength(
      1,
    );
    expect(showDialog).toHaveBeenCalledOnce();
  });

  it('replaces the popup-login dialog with the first nickname prompt instead of stacking modals', async () => {
    vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' });
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      true,
    );

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: 's'.repeat(43),
    });

    await vi.waitFor(() => expect(showDialog).toHaveBeenCalledTimes(1));
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
  });

  it('defers the first-login nickname prompt in a background tab until it becomes visible', async () => {
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' });
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: '', profileComplete: false },
        statsScope: STATS_SCOPE,
      }),
    );

    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    expect(showDialog).not.toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(showDialog).toHaveBeenCalledTimes(1));

    if (visibility) Object.defineProperty(document, 'visibilityState', visibility);
  });

  it('opens the nickname window instead of the account window until there is a nickname', async () => {
    const overlay = document.getElementById('account-dialog-overlay')!;
    const session = (nickname: string) =>
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname, profileComplete: nickname !== '' },
        statsScope: STATS_SCOPE,
      });
    vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' });
    vi.mocked(fetch).mockResolvedValueOnce(session(''));
    initAccount();
    await vi.waitFor(() => expect(showDialog).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));

    // Later, chosen again and again, only closes the nickname window.
    for (const press of [2, 3]) {
      await new Promise((resolve) => setTimeout(resolve));
      openAccountDialog();
      expect(showDialog).toHaveBeenCalledTimes(press);
      expect(showDialog).toHaveBeenLastCalledWith(
        expect.objectContaining({ inputField: expect.objectContaining({ defaultValue: '' }) }),
      );
      expect(overlay.classList.contains('show')).toBe(false);
    }
    expect(showToast).not.toHaveBeenCalled();

    // A saved nickname closes it as well; the next press has an account window.
    await new Promise((resolve) => setTimeout(resolve));
    vi.mocked(showDialog).mockImplementationOnce(answerNickname('Minsu'));
    vi.mocked(fetch).mockResolvedValueOnce(session('Minsu'));
    openAccountDialog();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledOnce());
    expect(overlay.classList.contains('show')).toBe(false);
    openAccountDialog();
    expect(overlay.classList.contains('show')).toBe(true);
    expect(showDialog).toHaveBeenCalledTimes(4);
  });

  it('replaces an open account window whole when its account loses the nickname', async () => {
    const opener = document.getElementById('opener')!;
    opener.focus();
    vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' });
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        configured: true,
        authenticated: true,
        account: { nickname: 'Minsu', profileComplete: true },
        statsScope: STATS_SCOPE,
      }),
    );
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('authenticated'));
    openAccountDialog();
    await Promise.resolve();

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: STATS_SCOPE,
    });

    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
    // It fades with the name it had, not with an empty title.
    expect(document.getElementById('account-dialog-title-edit-label')?.textContent).toBe('Minsu');
    expect(document.activeElement).toBe(opener);
    expect(showDialog).toHaveBeenCalledOnce();
  });

  it('closes the account window without a nickname prompt for a PRO room sign-in', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ configured: true, authenticated: false, account: null }),
    );
    vi.spyOn(window, 'open').mockReturnValue({
      closed: false,
      focus: vi.fn(),
      location: { replace: vi.fn() },
      opener: window,
    } as unknown as Window);
    initAccount();
    await vi.waitFor(() => expect(getAccountSnapshot().status).toBe('anonymous'));
    openAccountDialog();
    const login = requestAccountLoginPopup({ acceptIncompleteProfile: true });

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: STATS_SCOPE,
    });

    await expect(login).resolves.toBe('profile-incomplete');
    expect(document.getElementById('account-dialog-overlay')?.classList.contains('show')).toBe(
      false,
    );
    expect(showDialog).not.toHaveBeenCalled();
  });

  it('keeps account controls reachable in a short landscape viewport', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const dialogRules = stylesheet.match(/\.dialog\.account-dialog\s*\{([^}]*)\}/)?.[1] ?? '';
    const shownDialogRules =
      stylesheet.match(/\.account-dialog-overlay\.show\s+\.account-dialog\s*\{([^}]*)\}/)?.[1] ??
      '';
    const headerRules =
      stylesheet.match(/\.dialog\.account-dialog\s+\.account-dialog-header\s*\{([^}]*)\}/)?.[1] ??
      '';
    const contentRules = stylesheet.match(/\.account-dialog-content\s*\{([^}]*)\}/)?.[1] ?? '';
    const loginContentRules =
      stylesheet.match(
        /\.dialog\.account-dialog\[data-account-view='login'\]\s+\.account-dialog-content\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const loginActionsRules =
      stylesheet.match(/\.account-dialog-login-actions\s*\{([^}]*)\}/)?.[1] ?? '';
    const statsRules = stylesheet.match(/\.account-dialog-stats\s*\{([^}]*)\}/)?.[1] ?? '';
    const statRowRules = stylesheet.match(/\.account-dialog-stat-row\s*\{([^}]*)\}/)?.[1] ?? '';
    const statNameRules =
      [...stylesheet.matchAll(/\.account-dialog-stat-row dt\s*\{([^}]*)\}/g)].at(-1)?.[1] ?? '';
    const statValueRules =
      [...stylesheet.matchAll(/\.account-dialog-stat-row dd\s*\{([^}]*)\}/g)].at(-1)?.[1] ?? '';
    const accountActionsRules =
      stylesheet.match(/\.account-dialog-actions\s*\{([^}]*)\}/)?.[1] ?? '';
    const adaptiveActionsRules =
      stylesheet.match(/^\s{2}\.adaptive-action-group\s*\{([^}]*)\}/m)?.[1] ?? '';
    const adaptiveButtonRules =
      stylesheet.match(
        /\.adaptive-action-group\s*>\s*:is\(button, a\):not\(\[hidden\]\)\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const adaptiveFullRules =
      stylesheet.match(
        /\.adaptive-action-group\s*>\s*\.adaptive-action-group-full:not\(\[hidden\]\)\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const titleEditRules = stylesheet.match(/\.account-dialog-title-edit\s*\{([^}]*)\}/)?.[1] ?? '';
    const titleEditFocusRules =
      stylesheet.match(/\.account-dialog-title-edit:focus-visible\s*\{([^}]*)\}/)?.[1] ?? '';
    const titleEditLabelRules =
      stylesheet.match(/\.account-dialog-title-edit-label\s*\{([^}]*)\}/)?.[1] ?? '';
    const loginCloseRules =
      stylesheet.match(/\.account-dialog-login-close\s*\{([^}]*)\}/)?.[1] ?? '';
    const googleLabelRules = stylesheet.match(/\.account-google-label\s*\{([^}]*)\}/)?.[1] ?? '';
    const primaryLoginCloseRules =
      stylesheet.match(/\.account-dialog-login-close\.dialog-primary\s*\{([^}]*)\}/)?.[1] ?? '';
    const accountCloseRules =
      stylesheet.match(/\.account-dialog-account-close\s*\{([^}]*)\}/)?.[1] ?? '';
    // Account deletion shares the secondary pill and its size. The danger
    // modifier supplies the resting, hover and press colours.
    const secondaryRules = stylesheet.match(/^\s{2}\.dialog-secondary\s*\{([^}]*)\}/m)?.[1] ?? '';
    const deleteRules =
      stylesheet.match(/^\s{2}\.dialog-secondary\.dialog-danger\s*\{([^}]*)\}/m)?.[1] ?? '';
    const deleteHoverRules = stylesheet.match(
      /:where\(html\[data-hover-pointer\]\)\s+\.dialog-secondary\.dialog-danger:not\([^{]*?:hover[^{]*\{([^}]*)\}/u,
    )?.[1];
    const deletePressRules = stylesheet.match(
      /\.dialog-secondary\.dialog-danger:not\([^{}]*?:active[^{]*\{([^}]*)\}/u,
    )?.[1];

    // The shared overlay owns the safe-area height bound; the browser geometry
    // checks in e2e/safe-area-layout.test.ts verify the resulting visible edges.
    expect(dialogRules).toContain('max-height: var(--dialog-available-height)');
    expect(dialogRules).toContain('transform: translateY(18px)');
    expect(dialogRules).not.toContain('scale(');
    expect(shownDialogRules).toContain('transform: translateY(0)');
    expect(shownDialogRules).not.toContain('scale(');
    expect(headerRules).toContain('padding: 24px 20px 0');
    expect(titleEditRules).toContain('width: auto');
    expect(titleEditRules).toContain('max-width: 100%');
    expect(titleEditRules).toContain('min-height: 44px');
    expect(titleEditRules).toContain('display: inline-flex');
    expect(titleEditRules).toContain('border-radius: var(--radius-pill)');
    expect(titleEditFocusRules).toContain('outline: 2px solid var(--primary)');
    expect(titleEditFocusRules).toContain('outline-offset: 2px');
    expect(titleEditFocusRules).not.toContain('outline-offset: 6px');
    expect(titleEditLabelRules).toContain('min-width: 0');
    expect(titleEditLabelRules).toContain('text-overflow: ellipsis');
    expect(titleEditLabelRules).toContain('white-space: nowrap');
    expect(stylesheet).not.toMatch(/\.account-dialog-header \.dialog-title\s*\{/);
    expect(contentRules).toContain('min-height: 0');
    expect(contentRules).toContain('overflow-y: auto');
    expect(contentRules).toContain('overflow-anchor: none');
    expect(loginContentRules).toContain('padding-bottom: 10px');
    expect(loginActionsRules).toContain('padding: 0 32px 30px');
    expect(loginCloseRules).toContain('width: 100%');
    expect(loginCloseRules).toContain('max-width: 100%');
    expect(loginCloseRules).toContain('white-space: normal');
    expect(loginCloseRules).toContain('overflow-wrap: normal');
    expect(googleLabelRules).toContain('white-space: normal');
    expect(googleLabelRules).toContain('hyphens: auto');
    expect(googleLabelRules).toContain('overflow-wrap: normal');
    expect(googleLabelRules).not.toContain('text-overflow: ellipsis');
    expect(primaryLoginCloseRules).toContain('margin-top: 0');
    expect(statsRules).toContain('flex: 1 1 auto');
    expect(statsRules).toContain('min-height: 0');
    expect(statsRules).toContain('overflow-y: auto');
    expect(statsRules).not.toContain('border-top');
    expect(statsRules).not.toContain('border-bottom');
    // The value moves under a name whose longest word has no room beside it.
    expect(statRowRules).toContain('flex-wrap: wrap');
    expect(statNameRules).toContain('width: min-content');
    expect(statNameRules).toContain('flex: 1 1 auto');
    expect(statNameRules).toContain('overflow-wrap: break-word');
    expect(statRowRules).toContain('border-bottom: 1px solid var(--divider)');
    expect(statValueRules).toContain('font-variant-numeric: tabular-nums');
    expect(statValueRules).toContain('white-space: nowrap');
    expect(accountActionsRules).not.toContain('grid-template-columns');
    expect(adaptiveActionsRules).toContain('flex-wrap: wrap');
    expect(adaptiveActionsRules).toContain('align-items: stretch');
    expect(adaptiveButtonRules).toContain('flex: 1 1 max-content');
    expect(adaptiveButtonRules).toContain('max-width: 100%');
    expect(adaptiveButtonRules).toContain('white-space: normal');
    expect(adaptiveButtonRules).toContain('hyphens: auto');
    expect(adaptiveButtonRules).toContain('overflow-wrap: normal');
    expect(adaptiveButtonRules).toContain('word-break: keep-all');
    expect(adaptiveFullRules).toContain('flex-basis: 100%');
    expect(accountCloseRules).toContain('width: 100%');
    expect(secondaryRules).toContain('min-height: 56px');
    expect(secondaryRules).toContain('border-radius: var(--radius-pill)');
    expect(deleteRules).toContain('color: var(--danger-foreground)');
    expect(deleteRules).toContain('background: var(--control-danger-dialog)');
    expect(deleteHoverRules).toContain('background: var(--control-danger-dialog-hover)');
    expect(deletePressRules).toContain('background: var(--control-danger-dialog-press)');
    expect(deleteRules).not.toContain('grid-column: 1 / -1');
    expect(stylesheet).not.toContain('.account-delete-button');
    expect(stylesheet).toContain('@media (max-height: 350px)');
    expect(stylesheet).toContain(
      'html:not(.keyboard-open) .account-dialog-stat-row {\n      min-height: 40px;',
    );
    expect(stylesheet).toContain('.account-dialog-stat-row:last-child {\n    border-bottom: 0;');
    expect(stylesheet).toContain(
      'html:not(.keyboard-open) .account-dialog-actions .dialog-secondary {\n      min-height: 44px;',
    );
    expect(stylesheet).toContain(
      'html:not(.keyboard-open) .account-dialog-login-actions {\n      padding: 0 24px 12px;',
    );
  });

  it('uses text actions instead of an X in the account modal markup', async () => {
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const accountDialog = parsed.getElementById('account-dialog');

    expect(accountDialog?.querySelector('.account-dialog-close')).toBeNull();
    expect(accountDialog?.querySelector('#btn-account-rename')).toBeNull();
    expect(
      accountDialog?.querySelector('#btn-account-title-edit > #account-dialog-title-edit-label'),
    ).not.toBeNull();
    expect(accountDialog?.querySelector('#btn-account-title-edit svg path')).not.toBeNull();
    expect(
      accountDialog?.querySelector('#account-dialog-login-actions > #btn-account-login-close'),
    ).not.toBeNull();
    expect(
      accountDialog?.querySelector('#account-dialog-content #btn-account-login-close'),
    ).toBeNull();
    expect(accountDialog?.querySelector('#btn-account-center-close')).not.toBeNull();
    expect(
      accountDialog?.querySelector('#btn-account-delete.dialog-secondary.dialog-danger'),
    ).not.toBeNull();
    expect(
      accountDialog?.querySelector('#account-dialog-actions.adaptive-action-group'),
    ).not.toBeNull();
    expect(
      accountDialog?.querySelector('#btn-account-center-close.adaptive-action-group-full'),
    ).not.toBeNull();
    // The unavailable view's pair: Close first (left, mirrored in RTL), then
    // Retry, its own primary action instead of a relabelled Close.
    expect(
      accountDialog?.querySelector(
        '#account-dialog-login-actions > #btn-account-login-close.dialog-secondary + #btn-account-login-retry.dialog-primary[hidden]',
      ),
    ).not.toBeNull();
  });

  it('gives stacked actions 48px on short screens and keeps two rows at 56px', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const start = stylesheet.indexOf(
      '@media (max-height: 480px) {\n    .account-dialog-overlay,\n    .administrator-permissions-overlay {',
    );
    const block = stylesheet.slice(start, stylesheet.indexOf('\n  }\n', start));
    // Two 56px rows, the 12px between them and the 22px under them.
    expect(block).toMatch(
      new RegExp(`\\.account-dialog-actions \\{\\s*min-height: ${56 * 2 + 12 + 22}px;`),
    );
    expect(block).toMatch(/\.account-dialog-actions > button \{\s*min-height: 48px;/);
  });

  it('keeps the account and administrator windows centered on short screens', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const overlayRules = stylesheet.match(/\.dialog-overlay\s*\{([^}]*)\}/)?.[1] ?? '';
    const start = stylesheet.indexOf(
      '@media (max-height: 480px) {\n    .account-dialog-overlay,\n    .administrator-permissions-overlay {',
    );
    expect(start).toBeGreaterThan(-1);
    const shortRules = stylesheet.slice(start, stylesheet.indexOf('\n  }\n', start));

    // Both windows take the shared dialog overlay's centering.
    expect(overlayRules).toContain('align-items: center');
    expect(overlayRules).toContain('--dialog-edge-gap: 24px');
    for (const id of ['account-dialog-overlay', 'administrator-permissions-overlay']) {
      expect(parsed.getElementById(id)?.classList.contains('dialog-overlay')).toBe(true);
    }
    // A landscape phone only tightens the spacing and caps the panel, so the
    // window stays centered instead of sticking to the top.
    expect(shortRules).toMatch(
      /\.administrator-permissions-overlay \{\s*--dialog-edge-gap: 12px;\s*\}/,
    );
    for (const dialog of ['account-dialog', 'administrator-permissions-dialog']) {
      const panel = stylesheet.match(new RegExp(`\\n {2}\\.dialog\\.${dialog} \\{([^}]*)\\}`))?.[1];
      expect(panel, dialog).toContain('max-height: var(--dialog-available-height)');
    }
    expect(shortRules).not.toMatch(/max-height: var|align-items/);
    // The signed-in view shows all three statistics there: smaller rows and
    // margins, with a scrollbar where even those do not fit.
    expect(shortRules).toMatch(
      /\.account-dialog-stats:not\(\[hidden\]\) \{\s*margin-block: 8px 10px;/,
    );
    expect(shortRules).toMatch(/\.account-dialog-stat-row \{\s*min-height: 40px;/);
    expect(
      parsed.querySelector(
        '#account-dialog-stats[data-custom-scroll][data-custom-scroll-contained]',
      ),
    ).not.toBeNull();
  });

  it('lines the text up with the title and the actions on very short screens', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const start = stylesheet.indexOf(
      '@media (max-height: 350px) {\n    html:not(.keyboard-open) .dialog.account-dialog',
    );
    expect(start).toBeGreaterThan(-1);
    const shortRules = stylesheet.slice(start, stylesheet.indexOf('\n  }\n', start));

    expect(shortRules).toMatch(/\.account-dialog-content \{\s*padding-inline: 24px;/);
    expect(shortRules).toMatch(/\.account-dialog-actions \{\s*padding: 0 24px 12px;/);
  });

  it('leaves the shared space above Close and Retry', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    // 10px under the text and 14px here: the 24px of the shared message.
    expect(stylesheet).toMatch(
      /\.account-dialog-login-actions\.adaptive-action-group \{\s*padding-top: 14px;/,
    );
  });

  it('shows the account and administrator windows at once with reduced motion', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    // A window still hidden by a transition cannot take the opening focus, and
    // its shown rule outranks a plain transition: none.
    expect(stylesheet).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.account-dialog-overlay,\s*\.account-dialog-overlay \*,\s*\.administrator-permissions-overlay,\s*\.administrator-permissions-overlay \* \{[^}]*transition: none !important;/,
    );
  });

  it('inverts the borderless Google button against the active app theme', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const markup = await readFile('index.html', 'utf8');
    const baseRules = stylesheet.match(/\.account-google-button\s*\{([^}]*)\}/)?.[1] ?? '';
    const lightThemeRules =
      stylesheet.match(/html\[data-theme='light'\]\s+\.account-google-button\s*\{([^}]*)\}/)?.[1] ??
      '';
    const markRules = stylesheet.match(/\.account-google-mark\s*\{([^}]*)\}/)?.[1] ?? '';
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const googleMark = parsed.querySelector('.account-google-mark');

    expect(baseRules).toContain('border: 0');
    expect(baseRules).toContain('box-shadow: none');
    expect(baseRules).toContain('background: var(--google-button)');
    expect(stylesheet).toMatch(/:root\s*\{[^}]*--google-button:\s*#ffffff;/u);
    expect(baseRules).toContain('color: #1f1f1f');
    expect(lightThemeRules).toContain('background: var(--google-button)');
    expect(stylesheet).toMatch(/html\[data-theme='light'\]\s*\{[^}]*--google-button:\s*#131314;/u);
    expect(lightThemeRules).toContain('color: #e3e3e3');
    expect(lightThemeRules).not.toContain('border:');
    expect(markRules).toContain('background: transparent');
    expect(markRules).not.toContain('border-radius');
    expect(googleMark?.querySelectorAll('svg path')).toHaveLength(4);
    expect(googleMark?.querySelector('circle, rect')).toBeNull();
  });
});
