// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { compileClassicRuntimeForBrowserTest } from './classic-runtime-test-asset.ts';
import { stubFetchWithServiceUp } from './helpers/admin-service-status.ts';

const adminScript = compileClassicRuntimeForBrowserTest('admin.js');
const adminStyles = readFileSync(resolve(process.cwd(), 'public/admin.css'), 'utf8');

function installAdminDom(): void {
  document.body.innerHTML = `
    <main class="admin-shell" data-admin-configured="true">
      <section data-login-panel>
        <form data-login-form>
          <input name="password"><button type="submit">Login</button>
          <p data-login-status></p>
          <button data-logout-retry type="button" hidden>Log out again</button>
        </form>
      </section>
      <section data-dashboard hidden>
        <h1 data-dashboard-title></h1><p data-updated-at></p>
        <button data-refresh>Refresh</button><button data-logout>Logout</button>
        <nav>
          <button data-admin-tab="operations">Operations</button>
          <button data-admin-tab="pro-rooms">PRO Rooms</button>
        </nav>
        <section data-admin-view="operations">
          <div data-metric-cards></div><div data-hourly-chart></div>
          <div data-daily-list></div><div data-monthly-chart></div><div data-signal-grid></div>
        </section>
        <section data-admin-view="pro-rooms" hidden>
          <form data-pro-room-form>
            <input data-pro-room-code><input data-pro-room-label>
            <button data-pro-room-register type="submit">Register</button>
          </form>
          <p data-pro-room-status></p><p data-pro-room-list-status></p>
          <div data-pro-room-list></div>
          <section data-pro-room-claim hidden>
            <strong data-pro-room-claim-title></strong><span data-pro-room-claim-expiry></span>
            <input data-pro-room-claim-url><button data-pro-room-claim-copy>Copy link</button>
            <button data-pro-room-claim-dismiss>Dismiss</button>
          </section>
        </section>
      </section>
    </main>`;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  document.body.replaceChildren();
  sessionStorage.clear();
});

describe('admin PRO room claim lifecycle', () => {
  it.each(['anonymous', 'authenticated', 'failure', 'expired'] as const)(
    'keeps a successful explicit login when the initial session check returns %s late',
    async (initialResult) => {
      installAdminDom();
      let finishSession!: (response: Response) => void;
      const pendingSession = new Promise<Response>((resolve) => {
        finishSession = resolve;
      });
      let loginRequests = 0;
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') return pendingSession;
        if (path === '/api/admin/login') {
          loginRequests += 1;
          return Response.json({ ok: true });
        }
        return Response.json({ generatedAt: new Date().toISOString(), cards: [], summary: {} });
      });
      stubFetchWithServiceUp(fetchMock);
      window.eval(adminScript);
      const form = document.querySelector<HTMLFormElement>('[data-login-form]')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => {
        expect(loginRequests).toBe(1);
        expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
      });
      const metricsBefore = fetchMock.mock.calls.filter(
        ([input]) => input === '/api/admin/metrics',
      ).length;
      finishSession(
        initialResult === 'failure' || initialResult === 'expired'
          ? Response.json(
              { error: 'OLD_SESSION_CHECK_FAILED' },
              { status: initialResult === 'expired' ? 401 : 503 },
            )
          : Response.json({ authenticated: initialResult === 'authenticated', configured: true }),
      );
      // The initial request has resolved; allow its stream/JSON and init continuation to finish.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
      expect(document.querySelector('[data-login-status]')?.textContent).not.toContain(
        'OLD_SESSION',
      );
      expect(fetchMock.mock.calls.filter(([input]) => input === '/api/admin/metrics')).toHaveLength(
        metricsBefore,
      );
      window.dispatchEvent(new Event('pagehide'));
    },
  );

  it('filters registered rooms by room code or administrator label', async () => {
    installAdminDom();
    const listStatus = document.querySelector('[data-pro-room-list-status]');
    const search = document.createElement('input');
    search.type = 'search';
    search.dataset.proRoomSearch = '';
    listStatus?.before(search);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          rooms: [
            {
              roomCode: '000101',
              roomGeneration: 0,
              label: 'Spring campaign',
              status: 'registered',
              activationState: 'unactivated',
            },
            {
              roomCode: '000202',
              roomGeneration: 0,
              label: 'Partner index B',
              status: 'registered',
              activationState: 'unactivated',
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns') {
        return Response.json({ campaigns: [] });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Spring campaign'));

    search.value = 'partner';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-pro-room-list-status]')?.textContent).toBe(
        '1 of 2 rooms',
      );
    });
    expect(document.body.textContent).not.toContain('Spring campaign');
    expect(document.body.textContent).toContain('Partner index B');

    search.value = '0101';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(document.body.textContent).toContain('Spring campaign'));
    expect(document.body.textContent).not.toContain('Partner index B');

    search.value = 'missing';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('No rooms match “missing”.'),
    );
  });

  it('renders account totals and accessible cumulative room and guest-join lines', async () => {
    installAdminDom();
    const lifetimeSince = document.createElement('p');
    lifetimeSince.dataset.lifetimeSince = '';
    let startedAt: string | null = '2026-07-01T00:00:00.000Z';
    const operations = document.querySelector('[data-admin-view="operations"]');
    const accounts = document.createElement('div');
    accounts.dataset.accountMetrics = '';
    const lifetimeMetrics = document.createElement('div');
    lifetimeMetrics.dataset.lifetimeMetrics = '';
    const lifetimeChart = document.createElement('div');
    lifetimeChart.dataset.lifetimeChart = '';
    operations?.prepend(accounts);
    operations?.append(lifetimeSince, lifetimeMetrics, lifetimeChart);
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
        if (url.pathname === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (url.pathname === '/api/admin/metrics') {
          return Response.json({
            generatedAt: '2026-08-28T00:00:00.000Z',
            accounts: {
              totalAccounts: 321,
              nicknameCompleteAccounts: 210,
              inactiveAccounts: 45,
              inactiveDays: 30,
            },
            lifetime: {
              startedAt,
              totals: { roomsOpened: 1_600, guestJoins: 3_250 },
              points: [
                { start: '2026-06-18T00:00:00.000Z', roomsOpened: 10, guestJoins: 25 },
                { start: '2026-08-28T00:00:00.000Z', roomsOpened: 1_600, guestJoins: 3_250 },
              ],
            },
            cards: [],
            summary: { hourly: [], daily: [], daily30: [], last24: {} },
          });
        }
        return Response.json({ ok: true });
      }),
    );

    window.eval(adminScript);
    await vi.waitFor(() => expect(accounts.textContent).toContain('321'));
    expect(accounts.textContent).toContain('Active accounts');
    expect(accounts.textContent).toContain('210');
    expect(accounts.textContent).toContain('45');
    expect(lifetimeMetrics.textContent).toContain('1,600');
    expect(lifetimeMetrics.textContent).toContain('3,250');
    expect(lifetimeMetrics.textContent).toContain('repeats included');
    expect(lifetimeChart.querySelectorAll('path.lifetime-line')).toHaveLength(2);
    expect(lifetimeChart.getAttribute('role')).toBe('img');
    expect(lifetimeChart.getAttribute('aria-label')).toContain('repeat connections included');
    // The start is a UTC day, whatever the browser's time zone.
    expect(lifetimeSince.textContent).toBe(
      'Measured from the first analytics event on July 1, 2026.',
    );

    startedAt = null;
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() =>
      expect(lifetimeSince.textContent).toBe('Measured from the first analytics event.'),
    );
  });

  it('shows Standard-room PIN lockouts beside the other password signals', async () => {
    installAdminDom();
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
        if (url.pathname === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (url.pathname === '/api/admin/metrics') {
          return Response.json({
            generatedAt: '2026-10-11T00:00:00.000Z',
            cards: [],
            summary: {
              hourly: [],
              daily: [],
              daily30: [],
              last24: { guest_auth_failed: 31, guest_auth_rate_limited: 1_234 },
            },
          });
        }
        return Response.json({ ok: true });
      }),
    );

    window.eval(adminScript);
    const grid = document.querySelector<HTMLElement>('[data-signal-grid]')!;
    await vi.waitFor(() => expect(grid.children.length).toBeGreaterThan(0));
    const signals = [...grid.querySelectorAll('.signal-item')].map((item) => [
      item.querySelector('span')?.textContent,
      item.querySelector('strong')?.textContent,
    ]);
    expect(signals).toContainEqual(['Password failures', '31']);
    expect(signals).toContainEqual(['Password lockouts', '1,234']);
    expect(signals).toContainEqual(['Password timeouts', '0']);
  });

  it('compares every card with the day before and counts one of something as one', async () => {
    installAdminDom();
    document
      .querySelector('[data-monthly-chart]')!
      .insertAdjacentHTML('beforebegin', '<p data-monthly-day>Point at a column.</p>');
    const day = {
      start: '2026-12-24T00:00:00.000Z',
      events: { room_opened: 1, guest_joined: 1_200 },
    };
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        return Response.json({
          generatedAt: '2026-12-26T20:00:00.000Z',
          cards: [
            { label: 'Rooms opened', value: 227, previous: 0, delta: null },
            { label: 'Guest joins', value: 6, previous: 4, delta: 50 },
            { label: 'Guests per room', value: 1.5, previous: 2, delta: -25 },
            { label: 'Password issues', value: 0, previous: 0, delta: 0 },
          ],
          summary: { hourly: [], daily: [day], daily30: [day], last24: {} },
        });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() => expect(document.querySelectorAll('.metric-card')).toHaveLength(4));
    expect(
      Array.from(document.querySelectorAll('.metric-card small'), (line) => line.textContent),
    ).toEqual([
      'New, none in previous 24h',
      '+50% vs previous 24h',
      '-25% vs previous 24h',
      'same as previous 24h',
    ]);
    expect(document.querySelector('.trend-item strong')?.textContent).toBe('1 room');
    expect(document.querySelector('.trend-item small')?.textContent).toBe('1,200 guest joins');

    // The values of one of the thirty days show in a line of their own.
    const monthlyDay = document.querySelector('[data-monthly-day]')!;
    expect(monthlyDay.textContent).toBe('Point at a column.');
    const bar = document.querySelector('.spectrum-bar')!;
    expect(bar.getAttribute('aria-label')).toBe(
      '12/24: 1,201 total activity, 1 room, 1,200 guest joins',
    );
    bar.firstElementChild!.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(monthlyDay.textContent).toBe('12/24: 1 room, 1,200 guest joins');
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(monthlyDay.textContent).toBe('Point at a column.'));
  });

  it('names the UTC days of the metrics in a time zone behind UTC too', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(new Date('2026-12-26T00:00:00.000Z').getDate()).toBe(25);
    installAdminDom();
    document
      .querySelector('[data-admin-view="operations"]')!
      .insertAdjacentHTML(
        'beforeend',
        '<div data-lifetime-metrics></div><div data-lifetime-chart></div>',
      );
    const day = {
      start: '2026-12-26T00:00:00.000Z',
      events: { room_opened: 3, guest_joined: 5 },
    };
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (path === '/api/admin/metrics') {
          return Response.json({
            generatedAt: '2026-12-26T20:00:00.000Z',
            cards: [],
            summary: { hourly: [], daily: [day], daily30: [day], last24: {} },
            lifetime: {
              startedAt: day.start,
              totals: { roomsOpened: 3, guestJoins: 5 },
              points: [{ start: day.start, roomsOpened: 3, guestJoins: 5 }],
            },
          });
        }
        return Response.json({ ok: true });
      }),
    );

    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector('.trend-item span')?.textContent).toBe('Dec 26'),
    );
    expect(document.querySelector('.spectrum-date')?.textContent).toBe('12/26');
    expect(document.querySelector('.spectrum-bar')?.getAttribute('aria-label')).toMatch(/^12\/26:/);
    expect(document.querySelector('.lifetime-chart-axis')?.textContent).toBe('Dec 26');
  });

  it('fails closed when an admin response exceeds the bounded body size', async () => {
    installAdminDom();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return new Response('{}', {
          headers: { 'Content-Length': String(1_048_577) },
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector('[data-updated-at]')?.textContent).toContain(
        'unexpectedly large response',
      );
    });
    expect(document.querySelector('[data-metric-cards]')?.childElementCount).toBe(0);
  });

  it.each([
    ['ran out of time', 'Request timed out. Refresh and try again.'],
    [
      'lost the connection',
      'The server could not be reached. Check the connection, or reload the page to sign in again.',
    ],
  ])('does not warn of a change after a login that %s', async (ending, text) => {
    installAdminDom();
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
        if (url.pathname === '/api/admin/session') {
          return Response.json({ authenticated: false, configured: true });
        }
        if (url.pathname === '/api/admin/login') {
          if (ending === 'lost the connection') throw new TypeError('Failed to fetch');
          return new Promise<Response>((_resolve, reject) => {
            const abort = () => reject(new DOMException('Aborted', 'AbortError'));
            if (init?.signal?.aborted) abort();
            else init?.signal?.addEventListener('abort', abort, { once: true });
          });
        }
        return Response.json({ ok: true });
      },
    );
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // Let init finish consuming the anonymous session response before the
    // login mutation starts; otherwise init intentionally invalidates it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.useFakeTimers();
    const form = document.querySelector<HTMLFormElement>('[data-login-form]');
    form
      ?.querySelector<HTMLInputElement>('input[name="password"]')
      ?.setAttribute('value', 'secret');
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(20_001);
    expect(document.querySelector('[data-login-status]')?.textContent).toBe(text);
    vi.useRealTimers();
  });

  it('keeps an in-flight dashboard response from reappearing after logout', async () => {
    installAdminDom();
    let metricsReads = 0;
    let resolveDelayedMetrics: ((response: Response) => void) | undefined;
    const delayedMetrics = new Promise<Response>((resolve) => {
      resolveDelayedMetrics = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        metricsReads += 1;
        if (metricsReads > 1) return delayedMetrics;
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });

    document.querySelector<HTMLButtonElement>('[data-refresh]')?.click();
    await vi.waitFor(() => expect(metricsReads).toBe(2));
    document.querySelector<HTMLButtonElement>('[data-logout]')?.click();
    expect(document.querySelector<HTMLElement>('[data-login-panel]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(true);

    resolveDelayedMetrics?.(
      Response.json({
        generatedAt: new Date().toISOString(),
        cards: [{ label: 'stale-secret-card', value: 1 }],
        summary: { hourly: [], daily: [], daily30: [], last24: {} },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(true);
    expect(document.body.textContent).not.toContain('stale-secret-card');
  });

  it('does not let a new login race ahead of the pending logout cookie clear', async () => {
    installAdminDom();
    let resolveLogout: ((response: Response) => void) | undefined;
    const pendingLogout = new Promise<Response>((resolve) => {
      resolveLogout = resolve;
    });
    let loginReads = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/logout') return pendingLogout;
      if (url.pathname === '/api/admin/login') {
        loginReads += 1;
        return Response.json({ authenticated: true });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });

    document.querySelector<HTMLButtonElement>('[data-logout]')?.click();
    const loginForm = document.querySelector<HTMLFormElement>('[data-login-form]');
    const loginButton = loginForm?.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(loginButton?.disabled).toBe(true);
    loginForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(loginReads).toBe(0);

    resolveLogout?.(Response.json({ ok: true }));
    await vi.waitFor(() => expect(loginButton?.disabled).toBe(false));
    loginForm
      ?.querySelector<HTMLInputElement>('input[name="password"]')
      ?.setAttribute('value', 'new-password');
    loginForm?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(loginReads).toBe(1));
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
  });

  describe('after a logout that did not finish', () => {
    const failedLogout = {
      offline: () => Promise.reject(new TypeError('Failed to fetch')),
      'server error': () => Promise.resolve(Response.json({ error: 'BROKEN' }, { status: 500 })),
    };
    let logout: () => Promise<Response>;
    let login: () => Promise<Response>;
    let logoutRequests = 0;
    let loginRequests = 0;
    const retry = () => document.querySelector<HTMLButtonElement>('[data-logout-retry]')!;
    const status = () => document.querySelector<HTMLElement>('[data-login-status]')!;
    const dashboard = () => document.querySelector<HTMLElement>('[data-dashboard]')!;
    const submitLogin = () =>
      document
        .querySelector<HTMLFormElement>('[data-login-form]')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    async function logOutFrom(outcome: () => Promise<Response>): Promise<void> {
      installAdminDom();
      logoutRequests = 0;
      loginRequests = 0;
      logout = outcome;
      login = async () => Response.json({ ok: true });
      stubFetchWithServiceUp(
        vi.fn(async (input: RequestInfo | URL) => {
          const path = new URL(String(input), location.origin).pathname;
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          if (path === '/api/admin/logout') {
            logoutRequests += 1;
            return logout();
          }
          if (path === '/api/admin/login') {
            loginRequests += 1;
            return login();
          }
          return Response.json({ generatedAt: new Date().toISOString(), cards: [], summary: {} });
        }),
      );
      window.eval(adminScript);
      await vi.waitFor(() => expect(dashboard().hidden).toBe(false));
      expect(retry().hidden).toBe(true);
      document.querySelector<HTMLButtonElement>('[data-logout]')!.click();
      await vi.waitFor(() => expect(logoutRequests).toBe(1));
    }

    it.each(Object.entries(failedLogout))(
      'says so after %s and signs out with another try',
      async (_name, outcome) => {
        await logOutFrom(outcome);
        await vi.waitFor(() => expect(retry().hidden).toBe(false));
        expect(dashboard().hidden).toBe(true);
        expect(status().textContent).toBe(
          'Logout did not finish. This browser may still be signed in.',
        );
        expect(status().classList.contains('is-error')).toBe(true);
        expect(retry().disabled).toBe(false);

        logout = async () => Response.json({ ok: true });
        retry().click();
        expect(retry().disabled).toBe(true);
        await vi.waitFor(() => expect(retry().hidden).toBe(true));
        expect(logoutRequests).toBe(2);
        expect(status().textContent).toBe('');
        expect(status().classList.contains('is-error')).toBe(false);
      },
    );

    it('keeps the retry through a wrong password and drops it with a new session', async () => {
      await logOutFrom(failedLogout.offline);
      await vi.waitFor(() => expect(retry().hidden).toBe(false));

      let answerLogin!: (response: Response) => void;
      login = () => new Promise((resolve) => (answerLogin = resolve));
      submitLogin();
      await vi.waitFor(() => expect(loginRequests).toBe(1));
      expect(retry().disabled).toBe(true);
      answerLogin(Response.json({ error: 'INVALID_PASSWORD' }, { status: 401 }));
      await vi.waitFor(() => expect(retry().disabled).toBe(false));
      expect(retry().hidden).toBe(false);

      login = async () => Response.json({ ok: true });
      submitLogin();
      await vi.waitFor(() => expect(dashboard().hidden).toBe(false));
      expect(retry().hidden).toBe(true);
      expect(logoutRequests).toBe(1);
    });

    it('shows no retry after a logout that finished', async () => {
      await logOutFrom(async () => Response.json({ ok: true }));
      await vi.waitFor(() => expect(status().textContent).toBe(''));
      expect(retry().hidden).toBe(true);
    });
  });

  it('renders only the latest overlapping PRO-room list response', async () => {
    installAdminDom();
    let proRoomReads = 0;
    let resolveFirst: ((response: Response) => void) | undefined;
    const first = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        proRoomReads += 1;
        if (proRoomReads === 1) return first;
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000002',
              roomGeneration: 3,
              label: 'Latest room',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    await vi.waitFor(() => expect(proRoomReads).toBe(1));
    document.querySelector<HTMLButtonElement>('[data-refresh]')?.click();
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Latest room');
    });

    resolveFirst?.(
      Response.json({
        generatedAt: new Date().toISOString(),
        rooms: [
          {
            roomCode: '000001',
            roomGeneration: 1,
            label: 'Stale room',
            status: 'registered',
            activationState: 'active',
            ownerAccountLinked: true,
            createdAt: Date.now(),
          },
        ],
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.body.textContent).toContain('Latest room');
    expect(document.body.textContent).not.toContain('Stale room');
  });

  it('clears the credential and its issuance state immediately when the admin session expires', async () => {
    installAdminDom();
    let expired = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/login') {
        expired = false;
        return Response.json({ ok: true });
      }
      if (expired) return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000000',
              roomGeneration: 0,
              label: 'Developer room',
              status: 'registered',
              activationState: 'unactivated',
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000000/activation-claim') {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({ roomGeneration: 0 });
        return Response.json({
          roomCode: '000000',
          roomGeneration: 0,
          activationUrl: 'https://musixquare.com/000000#pro-claim=sensitive-claim',
          expiresAt: Date.now() + 15 * 60 * 1000,
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });

    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.pro-room-item')).not.toBeNull();
    });
    document.querySelector<HTMLButtonElement>('.pro-room-actions button')?.click();
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value,
      ).toContain('sensitive-claim');
    });

    expired = true;
    document.querySelector<HTMLButtonElement>('[data-refresh]')?.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-login-panel]')?.hidden).toBe(false);
      expect(document.querySelector<HTMLElement>('[data-pro-room-claim]')?.hidden).toBe(true);
      expect(document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value).toBe('');
      expect(document.querySelector('[data-pro-room-claim-title]')?.textContent).toBe(
        'Owner activation link',
      );
    });

    const password = document.querySelector<HTMLInputElement>('[data-login-form] input');
    if (password) password.value = 'admin-pass';
    document
      .querySelector<HTMLFormElement>('[data-login-form]')
      ?.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-refresh]')?.click();
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLButtonElement>('.pro-room-actions button')?.textContent,
      ).toBe('Issue activation link');
    });

    document.querySelector<HTMLButtonElement>('.pro-room-actions button')?.click();
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value,
      ).toContain('sensitive-claim');
    });
    window.dispatchEvent(new Event('pagehide'));
    expect(document.querySelector<HTMLElement>('[data-pro-room-claim]')?.hidden).toBe(true);
    expect(document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value).toBe('');
  });

  it('issues an active room owner recovery link in the existing sensitive-link panel', async () => {
    installAdminDom();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000001',
              roomGeneration: 4,
              label: 'Friends room',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000001/owner-recovery-claim') {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({ roomGeneration: 4 });
        expect(new Headers(init?.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
        return Response.json({
          roomCode: '000001',
          roomGeneration: 4,
          recoveryUrl: 'https://musixquare.com/000001#pro-recovery=v1.payload.signature',
          expiresAt: Date.now() + 10 * 60 * 1000,
          ownerAccountLinked: true,
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const issueButton = await vi.waitFor(() => {
      const value = [
        ...document.querySelectorAll<HTMLButtonElement>('.pro-room-actions button'),
      ].find((button) => button.textContent === 'Issue owner recovery link');
      expect(value).not.toBeUndefined();
      return value!;
    });
    // Visible, because a phone shows no hover title.
    const reason = document.getElementById(issueButton.getAttribute('aria-describedby')!)!;
    expect(reason.textContent).toContain('same account already linked as owner');
    expect(reason.textContent).toContain('use ownership transfer');
    expect(issueButton.title).toBe('');
    issueButton.click();

    await vi.waitFor(() => {
      expect(document.querySelector('[data-pro-room-claim-title]')?.textContent).toBe(
        '000001 owner recovery link',
      );
      expect(document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value).toBe(
        'https://musixquare.com/000001#pro-recovery=v1.payload.signature',
      );
      expect(
        document
          .querySelector<HTMLInputElement>('[data-pro-room-claim-url]')
          ?.getAttribute('aria-label'),
      ).toBe('Owner recovery link');
      expect(issueButton.textContent).toBe('Issue another owner recovery link');
    });
  });

  it('routes an active room without a linked owner account directly to ownership assignment', async () => {
    installAdminDom();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000001',
              roomGeneration: 0,
              label: 'Legacy owner room',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: false,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const assignButton = await vi.waitFor(() => {
      const value = [
        ...document.querySelectorAll<HTMLButtonElement>('.pro-room-actions button'),
      ].find((button) => button.textContent === 'Assign a new owner');
      expect(value).not.toBeUndefined();
      return value!;
    });
    const roomState = document.querySelector<HTMLElement>('.pro-room-state');
    expect(roomState?.textContent).toBe('Ownership transfer required');
    expect(roomState?.classList.contains('is-suspended')).toBe(true);
    expect(document.body.textContent).not.toContain('Issue owner recovery link');
    expect(document.body.textContent).not.toContain('Transfer ownership');

    assignButton.click();
    const dialog = document.querySelector<HTMLDialogElement>('.pro-room-transfer-dialog');
    expect(dialog?.hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(dialog?.querySelector('input'));
  });

  it('keeps a pending transfer visible and lets the operator replace it after expiry', async () => {
    installAdminDom();
    const targetAccountId = 'acct_0123456789abcdefghijkl';
    let existingTransferExpired = false;
    const submitted: unknown[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000002',
              roomGeneration: 6,
              label: 'Pending transfer room',
              status: 'suspended',
              suspensionReason: 'ownership_transfer_pending',
              ownerTransferPrepared: true,
              activationState: 'active',
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000002/owner-transfer-claim') {
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
        submitted.push(JSON.parse(String(init?.body)));
        if (!existingTransferExpired) {
          return Response.json(
            { error: 'PRO_ROOM_OWNER_TRANSFER_RECONCILIATION_REQUIRED' },
            { status: 409 },
          );
        }
        return Response.json({
          roomCode: '000002',
          roomGeneration: 6,
          targetAccountId,
          targetNickname: 'New owner',
          transferUrl: 'https://musixquare.com/000002#pro-transfer=v1.payload.signature',
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const replaceButton = await vi.waitFor(() => {
      const value = [
        ...document.querySelectorAll<HTMLButtonElement>('.pro-room-actions button'),
      ].find((button) => button.textContent === 'Replace expired transfer link');
      expect(value).not.toBeUndefined();
      return value!;
    });
    expect(replaceButton.disabled).toBe(false);
    expect(replaceButton.title).toContain('still valid');
    replaceButton.click();

    const dialog = document.querySelector<HTMLDialogElement>('.pro-room-transfer-dialog')!;
    const input = dialog.querySelector<HTMLInputElement>('input')!;
    const form = dialog.querySelector<HTMLFormElement>('form')!;
    input.value = targetAccountId;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(dialog.querySelector('.pro-room-transfer-error')?.textContent).toContain(
        'already pending',
      );
      expect(dialog.hasAttribute('open')).toBe(true);
    });

    existingTransferExpired = true;
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-pro-room-claim-title]')?.textContent).toBe(
        '000002 owner transfer link',
      );
      expect(document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value).toBe(
        'https://musixquare.com/000002#pro-transfer=v1.payload.signature',
      );
      expect(dialog.hasAttribute('open')).toBe(false);
    });
    expect(submitted).toEqual([
      { roomGeneration: 6, targetAccount: targetAccountId },
      { roomGeneration: 6, targetAccount: targetAccountId },
    ]);
  });

  it('routes an ownerless transfer-pending room without a prepared transfer to assignment', async () => {
    installAdminDom();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '098108',
              roomGeneration: 0,
              label: 'Legacy ownerless room',
              status: 'suspended',
              suspensionReason: 'ownership_transfer_pending',
              ownerTransferPrepared: false,
              activationState: 'active',
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const assignButton = await vi.waitFor(() => {
      const value = [
        ...document.querySelectorAll<HTMLButtonElement>('.pro-room-actions button'),
      ].find((button) => button.textContent === 'Assign a new owner');
      expect(value).not.toBeUndefined();
      return value!;
    });
    expect(document.querySelector('.pro-room-state')?.textContent).toBe(
      'Ownership transfer required',
    );
    expect(assignButton.title).toContain('Ownership transfer required');
    expect(document.body.textContent).not.toContain('Replace expired transfer link');

    assignButton.click();
    const dialog = document.querySelector<HTMLDialogElement>('.pro-room-transfer-dialog');
    expect(dialog?.hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(dialog?.querySelector('input'));
  });

  it('keeps an owner-deletion transfer secret in memory and clears it on dismiss', async () => {
    installAdminDom();
    localStorage.clear();
    sessionStorage.clear();
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
    const targetAccountId = 'acct_abcdefghijkl0123456789';
    const transferUrl = 'https://musixquare.com/000003#pro-transfer=v1.private.signature';
    let submittedBody: unknown;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000003',
              roomGeneration: 9,
              label: 'Deleted owner room',
              status: 'suspended',
              suspensionReason: 'owner_account_deleted',
              activationState: 'active',
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000003/owner-transfer-claim') {
        submittedBody = JSON.parse(String(init?.body));
        return Response.json({
          roomCode: '000003',
          roomGeneration: 9,
          targetAccountId,
          targetNickname: 'Launch owner',
          transferUrl,
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    const assignButton = await vi.waitFor(() => {
      const value = [
        ...document.querySelectorAll<HTMLButtonElement>('.pro-room-actions button'),
      ].find((button) => button.textContent === 'Assign a new owner');
      expect(value).not.toBeUndefined();
      return value!;
    });
    expect(document.body.textContent).toContain('Ownership transfer required');
    expect(assignButton.title).toContain('ownership transfer link');
    assignButton.click();

    const dialog = document.querySelector<HTMLDialogElement>('.pro-room-transfer-dialog')!;
    const input = dialog.querySelector<HTMLInputElement>('input')!;
    const issueButton = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(document.activeElement).toBe(input);
    expect(input.autocomplete).toBe('off');
    expect(input.maxLength).toBe(128);
    expect(input.placeholder).toContain('Nickname');
    expect(dialog.textContent).toContain('Target nickname or account ID');
    expect(dialog.textContent).toContain('No account search or suggestions');
    expect(dialog.getAttribute('aria-labelledby')).toBe('pro-room-transfer-title');
    expect(dialog.getAttribute('aria-describedby')).toBe('pro-room-transfer-description');
    input.value = 'Launch owner';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(issueButton.disabled).toBe(false);
    dialog
      .querySelector<HTMLFormElement>('form')
      ?.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(submittedBody).toEqual({ roomGeneration: 9, targetAccount: 'Launch owner' });
      expect(document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value).toBe(
        transferUrl,
      );
      expect(input.value).toBe('');
      expect(document.activeElement).toBe(
        document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]'),
      );
    });
    const storedWrites = JSON.stringify(storageWrite.mock.calls);
    expect(storedWrites).not.toContain(targetAccountId);
    expect(storedWrites).not.toContain(transferUrl);
    expect(localStorage.length).toBe(0);
    expect({ ...sessionStorage }).toEqual({ 'mxqr-admin-tab': 'pro-rooms' });

    document.querySelector<HTMLButtonElement>('[data-pro-room-claim-dismiss]')?.click();
    expect(document.querySelector<HTMLElement>('[data-pro-room-claim]')?.hidden).toBe(true);
    expect(document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value).toBe('');
    expect(document.body.textContent).not.toContain(transferUrl);
    expect(adminStyles).toMatch(
      /@media \(max-width: 560px\)[\s\S]*\.pro-room-transfer-dialog\s*\{[\s\S]*width:\s*min\(100vw - 24px, 440px\);/,
    );
    // iOS zooms the page into a focused field below 16px, on its side as well.
    expect(adminStyles).toMatch(
      /\n\.pro-room-transfer-field input,\n\.pro-room-owner-detach-field input \{[^}]*font-size: 16px;/,
    );
    expect(adminStyles).toMatch(
      /\.pro-room-transfer-actions\s*\{[\s\S]*flex-direction:\s*column;[\s\S]*\.pro-room-transfer-actions button\s*\{[\s\S]*min-height:\s*44px;/,
    );
  });
});

describe('admin PRO room operations dashboard', () => {
  it('edits the exact room generation label and matches the app accordion styling', async () => {
    installAdminDom();
    let currentLabel = 'Friends room';
    let submittedBody: unknown;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000001/label') {
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
        submittedBody = JSON.parse(String(init?.body));
        currentLabel = String((submittedBody as { label?: string }).label || '');
        return Response.json({
          ok: true,
          roomCode: '000001',
          roomGeneration: 7,
          label: currentLabel,
          changed: true,
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000001/api-keys') {
        return Response.json({
          roomCode: '000001',
          roomGeneration: 7,
          keys: [],
          maxActiveKeys: 3,
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000001',
              roomGeneration: 7,
              label: currentLabel,
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const room = await vi.waitFor(() => {
      const item = document.querySelector<HTMLDetailsElement>('[data-pro-room-item="000001"]');
      expect(item).not.toBeNull();
      return item!;
    });
    expect(room.querySelector('.pro-room-chevron')?.textContent).toBe('');
    expect(room.querySelector('.pro-room-chevron path')?.getAttribute('d')).toBe(
      'm6.5 9 5.5 5.5L17.5 9',
    );
    expect(adminStyles).toMatch(
      /\.pro-room-item\[open\]\s*\{\s*background:\s*rgba\(var\(--primary-rgb\),\s*0\.08\)/,
    );
    expect(adminStyles).toMatch(
      /\.pro-room-chevron svg\s*\{[^}]*stroke-width:\s*1\.8;[^}]*stroke-linecap:\s*butt;[^}]*stroke-linejoin:\s*miter;/s,
    );

    room.open = true;
    room.dispatchEvent(new Event('toggle'));
    const input = room.querySelector<HTMLInputElement>('[data-pro-room-label-form] input')!;
    const save = room.querySelector<HTMLButtonElement>('[data-pro-room-label-form] button')!;
    input.value = 'Late night room';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(save.disabled).toBe(false);
    room
      .querySelector<HTMLFormElement>('[data-pro-room-label-form]')
      ?.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(submittedBody).toEqual({ roomGeneration: 7, label: 'Late night room' });
      expect(room.querySelector('[data-pro-room-label-value]')?.textContent).toBe(
        'Late night room',
      );
      expect(room.querySelector('.pro-room-label-status')?.textContent).toBe('Label saved.');
    });
  });

  it('binds room state changes to the exact rendered generation', async () => {
    installAdminDom();
    let stateBody: unknown;
    let suspended = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000001/state') {
        stateBody = JSON.parse(String(init?.body));
        suspended = true;
        return Response.json({
          ok: true,
          roomCode: '000001',
          roomGeneration: 12,
          status: 'suspended',
          changed: true,
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000001',
              roomGeneration: 12,
              label: 'Reused room',
              status: suspended ? 'suspended' : 'registered',
              activationState: 'active',
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const suspendButton = await vi.waitFor(() => {
      const button = [
        ...document.querySelectorAll<HTMLButtonElement>('.pro-room-actions button'),
      ].find((candidate) => candidate.textContent === 'Suspend room');
      expect(button).not.toBeUndefined();
      return button!;
    });
    suspendButton.click();

    await vi.waitFor(() => {
      expect(stateBody).toEqual({ roomGeneration: 12, status: 'suspended' });
      expect(document.querySelector('.pro-room-state')?.textContent).toBe('Suspended');
    });
  });

  describe('results of the buttons in a room row', () => {
    const roomRecord = (roomCode: string, overrides: Record<string, unknown> = {}) => ({
      roomCode,
      roomGeneration: 3,
      label: `Room ${roomCode}`,
      status: 'registered',
      activationState: 'active',
      ownerAccountLinked: true,
      createdAt: Date.now(),
      ...overrides,
    });
    const row = (roomCode: string) =>
      document.querySelector<HTMLDetailsElement>(`[data-pro-room-item="${roomCode}"]`)!;
    const line = (roomCode: string) =>
      row(roomCode).querySelector<HTMLElement>('[data-pro-room-action-status]')!;
    const press = (roomCode: string, text: string) =>
      [...row(roomCode).querySelectorAll<HTMLButtonElement>('.pro-room-actions button')]
        .find((button) => button.textContent === text)!
        .click();
    const topLine = () => document.querySelector('[data-pro-room-status]')?.textContent;

    async function openRooms(
      rooms: { current: ReturnType<typeof roomRecord>[] },
      answer: (
        path: string,
        signal?: AbortSignal | null,
        method?: string,
      ) => Response | Promise<Response>,
    ): Promise<void> {
      installAdminDom();
      stubFetchWithServiceUp(
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = new URL(String(input), location.origin).pathname;
          if (path === '/api/admin/session') {
            return Response.json({ authenticated: true, configured: true });
          }
          if (path === '/api/admin/metrics') return Response.json({ cards: [], summary: {} });
          if (path === '/api/admin/pro-rooms') return Response.json({ rooms: rooms.current });
          if (path.startsWith('/api/admin/pro-rooms/')) {
            return answer(path, init?.signal, init?.method);
          }
          return Response.json({ ok: true });
        }),
      );
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      window.eval(adminScript);
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
      );
      document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
      await vi.waitFor(() => expect(row('000001')).not.toBeNull());
    }

    it('keeps each result below the buttons of its own room when the list is rebuilt', async () => {
      const rooms = { current: [roomRecord('000001'), roomRecord('000002')] };
      let failing = true;
      await openRooms(rooms, (path) => {
        if (failing) return Response.json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, { status: 503 });
        const roomCode = path.split('/')[4]!;
        rooms.current = rooms.current.map((room) =>
          room.roomCode === roomCode ? { ...room, status: 'suspended' } : room,
        );
        return Response.json({ roomCode, roomGeneration: 3, status: 'suspended' });
      });

      press('000001', 'Suspend room');
      await vi.waitFor(() =>
        expect(line('000001').textContent).toBe('The PRO room service is unavailable.'),
      );
      expect(line('000001').classList.contains('is-error')).toBe(true);
      expect(line('000001').previousElementSibling?.className).toBe('admin-button-reason');
      expect(topLine()).toBe('');

      // A failed link request rebuilds the list.
      const before = row('000001');
      press('000002', 'Issue owner recovery link');
      await vi.waitFor(() => expect(row('000001')).not.toBe(before));
      expect(line('000001').textContent).toBe('The PRO room service is unavailable.');
      expect(line('000002').textContent).toBe('The PRO room service is unavailable.');
      expect(topLine()).toBe('');

      failing = false;
      press('000001', 'Suspend room');
      expect(line('000001').textContent).toBe('');
      await vi.waitFor(() => {
        expect(row('000001').querySelector('.pro-room-state')?.textContent).toBe('Suspended');
        expect(line('000001').textContent).toBe('000001 suspended.');
      });
      expect(line('000001').classList.contains('is-error')).toBe(false);
      expect(line('000002').textContent).toBe('The PRO room service is unavailable.');
    });

    it.each([
      { button: 'Suspend room', status: 'registered', changed: 'suspended', done: 'suspended.' },
      {
        button: 'Retry provisioning',
        status: 'provisioning',
        changed: 'registered',
        done: 'provisioned.',
      },
    ])(
      'keeps the result of $button when a newer list load replaces the one after it',
      async ({ button, status, changed, done }) => {
        const rooms = {
          current: [roomRecord('000001', { status }), roomRecord('000002', { status })],
        };
        await openRooms(rooms, () => Response.json({ ok: true }));
        const openDashboard = window.fetch;
        let lists = 0;
        let replaced = false;
        stubFetchWithServiceUp(
          vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const path = new URL(String(input), location.origin).pathname;
            if (path === '/api/admin/pro-rooms' && init?.method !== 'POST') {
              lists += 1;
              if (lists > 1) return openDashboard(input, init);
              return new Promise<Response>((_resolve, reject) =>
                init!.signal!.addEventListener('abort', () => {
                  replaced = true;
                  reject(new DOMException('Aborted', 'AbortError'));
                }),
              );
            }
            const roomCode = path.split('/')[4] || JSON.parse(String(init?.body)).roomCode;
            rooms.current = rooms.current.map((room) =>
              room.roomCode === roomCode ? { ...room, status: changed } : room,
            );
            return Response.json({ roomCode, roomGeneration: 3, status: changed });
          }),
        );

        press('000001', button);
        await vi.waitFor(() => expect(lists).toBe(1));
        expect(line('000001').textContent).toBe(`000001 ${done}`);
        const before = row('000001');
        press('000002', button);
        await vi.waitFor(() => expect(row('000001')).not.toBe(before));
        expect(replaced).toBe(true);
        for (const roomCode of ['000001', '000002']) {
          expect(line(roomCode).textContent).toBe(`${roomCode} ${done}`);
          expect(line(roomCode).classList.contains('is-error')).toBe(false);
        }
      },
    );

    it.each([
      { button: 'Suspend room', status: 'registered', done: 'suspended.' },
      { button: 'Retry provisioning', status: 'provisioning', done: 'provisioned.' },
      { button: 'Register', status: 'registered', done: 'registered.' },
    ])(
      'tells a finished $button apart from the list that failed after it',
      async ({ button, status, done }) => {
        const rooms = { current: [roomRecord('000001', { status })] };
        await openRooms(rooms, () => Response.json({ ok: true }));
        const openDashboard = window.fetch;
        let listFails = false;
        stubFetchWithServiceUp(
          vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const path = new URL(String(input), location.origin).pathname;
            if (!path.startsWith('/api/admin/pro-rooms') || path.endsWith('/api-keys')) {
              return openDashboard(input, init);
            }
            if (init?.method === 'POST') {
              listFails = true;
              return Response.json({ roomCode: '000001', roomGeneration: 3, status: 'suspended' });
            }
            return listFails
              ? Response.json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, { status: 503 })
              : openDashboard(input, init);
          }),
        );
        const result = () =>
          button === 'Register'
            ? document.querySelector<HTMLElement>('[data-pro-room-status]')!
            : line('000001');

        if (button === 'Register') {
          document.querySelector<HTMLInputElement>('[data-pro-room-code]')!.value = '000001';
          document
            .querySelector('[data-pro-room-form]')!
            .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        } else {
          press('000001', button);
        }
        await vi.waitFor(() =>
          expect(result().textContent).toBe(
            `000001 ${done} The room list could not be refreshed; press Refresh to check it.`,
          ),
        );
        expect(result().classList.contains('is-error')).toBe(false);
        if (button !== 'Register') {
          await vi.waitFor(() =>
            expect(
              [...row('000001').querySelectorAll<HTMLButtonElement>('.pro-room-actions button')]
                .filter((control) => control.textContent === button)
                .map((control) => control.disabled),
            ).toEqual([false]),
          );
        }

        listFails = false;
        document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
        await vi.waitFor(() => expect(result().textContent).toBe(`000001 ${done}`));
      },
    );

    it.each([
      [
        'a code without a sentence of its own',
        () => Response.json({ error: 'PRO_ROOM_GENERATION_EXHAUSTED' }, { status: 409 }),
        'Room status update failed. (PRO_ROOM_GENERATION_EXHAUSTED)',
      ],
      [
        'a refusal of the room itself',
        () => Response.json({ error: 'ROOM_NOT_ACTIVE' }, { status: 409 }),
        'Only an active room can be suspended.',
      ],
      [
        'a room list that does not answer',
        () => Response.json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, { status: 503 }),
        'The PRO room list is temporarily unavailable. Refresh to check the room before trying again.',
      ],
      [
        'a lost connection',
        () => Promise.reject(new TypeError('Failed to fetch')),
        'No answer from the server. The change may have completed; refresh before retrying.',
      ],
      [
        'an answer that breaks off',
        () =>
          new Response(
            new ReadableStream({ start: (stream) => stream.error(new TypeError('network error')) }),
          ),
        'No answer from the server. The change may have completed; refresh before retrying.',
      ],
      [
        'no answer in time',
        (_path: string, signal?: AbortSignal | null) =>
          new Promise<Response>((_resolve, reject) =>
            signal!.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            ),
          ),
        'Request timed out. The change may have completed; refresh before retrying.',
      ],
    ])('explains a room button that ends with %s', async (_name, answer, text) => {
      await openRooms({ current: [roomRecord('000001')] }, answer);
      vi.useFakeTimers();
      press('000001', 'Suspend room');
      await vi.advanceTimersByTimeAsync(20_001);
      expect(line('000001').textContent).toBe(text);
      expect(line('000001').classList.contains('is-error')).toBe(true);
    });

    it('shows a changed room in the row that has the number now', async () => {
      const rooms = { current: [roomRecord('000001'), roomRecord('000002')] };
      await openRooms(rooms, () => {
        rooms.current = [roomRecord('000001', { roomGeneration: 4 })];
        return Response.json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, { status: 409 });
      });

      press('000001', 'Issue owner recovery link');
      await vi.waitFor(() => expect(row('000001').dataset.proRoomGeneration).toBe('4'));
      expect(line('000001').textContent).toContain('now refers to a different room');
      expect(topLine()).toBe('');
    });

    it('keeps a typed label and key settings until they are saved or the room is a new one', async () => {
      const rooms = { current: [roomRecord('000001')] };
      let issuing: 'fails' | 'works' = 'fails';
      await openRooms(rooms, (path, _signal, method) => {
        const room = { roomCode: '000001', roomGeneration: rooms.current[0]!.roomGeneration };
        if (path.endsWith('/label')) {
          return Response.json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, { status: 409 });
        }
        if (method !== 'POST') return Response.json({ ...room, keys: [], maxActiveKeys: 3 });
        return issuing === 'fails'
          ? Response.json({ error: 'DEVELOPER_API_ADMIN_UNAVAILABLE' }, { status: 503 })
          : Response.json({ ...room, apiKey: 'mxqr_live_example', key: { keyId: 'Key001' } });
      });
      const find = <T extends HTMLElement>(selector: string) =>
        row('000001').querySelector<T>(selector)!;
      const label = () => find<HTMLInputElement>('[data-pro-room-label-form] input');
      const save = () => find<HTMLButtonElement>('[data-pro-room-label-form] button');
      const keySettings = () =>
        ['input', 'select[name="preset"]', 'select[name="days"]'].map(
          (field) => find<HTMLInputElement>(`[data-pro-room-api-form] ${field}`).value,
        );
      const type = (field: HTMLInputElement, value: string) => {
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const submit = (form: string) =>
        find(form).dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
      const redraw = async () => {
        const before = row('000001');
        document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
        await vi.waitFor(() => expect(row('000001')).not.toBe(before));
        await vi.waitFor(() => expect(find('[data-pro-room-api-form]')).not.toBeNull());
      };
      row('000001').open = true;
      await vi.waitFor(() => expect(find('[data-pro-room-api-form]')).not.toBeNull());

      type(label(), 'Late night room');
      type(find('[data-pro-room-api-form] input'), 'Lobby screen');
      type(find('[data-pro-room-api-form] select[name="preset"]'), 'full');
      type(find('[data-pro-room-api-form] select[name="days"]'), '365');
      await redraw();
      expect(label().value).toBe('Late night room');
      expect(save().disabled).toBe(false);
      expect(keySettings()).toEqual(['Lobby screen', 'full', '365']);

      submit('[data-pro-room-api-form]');
      await vi.waitFor(() =>
        expect(find('[data-pro-room-api-status]').textContent).toBe(
          'API key management is temporarily unavailable. Try again.',
        ),
      );
      expect(keySettings()).toEqual(['Lobby screen', 'full', '365']);

      issuing = 'works';
      submit('[data-pro-room-api-form]');
      await vi.waitFor(() =>
        expect(find('[data-pro-room-api-status]').textContent).toBe('API key issued. Copy it now.'),
      );
      expect(keySettings()).toEqual(['', 'read', '90']);

      // The number was deleted and registered again meanwhile.
      rooms.current = [roomRecord('000001', { roomGeneration: 4, label: 'New room' })];
      submit('[data-pro-room-label-form]');
      await vi.waitFor(() => expect(label().value).toBe('New room'));
      expect(save().disabled).toBe(true);
      expect(line('000001').textContent).toContain('now refers to a different room');
    });

    it.each([
      { action: 'Revoke', method: 'DELETE' },
      { action: 'Issue API key', method: 'POST' },
    ])('lists the keys of the new room after a stale $action', async ({ action, method }) => {
      const rooms = { current: [roomRecord('000001')] };
      const sent: string[] = [];
      await openRooms(rooms, (_path, _signal, requestMethod) => {
        if (requestMethod === method) {
          sent.push(method);
          rooms.current = [roomRecord('000001', { roomGeneration: 4 })];
          return Response.json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, { status: 409 });
        }
        const roomGeneration = rooms.current[0]!.roomGeneration;
        return Response.json({
          roomCode: '000001',
          roomGeneration,
          maxActiveKeys: 3,
          keys: [
            {
              keyId: `Generation${roomGeneration}Key001`,
              label: `Key of generation ${roomGeneration}`,
              scopes: ['room:read'],
              status: 'active',
              expiresAt: Date.now() + 86_400_000,
            },
          ],
        });
      });
      const keys = () => row('000001').querySelector('.pro-room-api-key-list')?.textContent;
      row('000001').open = true;
      row('000001').dispatchEvent(new Event('toggle'));
      await vi.waitFor(() => expect(keys()).toContain('Key of generation 3'));

      const form = row('000001').querySelector('.pro-room-api-form')!;
      form.querySelector<HTMLInputElement>('input')!.value = 'Cafe controller';
      if (action === 'Revoke') {
        row('000001').querySelector<HTMLButtonElement>('.pro-room-api-key-actions button')!.click();
      } else {
        form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
      }
      await vi.waitFor(() => expect(keys()).toContain('Key of generation 4'));
      expect(keys()).not.toContain('Key of generation 3');
      expect(sent).toEqual([method]);
      expect(line('000001').textContent).toContain('now refers to a different room');
      expect(line('000001').classList.contains('is-error')).toBe(true);
    });

    it('says why no further API key can be issued', async () => {
      const key = (index: number) => ({
        keyId: `ActiveKeyId0000${index}`,
        label: `Key ${index}`,
        scopes: ['room:read'],
        status: 'active',
        expiresAt: Date.now() + 86_400_000,
      });
      const issue = () =>
        row('000001').querySelector<HTMLButtonElement>('.pro-room-api-form button')!;
      let count = 3;
      await openRooms({ current: [roomRecord('000001')] }, () =>
        Response.json({
          roomCode: '000001',
          roomGeneration: 3,
          maxActiveKeys: 3,
          keys: Array.from({ length: count }, (_, index) => key(index)),
        }),
      );
      const reason = () => document.getElementById('pro-room-000001-key-reason')?.textContent;
      row('000001').open = true;
      row('000001').dispatchEvent(new Event('toggle'));
      await vi.waitFor(() =>
        expect(reason()).toBe('3 of 3 keys are active. Revoke one to issue another.'),
      );
      expect(issue().disabled).toBe(true);
      expect(issue().getAttribute('aria-describedby')).toBe('pro-room-000001-key-reason');

      count = 2;
      row('000001').open = false;
      row('000001').dispatchEvent(new Event('toggle'));
      row('000001').open = true;
      row('000001').dispatchEvent(new Event('toggle'));
      await vi.waitFor(() => expect(reason()).toBeUndefined());
      expect(issue().disabled).toBe(false);
    });

    it('explains an activation link refused for a room that was suspended meanwhile', async () => {
      const rooms = { current: [roomRecord('000001', { activationState: 'unactivated' })] };
      await openRooms(rooms, () => {
        rooms.current = [roomRecord('000001', { status: 'suspended' })];
        return Response.json({ error: 'PRO_ROOM_SUSPENDED' }, { status: 409 });
      });

      press('000001', 'Issue activation link');
      await vi.waitFor(() =>
        expect(row('000001').querySelector('.pro-room-state')?.textContent).toBe('Suspended'),
      );
      expect(line('000001').textContent).toBe(
        'This room is suspended. Resume it before issuing an API key or a link.',
      );
    });

    it.each([
      [
        'PRO_ROOM_REGISTRY_UNAVAILABLE',
        'The PRO room records could not be read. Try again in a moment.',
      ],
      [
        'PRO_GRANT_OWNER_BACKFILL_REQUIRED',
        "A PRO room owner's record could not be confirmed. Try again in a moment.",
      ],
    ])('asks only for another try when a link is refused with %s', async (code, text) => {
      const rooms = {
        current: [
          roomRecord('000001', { activationState: 'unactivated' }),
          roomRecord('000002', { ownerAccountLinked: true }),
        ],
      };
      await openRooms(rooms, () => Response.json({ error: code }, { status: 503 }));

      press('000001', 'Issue activation link');
      await vi.waitFor(() => expect(line('000001').textContent).toBe(text));

      press('000002', 'Issue owner recovery link');
      await vi.waitFor(() => expect(line('000002').textContent).toBe(text));

      press('000002', 'Transfer ownership');
      const dialog = document.querySelector<HTMLDialogElement>('.pro-room-transfer-dialog')!;
      const input = dialog.querySelector<HTMLInputElement>('input')!;
      input.value = 'New owner';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      dialog
        .querySelector('form')!
        .dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(dialog.textContent).toContain(text));
      expect(input.value).toBe('New owner');
    });

    it('offers no activation link for a suspended room, which is active already', async () => {
      const rooms = {
        current: [
          roomRecord('000001', { status: 'suspended', suspensionReason: 'operator_suspended' }),
        ],
      };
      await openRooms(rooms, () => Response.json({ ok: true }));

      const shown = [
        ...row('000001').querySelectorAll<HTMLElement>('.pro-room-actions > *'),
      ].filter((action) => !action.hidden);
      expect(shown.map((action) => action.textContent)).toEqual(['Resume room']);
      expect(row('000001').textContent).not.toContain('before issuing a link');
    });

    it('asks for the API keys of an open room once each time the list is drawn', async () => {
      const usedAt = new Date(2026, 11, 25, 12).getTime();
      let reads = 0;
      await openRooms({ current: [roomRecord('000001')] }, (path) => {
        expect(path).toBe('/api/admin/pro-rooms/000001/api-keys');
        reads += 1;
        return Response.json({
          roomCode: '000001',
          roomGeneration: 3,
          maxActiveKeys: 3,
          keys: [
            {
              keyId: 'ActiveKeyId00001',
              label: 'Friend bot',
              scopes: [],
              status: 'active',
              expiresAt: usedAt,
              lastUsedAt: usedAt,
            },
          ],
        });
      });
      const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
      row('000001').open = true;
      await vi.waitFor(() => expect(row('000001').textContent).toContain('Friend bot'));
      await settled();
      expect(reads).toBe(1);
      // Only the hour of the last use is stored.
      expect(row('000001').textContent).toContain('Last used Dec 25, 2026, 12:00–13:00');

      const before = row('000001');
      document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
      await vi.waitFor(() => expect(row('000001')).not.toBe(before));
      expect(row('000001').open).toBe(true);
      await vi.waitFor(() => expect(reads).toBe(2));
      await settled();
      expect(reads).toBe(2);
    });

    it('moves the error of a room that left the list to the line above it', async () => {
      const rooms = { current: [roomRecord('000001'), roomRecord('000002')] };
      await openRooms(rooms, () => {
        rooms.current = [roomRecord('000001')];
        return Response.json({ error: 'PRO_ROOM_NOT_FOUND' }, { status: 404 });
      });

      press('000002', 'Issue owner recovery link');
      await vi.waitFor(() => expect(row('000002')).toBeNull());
      expect(topLine()).toBe('This PRO room is not registered.');
      expect(line('000001').textContent).toBe('');
    });

    it.each([
      {
        label: 'Copy key',
        button: () => row('000001').querySelector('.pro-room-api-secret-row button')!,
        show: () => {
          const form = row('000001').querySelector('.pro-room-api-form')!;
          form.querySelector<HTMLInputElement>('input')!.value = 'Cafe controller';
          form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
        },
      },
      {
        label: 'Copy link',
        button: () => document.querySelector('[data-pro-room-claim-copy]')!,
        show: () => press('000001', 'Issue owner recovery link'),
      },
    ])('returns to $label 1.6 seconds after the last press', async ({ label, button, show }) => {
      const writeText = vi.fn(async () => {});
      vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
      await openRooms({ current: [roomRecord('000001')] }, () =>
        Response.json({
          roomCode: '000001',
          roomGeneration: 3,
          maxActiveKeys: 3,
          keys: [],
          apiKey: 'mxqr_live_one-time-secret',
          recoveryUrl: 'https://musixquare.com/000001#pro-recovery=one-time-secret',
        }),
      );
      row('000001').open = true;
      row('000001').dispatchEvent(new Event('toggle'));
      await vi.waitFor(() =>
        expect(
          row('000001').querySelector('.pro-room-api-form button')?.hasAttribute('disabled'),
        ).toBe(false),
      );
      show();
      await vi.waitFor(() =>
        expect(
          [...document.querySelectorAll('input')].some((input) =>
            input.value.endsWith('one-time-secret'),
          ),
        ).toBe(true),
      );
      expect(button().textContent).toBe(label);

      vi.useFakeTimers();
      const copy = button() as HTMLButtonElement;
      copy.click();
      await vi.advanceTimersByTimeAsync(1000);
      expect(copy.textContent).toBe('Copied');
      copy.click();
      await vi.advanceTimersByTimeAsync(1500);
      expect(copy.textContent).toBe('Copied');
      await vi.advanceTimersByTimeAsync(100);
      expect(copy.textContent).toBe(label);
      expect(writeText).toHaveBeenCalledTimes(2);
    });

    it('drops the results when the session ends', async () => {
      const rooms = { current: [roomRecord('000001')] };
      await openRooms(rooms, () => Response.json({ error: 'UNAUTHORIZED' }, { status: 401 }));

      press('000001', 'Suspend room');
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(true),
      );
      const before = row('000001');
      document
        .querySelector('[data-login-form]')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
      );
      document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
      await vi.waitFor(() => expect(row('000001')).not.toBe(before));
      expect(line('000001').textContent).toBe('');
    });
  });

  it.each([
    {
      name: 'a new room',
      answer: { room: { roomCode: '000005', label: 'New name' }, alreadyRegistered: false },
      text: '000005 registered.',
      kept: ['', ''],
    },
    {
      name: 'a room whose provisioning is finished now',
      answer: { room: { roomCode: '000005', label: 'First name' }, alreadyRegistered: false },
      text: '000005 registered. It keeps its earlier label “First name”. To rename it, open it in the list below.',
      kept: ['', ''],
    },
    {
      name: 'a number that has a room already',
      answer: { room: { roomCode: '000005', label: 'First name' }, alreadyRegistered: true },
      text: '000005 is already registered as “First name”. Nothing was changed. To rename it, open it in the list below.',
      kept: ['000005', 'New name'],
    },
  ])('says what Register did for $name', async ({ answer, text, kept }) => {
    installAdminDom();
    const sent: unknown[] = [];
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (path === '/api/admin/pro-rooms' && init?.method === 'POST') {
          sent.push(JSON.parse(String(init.body)));
          return Response.json(answer);
        }
        return Response.json({ cards: [], summary: {}, rooms: [] });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    const fields = ['code', 'label'].map((field) =>
      document.querySelector<HTMLInputElement>(`[data-pro-room-${field}]`)!,
    );
    fields[0]!.value = '000005';
    fields[1]!.value = 'New name';
    document
      .querySelector('[data-pro-room-form]')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-pro-room-status]')?.textContent).toBe(text),
    );
    expect(sent).toEqual([{ roomCode: '000005', label: 'New name' }]);
    expect(fields.map((field) => field.value)).toEqual(kept);
  });

  it('fails closed when a registry row has no valid room generation', async () => {
    installAdminDom();
    let apiKeyRequests = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000001',
              label: 'Invalid registry row',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname.includes('/api-keys')) apiKeyRequests += 1;
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const room = await vi.waitFor(() => {
      const item = document.querySelector<HTMLDetailsElement>('[data-pro-room-item="000001"]');
      expect(item).not.toBeNull();
      return item!;
    });
    expect(room.querySelector('.pro-room-actions')).toBeNull();
    expect(room.querySelector('[data-pro-room-destroy]')).toBeNull();
    expect(room.textContent).toContain('Room generation is unavailable');
    room.open = true;
    room.dispatchEvent(new Event('toggle'));
    await Promise.resolve();
    expect(apiKeyRequests).toBe(0);
  });

  it('expands one room, manages API keys, and clears a one-time key when collapsed', async () => {
    installAdminDom();
    const apiKey = 'mxqr_live_one-time-secret';
    const keyRecord = {
      keyId: 'ActiveKeyId00001',
      label: 'Friend bot',
      scopes: ['room:read', 'queue:read'],
      status: 'active',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
      revokedAt: null,
      lastUsedAt: null,
    };
    let issuedBody: unknown;
    let revoked = false;
    let apiKeyListReads = 0;
    let resolveInitialApiKeys: ((response: Response) => void) | undefined;
    const initialApiKeys = new Promise<Response>((resolve) => {
      resolveInitialApiKeys = resolve;
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000001',
              roomGeneration: 4,
              label: 'Friends room',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000001/api-keys') {
        if (init?.method === 'POST') {
          expect(new Headers(init.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
          issuedBody = JSON.parse(String(init.body));
          return Response.json({
            roomCode: '000001',
            roomGeneration: 4,
            apiKey,
            key: keyRecord,
          });
        }
        apiKeyListReads += 1;
        if (apiKeyListReads === 1) return initialApiKeys;
        return Response.json({
          roomCode: '000001',
          roomGeneration: 4,
          maxActiveKeys: 3,
          keys: revoked ? [] : [keyRecord],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000001/api-keys/ActiveKeyId00001') {
        expect(init?.method).toBe('DELETE');
        expect(new Headers(init?.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
        expect(JSON.parse(String(init?.body))).toEqual({ roomGeneration: 4 });
        revoked = true;
        return Response.json({
          ok: true,
          roomCode: '000001',
          roomGeneration: 4,
          keyId: 'ActiveKeyId00001',
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const room = await vi.waitFor(() => {
      const value = document.querySelector<HTMLDetailsElement>('[data-pro-room-item="000001"]');
      expect(value).not.toBeNull();
      return value!;
    });
    expect(room.open).toBe(false);
    expect(room.querySelector('.pro-room-actions')?.textContent).toContain('Suspend room');

    room.open = true;
    room.dispatchEvent(new Event('toggle'));
    const loadingPanel = room.querySelector<HTMLElement>('[data-pro-room-api-panel="000001"]');
    expect(loadingPanel?.getAttribute('aria-busy')).toBe('true');
    expect(loadingPanel?.querySelector('.pro-room-api-form.is-loading')).not.toBeNull();
    expect(loadingPanel?.querySelector('.pro-room-api-key.is-loading')).not.toBeNull();
    expect(loadingPanel?.querySelector('[role="status"]')?.textContent).toBe('Loading API keys...');
    expect(loadingPanel?.querySelector('[data-pro-room-api-form="000001"]')).toBeNull();
    resolveInitialApiKeys?.(
      Response.json({
        roomCode: '000001',
        roomGeneration: 4,
        maxActiveKeys: 3,
        keys: [keyRecord],
      }),
    );
    await vi.waitFor(() => {
      expect(
        room.querySelector<HTMLFormElement>('[data-pro-room-api-form="000001"]'),
      ).not.toBeNull();
      expect(room.querySelector('.pro-room-api-key')?.textContent).toContain('Friend bot');
    });
    expect(loadingPanel?.hasAttribute('aria-busy')).toBe(false);
    expect(loadingPanel?.querySelector('.pro-room-api-form.is-loading')).toBeNull();

    const form = room.querySelector<HTMLFormElement>('[data-pro-room-api-form="000001"]');
    const label = form?.elements.namedItem('label') as HTMLInputElement | null;
    const preset = form?.elements.namedItem('preset') as HTMLSelectElement | null;
    const days = form?.elements.namedItem('days') as HTMLSelectElement | null;
    if (label) label.value = 'Cafe controller';
    if (preset) preset.value = 'playlist';
    if (days) days.value = '365';
    form?.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(
        room.querySelector<HTMLInputElement>('[aria-label="000001 Developer API key"]')?.value,
      ).toBe(apiKey);
    });
    expect(issuedBody).toMatchObject({
      roomGeneration: 4,
      label: 'Cafe controller',
      days: 365,
      scopes: [
        'room:read',
        'playback:read',
        'playback:control',
        'queue:read',
        'queue:write',
        'media:upload',
        'effects:read',
      ],
    });
    expect((issuedBody as { requestId?: string }).requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    room.open = false;
    room.dispatchEvent(new Event('toggle'));
    expect(room.querySelector('[aria-label="000001 Developer API key"]')).toBeNull();

    room.open = true;
    room.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => {
      expect(
        room.querySelector<HTMLButtonElement>('.pro-room-api-key-actions button'),
      ).not.toBeNull();
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    room.querySelector<HTMLButtonElement>('.pro-room-api-key-actions button')?.click();
    await vi.waitFor(() => {
      expect(revoked).toBe(true);
      expect(room.querySelector('.pro-room-api-key')).toBeNull();
      expect(room.querySelector('.pro-room-api-empty')?.textContent).toContain('No API keys');
    });
  });

  it('offers No expiry only in the Developer API smoke room and lists such a key as No expiry', async () => {
    installAdminDom();
    // No expiry is a 36,525-day (100-year) key, which only room 000001 may hold.
    const noExpiryDays = 36_525;
    const dayMs = 86_400_000;
    const createdAt = Date.now();
    const keyRecord = (keyId: string, label: string, days: number) => ({
      keyId,
      label,
      scopes: ['room:read'],
      status: 'active',
      createdAt,
      updatedAt: createdAt,
      expiresAt: createdAt + days * dayMs,
      revokedAt: null,
      lastUsedAt: null,
    });
    let issuedBody: unknown;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: ['000001', '000002'].map((roomCode) => ({
            roomCode,
            roomGeneration: 4,
            label: `Room ${roomCode}`,
            status: 'registered',
            activationState: 'active',
            ownerAccountLinked: true,
            createdAt,
          })),
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000001/api-keys') {
        if (init?.method === 'POST') {
          issuedBody = JSON.parse(String(init.body));
          return Response.json({
            roomCode: '000001',
            roomGeneration: 4,
            apiKey: 'mxqr_live_one-time-secret',
            key: keyRecord('SmokeKeyId000002', 'Next release smoke', noExpiryDays),
          });
        }
        return Response.json({
          roomCode: '000001',
          roomGeneration: 4,
          maxActiveKeys: 3,
          keys: [
            keyRecord('SmokeKeyId000001', 'Release smoke', noExpiryDays),
            keyRecord('CafeKeyId0000001', 'Cafe controller', 90),
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000002/api-keys') {
        return Response.json({
          roomCode: '000002',
          roomGeneration: 4,
          maxActiveKeys: 3,
          keys: [keyRecord('YearKeyId0000001', 'Yearly bot', 365)],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    const openRoom = async (roomCode: string) => {
      const room = await vi.waitFor(() => {
        const value = document.querySelector<HTMLDetailsElement>(
          `[data-pro-room-item="${roomCode}"]`,
        );
        expect(value).not.toBeNull();
        return value!;
      });
      room.open = true;
      room.dispatchEvent(new Event('toggle'));
      const form = await vi.waitFor(() => {
        const value = room.querySelector<HTMLFormElement>(`[data-pro-room-api-form="${roomCode}"]`);
        expect(value).not.toBeNull();
        expect(room.querySelector('.pro-room-api-key')).not.toBeNull();
        return value!;
      });
      const days = form.elements.namedItem('days') as HTMLSelectElement | null;
      const expiryOf = (label: string) =>
        [...room.querySelectorAll<HTMLElement>('.pro-room-api-key')]
          .find((item) => item.querySelector('strong')?.textContent === label)
          ?.querySelector('.pro-room-api-key-meta small')?.textContent;
      return { room, form, days, expiryOf };
    };
    const optionsOf = (select: HTMLSelectElement | null) =>
      [...(select?.options || [])].map((option) => [option.value, option.textContent]);
    const dayOptions = [
      ['30', '30 days'],
      ['90', '90 days'],
      ['180', '180 days'],
      ['365', '365 days'],
    ];

    const smoke = await openRoom('000001');
    expect(optionsOf(smoke.days)).toEqual([...dayOptions, [String(noExpiryDays), 'No expiry']]);
    expect(smoke.days?.value).toBe('90');
    expect(smoke.expiryOf('Release smoke')).toBe('No expiry');
    expect(smoke.expiryOf('Cafe controller')).toMatch(/^Expires /);

    const label = smoke.form.elements.namedItem('label') as HTMLInputElement | null;
    if (label) label.value = 'Next release smoke';
    if (smoke.days) smoke.days.value = String(noExpiryDays);
    smoke.form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(
        smoke.room.querySelector<HTMLInputElement>('[aria-label="000001 Developer API key"]')
          ?.value,
      ).toBe('mxqr_live_one-time-secret');
    });
    expect(issuedBody).toMatchObject({
      roomGeneration: 4,
      label: 'Next release smoke',
      days: noExpiryDays,
      scopes: ['room:read', 'playback:read', 'queue:read', 'effects:read'],
    });

    const other = await openRoom('000002');
    expect(optionsOf(other.days)).toEqual(dayOptions);
    expect(other.expiryOf('Yearly bot')).toMatch(/^Expires /);
    expect(
      other.room.querySelector('[data-pro-room-api-panel="000002"]')?.textContent,
    ).not.toContain('No expiry');
  });

  it('discards a room-code-only API-key response before rendering a reused room generation', async () => {
    installAdminDom();
    let apiKeyListReads = 0;
    const keyRecord = (keyId: string, label: string) => ({
      keyId,
      label,
      scopes: ['room:read'],
      status: 'active',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      expiresAt: Date.now() + 86_400_000,
      revokedAt: null,
      lastUsedAt: null,
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000002',
              roomGeneration: 1,
              label: 'Reused room',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/000002/api-keys') {
        apiKeyListReads += 1;
        return apiKeyListReads === 1
          ? Response.json({
              roomCode: '000002',
              maxActiveKeys: 3,
              keys: [keyRecord('StaleKeyId000001', 'stale generation-zero key')],
            })
          : Response.json({
              roomCode: '000002',
              roomGeneration: 1,
              maxActiveKeys: 3,
              keys: [keyRecord('FreshKeyId000001', 'fresh generation-one key')],
            });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    const room = await vi.waitFor(() => {
      const value = document.querySelector<HTMLDetailsElement>('[data-pro-room-item="000002"]');
      expect(value).not.toBeNull();
      return value!;
    });
    room.open = true;
    room.dispatchEvent(new Event('toggle'));

    await vi.waitFor(() => {
      expect(apiKeyListReads).toBeGreaterThanOrEqual(2);
      expect(document.body.textContent).toContain('fresh generation-one key');
    });
    expect(document.body.textContent).not.toContain('stale generation-zero key');
  });

  it('requires both exact room codes before detaching a legacy duplicate owner', async () => {
    installAdminDom();
    let detached = false;
    const detachRequests: Array<RequestInit> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/098108/legacy-owner-detach') {
        detachRequests.push(init || {});
        if (detachRequests.length === 1) {
          return Response.json({ error: 'PRO_ROOM_OWNER_DETACH_AUDIT_PENDING' }, { status: 503 });
        }
        detached = true;
        return Response.json({
          ok: true,
          roomCode: '098108',
          roomGeneration: 12,
          status: 'suspended',
          suspensionReason: 'ownership_transfer_pending',
          ownerAccountLinked: false,
          retainedRoomCode: '000001',
          changed: true,
        });
      }
      if (url.pathname === '/api/admin/pro-rooms/098108/owner-recovery-claim') {
        return Response.json({
          roomCode: '098108',
          roomGeneration: 12,
          recoveryUrl: 'https://musixquare.com/098108#pro-recovery=stale-secret',
          expiresAt: Date.now() + 10 * 60 * 1000,
          ownerAccountLinked: true,
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [
            {
              roomCode: '000001',
              roomGeneration: 4,
              label: 'Retained owner room',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              createdAt: Date.now(),
            },
            {
              roomCode: '098108',
              roomGeneration: 12,
              label: 'Legacy duplicate room',
              status: detached ? 'suspended' : 'registered',
              suspensionReason: detached ? 'ownership_transfer_pending' : null,
              activationState: 'active',
              ownerAccountLinked: !detached,
              ownerHasAnotherRoom: !detached,
              ownerTransferPrepared: false,
              createdAt: Date.now(),
            },
            {
              roomCode: '000002',
              roomGeneration: 2,
              label: 'Already ownerless room',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: false,
              createdAt: Date.now(),
            },
            {
              roomCode: '000003',
              roomGeneration: 1,
              label: 'Only room of its owner',
              status: 'registered',
              activationState: 'active',
              ownerAccountLinked: true,
              ownerHasAnotherRoom: false,
              createdAt: Date.now(),
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const detachButton = await vi.waitFor(() => {
      const value = document.querySelector<HTMLButtonElement>(
        '[data-pro-room-owner-detach="098108"]',
      );
      expect(value?.textContent).toBe('Detach legacy owner');
      return value!;
    });
    expect(document.querySelector('[data-pro-room-owner-detach="000002"]')).toBeNull();
    expect(document.querySelector('[data-pro-room-owner-detach="000003"]')).toBeNull();
    expect(
      document.querySelector('[data-pro-room-item="000003"]')?.textContent?.toLowerCase(),
    ).not.toContain('legacy');
    expect(detachButton.closest('.pro-room-owner-repair')?.textContent).toContain(
      'This is not transfer or deletion',
    );
    const targetRow = detachButton.closest('[data-pro-room-item="098108"]')!;
    const recoveryButton = [...targetRow.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Issue owner recovery link',
    )!;
    recoveryButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-pro-room-claim]')?.hidden).toBe(false);
      expect(
        document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value,
      ).toContain('stale-secret');
    });
    detachButton.focus();
    detachButton.click();

    const dialog = document.querySelector<HTMLDialogElement>(
      '[data-pro-room-owner-detach-dialog]',
    )!;
    const retainedInput = dialog.querySelector<HTMLInputElement>(
      '[data-pro-room-owner-detach-retained]',
    )!;
    const targetInput = dialog.querySelector<HTMLInputElement>(
      '[data-pro-room-owner-detach-target]',
    )!;
    const confirm = dialog.querySelector<HTMLButtonElement>(
      '[data-pro-room-owner-detach-confirm]',
    )!;
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(retainedInput);
    expect(confirm.disabled).toBe(true);
    expect(dialog.textContent).toContain(
      'room number, playlist, uploads, and settings stay intact',
    );

    window.dispatchEvent(new Event('pagehide'));
    expect(dialog.open).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-pro-room-claim]')?.hidden).toBe(true);
    expect(detachRequests).toHaveLength(0);
    recoveryButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-pro-room-claim]')?.hidden).toBe(false);
    });
    detachButton.click();
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(retainedInput);

    retainedInput.value = '098108';
    retainedInput.dispatchEvent(new Event('input', { bubbles: true }));
    targetInput.value = '098108';
    targetInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(confirm.disabled).toBe(true);
    expect(detachRequests).toHaveLength(0);

    retainedInput.value = '000001';
    retainedInput.dispatchEvent(new Event('input', { bubbles: true }));
    targetInput.value = '098107';
    targetInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(confirm.disabled).toBe(true);

    targetInput.value = '098108';
    targetInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(confirm.disabled).toBe(false);
    confirm.click();

    await vi.waitFor(() => {
      expect(detachRequests).toHaveLength(1);
      expect(dialog.open).toBe(true);
      expect(dialog.querySelector('[data-pro-room-owner-detach-error]')?.textContent).toContain(
        'retry the same repair',
      );
      expect(dialog.querySelector('[data-pro-room-owner-detach-error]')?.textContent).toContain(
        'Do not refresh',
      );
      expect(confirm.disabled).toBe(false);
    });
    confirm.click();

    await vi.waitFor(() => {
      expect(detachRequests).toHaveLength(2);
      expect(dialog.open).toBe(false);
      expect(document.querySelector('[data-pro-room-owner-detach="098108"]')).toBeNull();
      expect(document.querySelector('[data-pro-room-item="098108"]')?.textContent).toContain(
        'Ownership transfer required',
      );
      expect(document.querySelector<HTMLElement>('[data-pro-room-claim]')?.hidden).toBe(true);
      expect(document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]')?.value).toBe('');
    });
    const request = detachRequests[0];
    expect(request.method).toBe('POST');
    expect(new Headers(request.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
    expect(JSON.parse(String(request.body))).toEqual({
      roomGeneration: 12,
      retainRoomCode: '000001',
      confirmRoomCode: '098108',
    });
    expect(
      document.querySelector(
        '[data-pro-room-item="098108"] .pro-room-controls [data-pro-room-action-status]',
      )?.textContent,
    ).toContain('owner authority detached');
    expect(adminStyles).toMatch(
      /\.pro-room-owner-detach-dialog[\s\S]*@media \(max-width: 560px\)[\s\S]*\.pro-room-owner-detach-dialog/,
    );
  });

  it('requires an exact room-code confirmation before permanently deleting a room', async () => {
    installAdminDom();
    let deleted = false;
    let deleteAttempts = 0;
    const deleteRequests: Array<RequestInit> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (
        url.pathname === '/api/admin/pro-rooms/000001' &&
        String(init?.method || 'GET').toUpperCase() === 'DELETE'
      ) {
        deleteAttempts += 1;
        deleteRequests.push(init || {});
        if (deleteAttempts === 1) {
          return Response.json({ error: 'DELETE_TEMPORARILY_UNAVAILABLE' }, { status: 503 });
        }
        deleted = true;
        return Response.json({
          ok: true,
          roomCode: '000001',
          roomGeneration: 9,
          status: 'destroyed',
        });
      }
      if (url.pathname === '/api/admin/pro-rooms') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: deleted
            ? []
            : [
                {
                  roomCode: '000001',
                  roomGeneration: 9,
                  label: 'Friends room',
                  status: 'registered',
                  activationState: 'active',
                  ownerAccountLinked: true,
                  createdAt: Date.now(),
                },
              ],
        });
      }
      if (url.pathname === '/api/admin/articles') {
        return Response.json({ generatedAt: new Date().toISOString(), articles: [] });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          announcement: {},
          history: [],
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();

    const destroyButton = await vi.waitFor(() => {
      const value = document.querySelector<HTMLButtonElement>('[data-pro-room-destroy="000001"]');
      expect(value?.textContent).toBe('Delete room permanently');
      return value!;
    });
    destroyButton.focus();
    destroyButton.click();

    const dialog = document.querySelector<HTMLDialogElement>('[data-pro-room-destroy-dialog]')!;
    const input = dialog.querySelector<HTMLInputElement>('[data-pro-room-destroy-input]')!;
    const confirm = dialog.querySelector<HTMLButtonElement>('[data-pro-room-destroy-confirm]')!;
    const cancel = dialog.querySelector<HTMLButtonElement>('[data-pro-room-destroy-cancel]')!;
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe('pro-room-destroy-title');
    expect(document.activeElement).toBe(input);
    expect(confirm.disabled).toBe(true);
    expect(deleteAttempts).toBe(0);

    // A stray letter goes and the caret stays where the number was edited.
    input.value = '00a001';
    input.setSelectionRange(3, 3);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.value).toBe('00001');
    expect(input.selectionStart).toBe(2);

    input.value = '000002';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(confirm.disabled).toBe(true);
    input.value = '000001';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(confirm.disabled).toBe(false);

    cancel.click();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(destroyButton);
    expect(deleteAttempts).toBe(0);

    destroyButton.click();
    expect(dialog.open).toBe(true);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog.open).toBe(false);
    expect(deleteAttempts).toBe(0);

    destroyButton.click();
    input.value = '000001';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    confirm.click();
    await vi.waitFor(() => {
      expect(deleteAttempts).toBe(1);
      expect(dialog.querySelector('[data-pro-room-destroy-error]')?.textContent).toContain(
        'DELETE_TEMPORARILY_UNAVAILABLE',
      );
    });
    expect(dialog.open).toBe(true);
    expect(confirm.disabled).toBe(false);

    const firstRequest = deleteRequests[0];
    expect(new Headers(firstRequest.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
    const firstBody = JSON.parse(String(firstRequest.body)) as {
      confirmRoomCode?: string;
      roomGeneration?: number;
      requestId?: string;
    };
    expect(firstBody.confirmRoomCode).toBe('000001');
    expect(firstBody.roomGeneration).toBe(9);
    expect(firstBody.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    confirm.click();
    await vi.waitFor(() => {
      expect(deleteAttempts).toBe(2);
      expect(dialog.open).toBe(false);
      expect(document.querySelector('[data-pro-room-item="000001"]')).toBeNull();
    });
    const secondBody = JSON.parse(String(deleteRequests[1].body)) as { requestId?: string };
    expect(secondBody.requestId).toBe(firstBody.requestId);
    expect(document.activeElement).toBe(
      document.querySelector<HTMLElement>('[data-pro-room-list-status]'),
    );
  });

  it('keeps ASAMO voucher plaintext memory-only while operating inside PRO Rooms', async () => {
    installAdminDom();
    const proView = document.querySelector<HTMLElement>('[data-admin-view="pro-rooms"]')!;
    const form = document.querySelector<HTMLFormElement>('[data-pro-room-form]')!;
    const registerPanel = document.createElement('section');
    registerPanel.className = 'panel pro-room-register-panel';
    proView.insertBefore(registerPanel, form);
    registerPanel.appendChild(form);

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mxqr-vouchers'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const voucherMutations: Array<any> = [];
    const registeredEventRooms = new Map<string, any>();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      const method = String(init?.method || 'GET').toUpperCase();
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/announcement') {
        return Response.json({ announcement: {}, history: [] });
      }
      if (url.pathname === '/api/admin/pro-rooms' && method === 'GET') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          rooms: [...registeredEventRooms.values()],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}'));
        const room = {
          roomCode: body.roomCode,
          roomGeneration: 0,
          label: body.label,
          status: 'registered',
          activationState: 'unactivated',
        };
        registeredEventRooms.set(room.roomCode, room);
        return Response.json({ room }, { status: 201 });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns' && method === 'GET') {
        return Response.json({
          campaigns: [
            {
              campaign: { slug: 'asamo-0', title: 'ASAMO', status: 'draft', startsAt: null },
              counts: { total: 0, available: 0, redeemed: 0, revoked: 0 },
              pool: { roomCount: 0, firstRoomCode: null, lastRoomCode: null },
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns' && method === 'POST') {
        return Response.json({ campaign: { slug: 'asamo-0' } });
      }
      if (
        url.pathname === '/api/admin/pro-grants/campaigns/asamo-0/vouchers' &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body || '{}'));
        voucherMutations.push(body);
        if (body.dryRun) {
          return Response.json({ dryRun: true, validatedCount: 50 });
        }
        return Response.json({
          requestId: body.requestId,
          campaign: { slug: 'asamo-0' },
          count: 50,
          mappings: body.vouchers.map((voucher: any, index: number) => ({
            voucherId: `voucher_${String(index).padStart(22, 'A')}`,
            roomCode: voucher.roomCode,
            roomGeneration: 0,
            status: 'available',
          })),
        });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    const campaignPanel = document.querySelector<HTMLElement>('[data-pro-grant-campaign]');
    expect(campaignPanel).not.toBeNull();
    expect(campaignPanel?.closest('[data-admin-view]')?.getAttribute('data-admin-view')).toBe(
      'pro-rooms',
    );

    const verifyButton = campaignPanel?.querySelector<HTMLButtonElement>('[data-pro-grant-verify]');
    await vi.waitFor(() => expect(verifyButton?.disabled).toBe(false));
    verifyButton?.click();
    await vi.waitFor(() => {
      expect(campaignPanel?.textContent).toContain(
        '50 rooms will be provisioned during the apply step',
      );
    });
    expect(voucherMutations).toHaveLength(0);
    expect(registeredEventRooms.size).toBe(0);

    campaignPanel?.querySelector<HTMLButtonElement>('[data-pro-grant-create]')?.click();
    await vi.waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    expect(voucherMutations).toHaveLength(0);
    expect(registeredEventRooms.size).toBe(0);
    campaignPanel?.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.click();
    await vi.waitFor(() => expect(voucherMutations).toHaveLength(1));
    expect(registeredEventRooms.size).toBe(50);
    for (const [roomCode, room] of registeredEventRooms) {
      expect(room.label).toBe(`ASAMO 0 · ${roomCode}`);
      expect(room.status).toBe('registered');
      expect(room.activationState).toBe('unactivated');
    }
    const issued = voucherMutations[0];
    expect(issued.vouchers).toHaveLength(50);
    expect(new Set(issued.vouchers.map((voucher: any) => voucher.code))).toHaveLength(50);
    for (const voucher of issued.vouchers) {
      expect(voucher.code).toMatch(/^MXQ(?:-[0-9A-HJKMNP-TV-Z]{5}){4}$/);
    }
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(campaignPanel?.textContent).not.toContain('MXQ-');
    expect(document.body.textContent).not.toContain(issued.vouchers[0].code);
    expect(campaignPanel?.querySelector<HTMLElement>('[data-pro-grant-export]')?.hidden).toBe(
      false,
    );

    window.dispatchEvent(new Event('pagehide'));
    campaignPanel?.querySelector<HTMLButtonElement>('[data-pro-grant-copy]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(campaignPanel?.textContent).toContain('Clipboard access is unavailable');
  });

  it('lists campaigns and separates pause, terminal end, and unused-code revocation', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 6, 1, 9, 30).getTime());
    installAdminDom();
    const proView = document.querySelector<HTMLElement>('[data-admin-view="pro-rooms"]')!;
    const form = document.querySelector<HTMLFormElement>('[data-pro-room-form]')!;
    const registerPanel = document.createElement('section');
    registerPanel.className = 'panel pro-room-register-panel';
    proView.insertBefore(registerPanel, form);
    registerPanel.appendChild(form);

    let campaignStatus = 'active';
    let recoveryStatus = 'draft';
    let available = 8;
    let recoveryStartsAt = Date.now() - 1_000;
    const statusMutations: string[] = [];
    let revokeMutations = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      const method = String(init?.method || 'GET').toUpperCase();
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-rooms' && method === 'GET') {
        return Response.json({ rooms: [] });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns' && method === 'GET') {
        return Response.json({
          campaigns: [
            {
              campaign: {
                slug: 'asamo-0',
                title: 'MUSIXQUARE 아사모 이벤트',
                status: campaignStatus,
                startsAt: Date.now() - 1_000,
                endsAt: null,
                perAccountLimit: 1,
              },
              counts: { total: 10, available, redeemed: 2, revoked: 0 },
              pool: {
                roomCount: 10,
                firstRoomCode: '000100',
                lastRoomCode: '000109',
              },
            },
            {
              campaign: {
                slug: 'broken-pool',
                title: '잘못된 범위',
                status: 'draft',
                startsAt: Date.now(),
                endsAt: null,
                perAccountLimit: 1,
              },
              counts: { total: 3, available: 3, redeemed: 0, revoked: 0 },
              pool: {
                roomCount: 3,
                firstRoomCode: '000200',
                lastRoomCode: '000205',
              },
            },
            {
              campaign: {
                slug: 'recover-draft',
                title: '시작 복구 이벤트',
                status: recoveryStatus,
                startsAt: recoveryStartsAt,
                endsAt: null,
                perAccountLimit: 1,
              },
              counts: { total: 3, available: 3, redeemed: 0, revoked: 0 },
              pool: {
                roomCount: 3,
                firstRoomCode: '000300',
                lastRoomCode: '000302',
              },
            },
            {
              campaign: {
                slug: 'ended-empty',
                title: '빈 종료 이벤트',
                status: 'ended',
                startsAt: Date.now() - 1_000,
                endsAt: null,
                perAccountLimit: 1,
              },
              counts: { total: 0, available: 0, redeemed: 0, revoked: 0 },
              pool: { roomCount: 0, firstRoomCode: null, lastRoomCode: null },
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns/asamo-0/status' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}'));
        statusMutations.push(body.status);
        campaignStatus = body.status;
        return Response.json({ ok: true });
      }
      if (
        url.pathname === '/api/admin/pro-grants/campaigns/recover-draft/status' &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body || '{}'));
        statusMutations.push(body.status);
        recoveryStatus = body.status;
        return Response.json({ ok: true });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns/asamo-0/revoke' && method === 'POST') {
        revokeMutations += 1;
        available = 0;
        return Response.json({ ok: true });
      }
      if (
        url.pathname === '/api/admin/pro-grants/campaigns/recover-draft/revoke' &&
        method === 'POST'
      ) {
        recoveryStatus = 'ended';
        return Response.json({ ok: true });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    const panel = document.querySelector<HTMLElement>('[data-pro-grant-campaign]')!;
    await vi.waitFor(() => {
      expect(panel.textContent).toContain('10 issued · 8 available · 2 redeemed · 0 revoked');
    });
    expect(panel.textContent).toContain('MUSIXQUARE ASAMO Event');
    expect(panel.textContent).not.toContain('MUSIXQUARE 아사모 이벤트');
    expect(panel.querySelector<HTMLAnchorElement>('[data-pro-grant-event-link] a')?.pathname).toBe(
      '/events/asamo/0/',
    );

    panel.querySelector<HTMLButtonElement>('[data-pro-grant-pause]')?.click();
    await vi.waitFor(() => expect(statusMutations).toEqual(['paused']));
    await vi.waitFor(() => {
      expect(panel.querySelector('[data-pro-grant-state]')?.textContent).toBe('Paused');
    });

    panel.querySelector<HTMLButtonElement>('[data-pro-grant-pause]')?.click();
    await vi.waitFor(() => expect(statusMutations).toEqual(['paused', 'active']));
    await vi.waitFor(() => {
      expect(panel.querySelector('[data-pro-grant-state]')?.textContent).toBe('Active');
    });
    expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toBe(
      'The event has resumed.',
    );

    confirmSpy.mockReturnValueOnce(false);
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-end]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(statusMutations).toEqual(['paused', 'active']);

    panel.querySelector<HTMLButtonElement>('[data-pro-grant-end]')?.click();
    await vi.waitFor(() => expect(statusMutations).toEqual(['paused', 'active', 'ended']));
    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining('Unused codes will be preserved'),
    );

    const revokeButton = panel.querySelector<HTMLButtonElement>('[data-pro-grant-revoke]')!;
    await vi.waitFor(() => expect(revokeButton.disabled).toBe(false));
    revokeButton.click();
    await vi.waitFor(() => expect(revokeMutations).toBe(1));
    expect(window.confirm).toHaveBeenLastCalledWith(expect.stringContaining('Permanently revoke'));
    const newEventButton = panel.querySelector<HTMLButtonElement>('[data-pro-grant-new]')!;
    await vi.waitFor(() => expect(newEventButton.disabled).toBe(false));
    // The event had ended before, so only the codes are named.
    expect(confirmSpy.mock.lastCall?.[0]).not.toContain('event also ends');
    expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toBe(
      'Unused codes were revoked. Already granted PRO rooms are unchanged.',
    );

    panel
      .querySelector<HTMLButtonElement>('[data-pro-grant-campaign-select="broken-pool"]')
      ?.click();
    expect(panel.textContent).toContain('Room range unavailable');
    expect(panel.querySelector<HTMLButtonElement>('[data-pro-grant-verify]')?.disabled).toBe(true);

    const recoveryButton = panel.querySelector<HTMLButtonElement>(
      '[data-pro-grant-campaign-select="recover-draft"]',
    )!;
    recoveryButton.focus();
    recoveryButton.click();
    expect(panel.querySelector<HTMLButtonElement>('[data-pro-grant-pause]')?.textContent).toBe(
      'Start event',
    );
    expect((document.activeElement as HTMLElement)?.dataset.proGrantCampaignSelect).toBe(
      'recover-draft',
    );
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-pause]')?.click();
    await vi.waitFor(() =>
      expect(statusMutations).toEqual(['paused', 'active', 'ended', 'active']),
    );
    await vi.waitFor(() => expect(newEventButton.disabled).toBe(false));
    expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toBe(
      'The event has started.',
    );

    // An event with a later start is only scheduled by the same button.
    recoveryStatus = 'draft';
    recoveryStartsAt = Date.now() + 86_400_000;
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-state]')?.textContent).toBe('Draft'),
    );
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-pause]')?.click();
    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toBe(
        'The event is scheduled.',
      ),
    );
    await vi.waitFor(() => expect(newEventButton.disabled).toBe(false));

    revokeButton.click();
    expect(confirmSpy.mock.lastCall?.[0]).toContain(
      'The event also ends, and an ended event cannot be restarted.',
    );
    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toBe(
        'Unused codes were revoked and the event has ended. Already granted PRO rooms are unchanged.',
      ),
    );
    expect(panel.querySelector('[data-pro-grant-state]')?.textContent).toBe('Ended');

    panel
      .querySelector<HTMLButtonElement>('[data-pro-grant-campaign-select="ended-empty"]')
      ?.click();
    expect(panel.querySelector<HTMLButtonElement>('[data-pro-grant-verify]')?.disabled).toBe(true);
    expect(panel.querySelector<HTMLButtonElement>('[data-pro-grant-create]')?.disabled).toBe(true);

    newEventButton.click();
    const createForm = panel.querySelector<HTMLFormElement>('[data-pro-grant-create-form]')!;
    expect((createForm.elements.namedItem('startsAt') as HTMLInputElement).value).toBe(
      '2026-07-01T09:30',
    );
    const fill = (name: string, value: string) => {
      const input = createForm.elements.namedItem(name) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    fill('title', '겹치는 이벤트');
    fill('slug', 'overlap-1');
    fill('roomStartCode', '000105');
    fill('roomCount', '2');
    fill('startsAt', '2026-08-10T10:00');
    createForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const formStatus = createForm.querySelector<HTMLElement>('[data-pro-grant-form-status]')!;
    expect(formStatus.textContent).toBe('Room 000105 overlaps with “MUSIXQUARE ASAMO Event”.');
    expect(formStatus.classList.contains('is-error')).toBe(true);
    expect(formStatus.nextElementSibling?.textContent).toBe('Review event');
    expect(panel.querySelector('[data-pro-grant-status]')?.textContent).not.toContain('overlaps');
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-form-cancel]')?.click();
    newEventButton.click();
    expect(formStatus.textContent).toBe('');
    expect((createForm.elements.namedItem('title') as HTMLInputElement).value).toBe(
      '겹치는 이벤트',
    );
    expect((createForm.elements.namedItem('roomCount') as HTMLInputElement).value).toBe('2');
    expect((createForm.elements.namedItem('startsAt') as HTMLInputElement).value).toBe(
      '2026-08-10T10:00',
    );
    expect(adminStyles).toContain('.pro-grant-campaign-layout');
    expect(adminStyles).toMatch(
      /@media \(max-width: 560px\)[\s\S]*\.pro-grant-form-grid,[\s\S]*grid-template-columns: 1fr;/,
    );
    expect(adminStyles).toMatch(
      /\.pro-grant-campaign-actions,[\s\S]*display: flex;[\s\S]*flex-wrap: wrap;/,
    );
    expect(adminStyles).not.toMatch(
      /@media \(max-width: 560px\)[\s\S]*\.pro-grant-campaign-actions button,[\s\S]*width: 100%;/,
    );
    expect(adminStyles).toMatch(
      /\.pro-grant-campaign-item\[aria-pressed='true'\][\s\S]*?background: rgba\(var\(--primary-rgb\), 0\.08\);/,
    );
    expect(adminStyles).not.toMatch(
      /\.pro-grant-campaign-item\[aria-pressed='true'\][^{]*\{[^}]*box-shadow: inset/,
    );
    expect(adminStyles).toMatch(/\.article-item\s*\{[^}]*background: var\(--surface-1\);/);
    expect(adminScript).not.toMatch(/[가-힣]/u);
  });

  it('creates a generic campaign through verify, local export, and exact apply', async () => {
    installAdminDom();
    const proView = document.querySelector<HTMLElement>('[data-admin-view="pro-rooms"]')!;
    const roomForm = document.querySelector<HTMLFormElement>('[data-pro-room-form]')!;
    const registerPanel = document.createElement('section');
    registerPanel.className = 'panel pro-room-register-panel';
    proView.insertBefore(registerPanel, roomForm);
    registerPanel.appendChild(roomForm);

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:generic-event-vouchers'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    // Registered earlier by hand. Registering it again keeps its label.
    const registeredRooms = new Map<string, any>([
      [
        '000200',
        {
          roomCode: '000200',
          roomGeneration: 0,
          label: 'PRO Room 000200',
          status: 'registered',
          activationState: 'unactivated',
        },
      ],
    ]);
    const campaignMutations: Array<any> = [];
    const voucherMutations: Array<any> = [];
    let applied = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      const method = String(init?.method || 'GET').toUpperCase();
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns' && method === 'GET') {
        return Response.json({
          campaigns: applied
            ? [
                {
                  campaign: {
                    slug: 'launch-2',
                    title: '출시 기념 이벤트',
                    status: 'active',
                    startsAt: new Date('2026-08-10T10:00').getTime(),
                    endsAt: null,
                    perAccountLimit: 1,
                  },
                  counts: { total: 3, available: 3, redeemed: 0, revoked: 0 },
                  pool: {
                    roomCount: 3,
                    firstRoomCode: '000200',
                    lastRoomCode: '000202',
                  },
                },
              ]
            : [],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms' && method === 'GET') {
        return Response.json({ rooms: [...registeredRooms.values()] });
      }
      if (url.pathname === '/api/admin/pro-rooms' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}'));
        const existing = registeredRooms.get(body.roomCode);
        if (existing) return Response.json({ room: existing });
        const room = {
          roomCode: body.roomCode,
          roomGeneration: 0,
          label: body.label,
          status: 'registered',
          activationState: 'unactivated',
        };
        registeredRooms.set(room.roomCode, room);
        return Response.json({ room }, { status: 201 });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}'));
        campaignMutations.push(body);
        return Response.json({ campaign: { slug: body.slug }, dryRun: body.dryRun });
      }
      if (
        url.pathname === '/api/admin/pro-grants/campaigns/launch-2/vouchers' &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body || '{}'));
        voucherMutations.push(body);
        return Response.json({
          requestId: body.requestId,
          campaign: { slug: 'launch-2' },
          count: body.vouchers.length,
          mappings: body.vouchers.map((voucher: any, index: number) => ({
            voucherId: `voucher_${String(index).padStart(22, 'A')}`,
            roomCode: voucher.roomCode,
            roomGeneration: 0,
            status: 'available',
          })),
        });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns/launch-2/status' && method === 'POST') {
        applied = true;
        return Response.json({ ok: true });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    const panel = document.querySelector<HTMLElement>('[data-pro-grant-campaign]')!;
    await vi.waitFor(() => expect(panel.textContent).toContain('No events yet'));
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-new]')?.click();
    const createForm = panel.querySelector<HTMLFormElement>('[data-pro-grant-create-form]')!;
    const setValue = (name: string, value: string) => {
      const input = createForm.elements.namedItem(name) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const slugPreview = createForm.querySelector('[data-pro-grant-slug-preview]')!;
    expect(slugPreview.parentElement?.textContent).toBe('musixquare.com/events/event/');
    setValue('title', '출시 기념 이벤트');
    setValue('slug', 'launch-1');
    const slugText = slugPreview.firstChild;
    setValue('slug', 'launch-2');
    expect(slugPreview.parentElement?.textContent).toBe('musixquare.com/events/launch/2/');
    // Ctrl+Z takes back single letters when typing removes a node.
    expect(slugPreview.firstChild).toBe(slugText);
    setValue('roomStartCode', '000200');
    setValue('roomCount', '3');
    setValue('startsAt', '2026-08-10T10:00');
    createForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(panel.querySelector<HTMLAnchorElement>('[data-pro-grant-event-link] a')?.pathname).toBe(
      '/events/launch/2/',
    );

    const verify = panel.querySelector<HTMLButtonElement>('[data-pro-grant-verify]')!;
    expect(verify.disabled).toBe(false);
    verify.click();
    await vi.waitFor(() => expect(campaignMutations).toHaveLength(1));
    expect(Object.keys(campaignMutations[0]).sort()).toEqual(
      ['dryRun', 'endsAt', 'perAccountLimit', 'slug', 'startsAt', 'title'].sort(),
    );
    expect(campaignMutations[0]).toMatchObject({
      slug: 'launch-2',
      perAccountLimit: 1,
      dryRun: true,
    });

    const prepare = panel.querySelector<HTMLButtonElement>('[data-pro-grant-create]')!;
    await vi.waitFor(() => expect(prepare.disabled).toBe(false));
    prepare.click();
    await vi.waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    const newEventButton = panel.querySelector<HTMLButtonElement>('[data-pro-grant-new]')!;
    expect(newEventButton.disabled).toBe(false);
    newEventButton.click();
    expect(createForm.hidden).toBe(true);
    expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toContain(
      'A code file for “출시 기념 이벤트” is waiting to be applied',
    );
    createForm.hidden = false;
    setValue('title', '덮어쓰기 시도');
    setValue('slug', 'blocked-3');
    setValue('roomStartCode', '000400');
    setValue('roomCount', '2');
    createForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(panel.querySelector<HTMLAnchorElement>('[data-pro-grant-event-link] a')?.pathname).toBe(
      '/events/launch/2/',
    );
    createForm.hidden = true;

    panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.click();
    await vi.waitFor(() => expect(voucherMutations).toHaveLength(1));
    expect([...registeredRooms.values()].map((room) => room.label)).toEqual([
      'PRO Room 000200',
      '출시 기념 이벤트 · 000201',
      '출시 기념 이벤트 · 000202',
    ]);
    expect(voucherMutations[0].vouchers.map((voucher: any) => voucher.roomCode)).toEqual([
      '000200',
      '000201',
      '000202',
    ]);
    expect(campaignMutations).toHaveLength(2);
    expect(Object.keys(campaignMutations[1]).sort()).toEqual(
      ['dryRun', 'endsAt', 'perAccountLimit', 'slug', 'startsAt', 'title'].sort(),
    );
    expect(campaignMutations[1].dryRun).toBe(false);
    expect(panel.textContent).not.toContain(voucherMutations[0].vouchers[0].code);
    expect(panel.textContent).toContain('3 codes were applied');
    const nextEventButton = panel.querySelector<HTMLButtonElement>('[data-pro-grant-new]')!;
    expect(nextEventButton.disabled).toBe(false);
    nextEventButton.click();
    expect(createForm.hidden).toBe(false);
    expect(panel.querySelector<HTMLElement>('[data-pro-grant-export]')?.hidden).toBe(true);
  });

  it.each(['logout', 'pagehide'] as const)(
    'discards a voucher file read that completes after %s',
    async (action) => {
      installAdminDom();
      const proView = document.querySelector<HTMLElement>('[data-admin-view="pro-rooms"]')!;
      const roomForm = document.querySelector<HTMLFormElement>('[data-pro-room-form]')!;
      const registerPanel = document.createElement('section');
      registerPanel.className = 'panel pro-room-register-panel';
      proView.insertBefore(registerPanel, roomForm);
      registerPanel.appendChild(roomForm);
      const fetchMock = vi.fn(async (input: string) => {
        if (input === '/api/admin/session') return Response.json({ authenticated: true });
        if (input === '/api/admin/metrics') return Response.json({ cards: [], summary: {} });
        if (input === '/api/admin/pro-grants/campaigns') return Response.json({ campaigns: [] });
        if (input === '/api/admin/pro-rooms') return Response.json({ rooms: [] });
        return Response.json({ ok: true });
      });
      stubFetchWithServiceUp(fetchMock);
      window.eval(adminScript);
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
      );
      document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLButtonElement>('[data-pro-grant-import]')?.disabled).toBe(
          false,
        ),
      );
      const json = JSON.stringify({
        format: 'mxqr-pro-grant-vouchers-v1',
        warning: 'PLAINTEXT VOUCHER CODES. Store and distribute securely.',
        exportedAt: '2026-08-09T00:00:00.000Z',
        requestId: `batch_${'Z'.repeat(22)}`,
        campaign: {
          slug: 'recovery-4',
          title: 'Recovery',
          startsAt: 1,
          endsAt: null,
          perAccountLimit: 1,
        },
        pool: { firstRoomCode: '000400', lastRoomCode: '000400', roomCount: 1 },
        roomLabelPrefix: 'Recovery',
        vouchers: [{ roomCode: '000400', code: 'MXQ-AAAAA-BBBBB-CCCCC-DDDDD' }],
      });
      let release: ((value: string) => void) | undefined;
      const text = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      );
      const importInput = document.querySelector<HTMLInputElement>(
        '[data-pro-grant-import-input]',
      )!;
      Object.defineProperty(importInput, 'files', {
        configurable: true,
        value: [{ size: json.length, text }],
      });
      importInput.dispatchEvent(new Event('change', { bubbles: true }));
      expect(text).toHaveBeenCalledOnce();
      if (action === 'logout') document.querySelector<HTMLButtonElement>('[data-logout]')!.click();
      else window.dispatchEvent(new Event('pagehide'));
      const requestsAfterExit = fetchMock.mock.calls.length;
      release!(json);
      await vi.waitFor(() => expect(importInput.value).toBe(''));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(fetchMock.mock.calls.length).toBe(requestsAfterExit);
      expect(document.querySelector<HTMLElement>('[data-pro-grant-export]')?.hidden).toBe(true);
      expect(document.body.textContent).not.toContain('Loaded 1 codes');
    },
  );

  it('imports a strict saved voucher file and resumes a partially created campaign', async () => {
    installAdminDom();
    const proView = document.querySelector<HTMLElement>('[data-admin-view="pro-rooms"]')!;
    const roomForm = document.querySelector<HTMLFormElement>('[data-pro-room-form]')!;
    const registerPanel = document.createElement('section');
    registerPanel.className = 'panel pro-room-register-panel';
    proView.insertBefore(registerPanel, roomForm);
    registerPanel.appendChild(roomForm);

    let startsAt = 1;
    let campaignStatus = 'draft';
    let vouchersCommitted = false;
    const registeredRooms = new Map<string, any>();
    const voucherMutations: any[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), location.origin);
      const method = String(init?.method || 'GET').toUpperCase();
      if (url.pathname === '/api/admin/session') {
        return Response.json({ authenticated: true, configured: true });
      }
      if (url.pathname === '/api/admin/metrics') {
        return Response.json({
          generatedAt: new Date().toISOString(),
          cards: [],
          summary: { hourly: [], daily: [], daily30: [], last24: {} },
        });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns' && method === 'GET') {
        return Response.json({
          campaigns: [
            {
              campaign: {
                slug: 'recovery-4',
                title: '복구 이벤트',
                status: campaignStatus,
                startsAt,
                endsAt: null,
                perAccountLimit: 1,
              },
              counts: vouchersCommitted
                ? { total: 2, available: 2, redeemed: 0, revoked: 0 }
                : { total: 0, available: 0, redeemed: 0, revoked: 0 },
              pool: vouchersCommitted
                ? { roomCount: 2, firstRoomCode: '000400', lastRoomCode: '000401' }
                : { roomCount: 0, firstRoomCode: null, lastRoomCode: null },
            },
          ],
        });
      }
      if (url.pathname === '/api/admin/pro-rooms' && method === 'GET') {
        return Response.json({ rooms: [...registeredRooms.values()] });
      }
      if (url.pathname === '/api/admin/pro-rooms' && method === 'POST') {
        const requestBody = JSON.parse(String(init?.body || '{}'));
        const room = {
          roomCode: requestBody.roomCode,
          roomGeneration: 0,
          label: requestBody.label,
          status: 'registered',
          activationState: 'unactivated',
        };
        registeredRooms.set(room.roomCode, room);
        return Response.json({ room }, { status: 201 });
      }
      if (url.pathname === '/api/admin/pro-grants/campaigns' && method === 'POST') {
        return Response.json({ campaign: { slug: 'recovery-4' }, created: false });
      }
      if (
        url.pathname === '/api/admin/pro-grants/campaigns/recovery-4/vouchers' &&
        method === 'POST'
      ) {
        const requestBody = JSON.parse(String(init?.body || '{}'));
        voucherMutations.push(requestBody);
        vouchersCommitted = true;
        return Response.json({
          requestId: requestBody.requestId,
          campaign: { slug: 'recovery-4' },
          count: requestBody.vouchers.length,
          mappings: requestBody.vouchers.map((voucher: any, index: number) => ({
            voucherId: `voucher_${String(index).padStart(22, 'A')}`,
            roomCode: voucher.roomCode,
            roomGeneration: 0,
            status: 'available',
          })),
        });
      }
      if (
        url.pathname === '/api/admin/pro-grants/campaigns/recovery-4/status' &&
        method === 'POST'
      ) {
        campaignStatus = 'active';
        return Response.json({ ok: true });
      }
      return Response.json({ ok: true });
    });
    stubFetchWithServiceUp(fetchMock);

    window.eval(adminScript);
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false);
    });
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')?.click();
    const panel = document.querySelector<HTMLElement>('[data-pro-grant-campaign]')!;
    const importInput = panel.querySelector<HTMLInputElement>('[data-pro-grant-import-input]')!;
    const artifact = {
      format: 'mxqr-pro-grant-vouchers-v1',
      warning: 'PLAINTEXT VOUCHER CODES. Store and distribute securely.',
      exportedAt: '2026-08-09T00:00:00.000Z',
      requestId: `batch_${'Z'.repeat(22)}`,
      campaign: {
        slug: 'recovery-4',
        title: '복구 이벤트',
        startsAt,
        endsAt: null,
        perAccountLimit: 1,
      },
      pool: { firstRoomCode: '000400', lastRoomCode: '000401', roomCount: 2 },
      roomLabelPrefix: '복구 이벤트',
      vouchers: [
        { roomCode: '000400', code: 'MXQ-AAAAA-BBBBB-CCCCC-DDDDD' },
        { roomCode: '000401', code: 'MXQ-EEEEE-FFFFF-GGGGG-HHHHH' },
      ],
    };
    const setImportFile = (value: unknown) => {
      const json = JSON.stringify(value);
      Object.defineProperty(importInput, 'files', {
        configurable: true,
        value: [{ size: new TextEncoder().encode(json).byteLength, text: async () => json }],
      });
      importInput.dispatchEvent(new Event('change', { bubbles: true }));
    };

    setImportFile({ ...artifact, applied: true });
    await vi.waitFor(() => {
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toContain(
        'The code file is unsupported or corrupted',
      );
    });
    expect(panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.disabled).toBe(true);

    setImportFile({
      ...artifact,
      campaign: { ...artifact.campaign, slug: 123 },
    });
    await vi.waitFor(() => {
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toContain(
        'The event details in the code file are invalid',
      );
    });
    expect(panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.disabled).toBe(true);

    const { pool: _pool, roomLabelPrefix: _roomLabelPrefix, ...cliCompatibleArtifact } = artifact;
    setImportFile(cliCompatibleArtifact);
    await vi.waitFor(() => {
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toContain(
        'Loaded 2 codes for “복구 이벤트” into memory',
      );
    });
    expect(panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.disabled).toBe(false);
    expect(panel.textContent).not.toContain(artifact.vouchers[0].code);

    panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.click();
    await vi.waitFor(() => expect(voucherMutations).toHaveLength(1));
    await vi.waitFor(() => expect(campaignStatus).toBe('active'));
    expect(registeredRooms.size).toBe(2);
    expect(voucherMutations[0].requestId).toBe(artifact.requestId);
    expect(panel.textContent).not.toContain(artifact.vouchers[1].code);

    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-apply]')?.textContent).toBe('3. Event started'),
    );
    let downloadedBlob: Blob | undefined;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        downloadedBlob = blob;
        return 'blob:applied-voucher-export';
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-download]')?.click();
    expect(downloadedBlob).toBeDefined();
    const downloadedText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(downloadedBlob!);
    });
    const downloaded = JSON.parse(downloadedText);
    expect(downloaded).toEqual(artifact);
    expect(downloaded).not.toHaveProperty('applied');
    setImportFile(downloaded);
    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toContain(
        'Loaded 2 codes for “복구 이벤트” into memory',
      ),
    );
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.click();
    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-apply]')?.textContent).toBe('3. Event started'),
    );

    startsAt = Date.now() + 86_400_000;
    setImportFile({ ...artifact, campaign: { ...artifact.campaign, startsAt } });
    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toContain(
        'Loaded 2 codes for “복구 이벤트” into memory',
      ),
    );
    panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')?.click();
    await vi.waitFor(() =>
      expect(panel.querySelector('[data-pro-grant-apply]')?.textContent).toBe('3. Event scheduled'),
    );

    setImportFile({
      ...artifact,
      requestId: `batch_${'Y'.repeat(22)}`,
      campaign: { ...artifact.campaign, slug: 'constructor', title: '예약어 이벤트' },
    });
    await vi.waitFor(() => {
      expect(panel.querySelector('[data-pro-grant-status]')?.textContent).toContain(
        'Loaded 2 codes for “예약어 이벤트” into memory',
      );
    });
    expect(panel.querySelector<HTMLAnchorElement>('[data-pro-grant-event-link] a')?.pathname).toBe(
      '/events/constructor/',
    );
  });
});

describe('PRO event list that is not known yet', () => {
  /** Opens PRO Rooms. Each load of the event list waits for its answer. */
  async function openEvents() {
    installAdminDom();
    document
      .querySelector('[data-pro-room-form]')!
      .insertAdjacentHTML('beforebegin', '<section class="pro-room-register-panel"></section>');
    const answers: Array<(response: Response) => void> = [];
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const { pathname } = new URL(String(input), location.origin);
        if (pathname === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (pathname === '/api/admin/pro-grants/campaigns') {
          return new Promise<Response>((resolve, reject) => {
            answers.push(resolve);
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          });
        }
        return Response.json({ cards: [], summary: {}, rooms: [], articles: [] });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    const find = <T extends HTMLElement = HTMLElement>(name: string) =>
      document.querySelector<T>(`[data-pro-grant-${name}]`)!;
    return { answers, find, newEvent: find<HTMLButtonElement>('new') };
  }

  const failure = () => Response.json({ error: 'PRO_GRANT_UNAVAILABLE' }, { status: 503 });
  const refresh = () => document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();

  it('tells loading, a failed load, and an empty list apart', async () => {
    const { answers, find, newEvent } = await openEvents();
    expect(find('list').textContent).toBe('Loading events...');
    expect(find('state').textContent).toBe('Loading');
    expect(find('counts').textContent).toBe('Loading event status.');
    expect(newEvent.disabled).toBe(true);

    answers[0]!(failure());
    await vi.waitFor(() =>
      expect(find('list').textContent).toBe(
        'Events could not be loaded.Press Refresh to try again.',
      ),
    );
    expect(find('state').textContent).toBe('Unavailable');
    expect(find('counts').textContent).toBe('Event status could not be loaded.');
    expect(find('status').textContent).toBe('PRO events are temporarily unavailable.');
    expect(newEvent.disabled).toBe(true);

    refresh();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(find('list').textContent).toBe('Loading events...');
    answers[1]!(Response.json({ campaigns: [] }));
    await vi.waitFor(() => expect(find('list').textContent).toContain('No events yet.'));
    expect(find('state').textContent).toBe('Not created');
    // The error of the load before is gone.
    expect(find('status').textContent).toBe('');
    expect(find('status').classList.contains('is-error')).toBe(false);
    expect(newEvent.disabled).toBe(false);
  });

  it('keeps the events of an earlier answer and the result of an action', async () => {
    const { answers, find, newEvent } = await openEvents();
    const campaign = { slug: 'event-6', title: 'Event 6', status: 'ended' };
    answers[0]!(Response.json({ campaigns: [{ campaign, counts: {} }] }));
    await vi.waitFor(() => expect(find('list').textContent).toContain('Event 6'));

    refresh();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(failure());
    await vi.waitFor(() =>
      expect(find('status').textContent).toBe('PRO events are temporarily unavailable.'),
    );
    expect(find('list').textContent).toContain('Event 6');
    expect(find('state').textContent).toBe('Ended');
    expect(newEvent.disabled).toBe(false);

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
    find<HTMLButtonElement>('link-copy').click();
    await vi.waitFor(() =>
      expect(find('status').textContent).toBe('Copied the event page address.'),
    );
    refresh();
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2]!(Response.json({ campaigns: [] }));
    await vi.waitFor(() => expect(find('list').textContent).toContain('No events yet.'));
    expect(find('status').textContent).toBe('Copied the event page address.');
  });

  it('tells a paused event apart from the list that failed or was replaced after it', async () => {
    const { answers, find } = await openEvents();
    const list = (status: string) =>
      Response.json({
        campaigns: [
          { campaign: { slug: 'event-6', title: 'Event 6', status }, counts: { available: 1 } },
        ],
      });
    answers[0]!(list('active'));
    await vi.waitFor(() => expect(find('list').textContent).toContain('Event 6'));
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    find<HTMLButtonElement>('pause').click();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(failure());
    await vi.waitFor(() =>
      expect(find('status').textContent).toBe(
        'The event is paused. The event list could not be refreshed; press Refresh to check it.',
      ),
    );
    expect(find('status').classList.contains('is-error')).toBe(false);
    refresh();
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2]!(list('paused'));
    await vi.waitFor(() => expect(find('state').textContent).toBe('Paused'));
    expect(find('status').textContent).toBe('');

    find<HTMLButtonElement>('revoke').click();
    await vi.waitFor(() => expect(answers).toHaveLength(4));
    refresh();
    await vi.waitFor(() => expect(answers).toHaveLength(5));
    answers[4]!(list('ended'));
    await vi.waitFor(() => expect(find('state').textContent).toBe('Ended'));
    expect(find('status').textContent).toContain('Unused codes were revoked and the event has');
    expect(find('status').classList.contains('is-error')).toBe(false);
  });

  it('does not stay on loading when a refused code file cancels the first load', async () => {
    const { answers, find } = await openEvents();
    const input = find<HTMLInputElement>('import-input');
    Object.defineProperty(input, 'files', { configurable: true, value: [{ size: 0 }] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(find('status').textContent).toContain('The code file must be'));
    expect(find('list').textContent).toContain('Events could not be loaded.');
    expect(find('status').textContent).toContain('The code file must be');

    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(find('list').textContent).toBe('Loading events...');
  });
});

describe('PRO event form and code file', () => {
  /** Opens PRO Rooms with an in-memory event service. */
  async function openEvents() {
    installAdminDom();
    document
      .querySelector('[data-pro-room-form]')!
      .insertAdjacentHTML('beforebegin', '<section class="pro-room-register-panel"></section>');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:code' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const rooms = new Map<string, Record<string, unknown>>();
    const campaigns = new Map<string, any>();
    const vouchers: any[] = [];
    const addRoom = (roomCode: string, activationState = 'unactivated', label = 'PRO Room') => {
      const room = { roomCode, roomGeneration: 0, label, status: 'registered', activationState };
      rooms.set(roomCode, room);
      return room;
    };
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const { pathname } = new URL(String(input), location.origin);
        const isPost = init?.method === 'POST';
        const body = JSON.parse(String(init?.body || '{}'));
        if (pathname === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (pathname === '/api/admin/pro-rooms') {
          if (!isPost) return Response.json({ rooms: [...rooms.values()] });
          return Response.json({
            room: rooms.get(body.roomCode) ?? addRoom(body.roomCode, 'unactivated', body.label),
          });
        }
        if (pathname === '/api/admin/pro-grants/campaigns') {
          if (!isPost) {
            return Response.json({
              campaigns: [...campaigns.values()].map((campaign) => ({ campaign, counts: {} })),
            });
          }
          const { dryRun, ...campaign } = body;
          if (campaigns.has(body.slug)) {
            return Response.json({ campaign: campaigns.get(body.slug) });
          }
          if (body.perAccountLimit !== 1) {
            return Response.json({ error: 'INVALID_REQUEST' }, { status: 400 });
          }
          if (!dryRun) campaigns.set(body.slug, { ...campaign, status: 'draft' });
          return Response.json({ campaign });
        }
        const slug = pathname.split('/')[5] ?? '';
        if (pathname.endsWith('/vouchers')) {
          if (!campaigns.has(slug)) {
            return Response.json({ error: 'CAMPAIGN_NOT_FOUND' }, { status: 404 });
          }
          vouchers.push(body);
          return Response.json({
            requestId: body.requestId,
            campaign: { slug },
            count: body.vouchers.length,
            mappings: body.vouchers.map((voucher: any, index: number) => ({
              voucherId: `voucher_${String(index).padStart(22, 'A')}`,
              roomCode: voucher.roomCode,
              roomGeneration: 0,
              status: 'available',
            })),
          });
        }
        if (pathname.endsWith('/status')) campaigns.get(slug).status = body.status;
        return Response.json({ cards: [], summary: {}, articles: [] });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
    const find = <T extends HTMLElement = HTMLButtonElement>(name: string) =>
      document.querySelector<T>(`[data-pro-grant-${name}]`)!;
    await vi.waitFor(() => expect(find('new').disabled).toBe(false));
    const form = find<HTMLFormElement>('create-form');
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const fill = (values: Record<string, string>) => {
      for (const [name, value] of Object.entries(values)) {
        field(name).value = value;
        field(name).dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
    const review = () =>
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const status = () => find('status').textContent;
    const importFile = (file: unknown) => {
      const json = JSON.stringify(file);
      Object.defineProperty(find('import-input'), 'files', {
        configurable: true,
        value: [{ size: json.length, text: async () => json }],
      });
      find('import-input').dispatchEvent(new Event('change', { bubbles: true }));
    };
    return {
      ...{ addRoom, campaigns, field, fill, find, form, importFile, review, rooms, status },
      vouchers,
    };
  }

  const event = {
    title: 'Summer event',
    slug: 'summer-1',
    roomStartCode: '000200',
    roomCount: '2',
    startsAt: '2026-08-10T10:00',
    endsAt: '2026-08-11T10:00',
  };

  it('locks step 2 again when a second check finds a room in use', async () => {
    const { addRoom, fill, find, review, status } = await openEvents();
    find('new').click();
    fill(event);
    review();
    find('verify').click();
    await vi.waitFor(() => expect(find('create').disabled).toBe(false));

    addRoom('000201', 'active');
    find('verify').click();
    await vi.waitFor(() => expect(status()).toContain('1 room is unavailable. 000201 state'));
    await vi.waitFor(() => expect(find('verify').disabled).toBe(false));
    expect(find('create').disabled).toBe(true);
    expect(find('apply').disabled).toBe(true);
  });

  it('creates no event without codes when a room came into use after the code file', async () => {
    const { addRoom, campaigns, fill, find, review, status, vouchers } = await openEvents();
    find('new').click();
    fill(event);
    review();
    find('verify').click();
    await vi.waitFor(() => expect(find('create').disabled).toBe(false));
    find('create').click();
    addRoom('000201', 'active');
    find('apply').click();
    await vi.waitFor(() => expect(status()).toContain('1 room is unavailable. 000201 state'));
    expect(status()).toContain('The same batch remains in memory');
    expect(campaigns.size).toBe(0);
    expect(vouchers).toHaveLength(0);
  });

  it('shows an error under the range only for a finished wrong value', async () => {
    const { fill, find } = await openEvents();
    find('new').click();
    const preview = find('range-preview');
    const expectHint = () => {
      expect(preview.textContent).toBe('Enter a first room code and room count.');
      expect(preview.classList.contains('is-error')).toBe(false);
    };
    expectHint();
    fill({ roomStartCode: '00020' });
    expectHint();
    fill({ roomStartCode: '100200' });
    expect(preview.textContent).toBe('Check the first room code and room count (max 100).');
    expect(preview.classList.contains('is-error')).toBe(true);
    fill({ roomStartCode: '000200', roomCount: '' });
    expectHint();
    fill({ roomCount: '2' });
    expect(preview.textContent).toBe('000200–000201 · 2 rooms · 1 per account');
  });

  it('keeps what was typed and reopens a reviewed event with its values', async () => {
    const { field, fill, find, form, review, status } = await openEvents();
    const values = () => Object.keys(event).map((name) => field(name).value);
    find('new').click();
    expect(find('edit').hidden).toBe(true);
    expect(find('form-title').textContent).toBe('New event');
    fill(event);
    find('new').click();
    expect(values()).toEqual(Object.values(event));
    find('form-cancel').click();
    expect(form.hidden).toBe(true);
    find('new').click();
    expect(values()).toEqual(Object.values(event));

    review();
    expect(form.hidden).toBe(true);
    find('verify').click();
    await vi.waitFor(() => expect(find('create').disabled).toBe(false));
    find('new').click();
    expect(field('title').value).toBe('');
    find('edit').click();
    expect(form.hidden).toBe(false);
    expect(values()).toEqual(Object.values(event));
    expect(find('range-preview').textContent).toContain('000200–000201');
    // The check was for the details that change now.
    expect(find('create').disabled).toBe(true);
    expect(status()).toContain('Verify the room codes in step 1 again');
    expect(find('form-title').textContent).toBe('Edit event');

    fill({ slug: 'summer-2', roomStartCode: '000300' });
    find('form-cancel').click();
    expect(document.activeElement).toBe(find('edit'));
    find('edit').click();
    expect(field('slug').value).toBe('summer-2');
    review();
    expect(find('list').querySelectorAll('button')).toHaveLength(1);
    expect(find('meta').textContent).toContain('summer-2 · 000300–000301');

    // A code file fixes the details, so it also stops a form that is open.
    find('verify').click();
    await vi.waitFor(() => expect(find('create').disabled).toBe(false));
    find('edit').click();
    find('verify').click();
    await vi.waitFor(() => expect(find('create').disabled).toBe(false));
    find('create').click();
    expect(find('edit').hidden).toBe(true);
    fill({ roomStartCode: '000400' });
    review();
    expect(find('form-status').textContent).toContain('is waiting to be applied');
    expect(find('meta').textContent).toContain('000300–000301');

    find('apply').click();
    await vi.waitFor(() => expect(status()).toContain('2 codes were applied'));
    await vi.waitFor(() => expect(find('new').disabled).toBe(false));
    expect(find('edit').hidden).toBe(true);
    find('new').click();
    expect(field('title').value).toBe('');
    expect(field('roomCount').value).toBe('50');
  });

  it('keeps what was typed for the next event while another one starts', async () => {
    const { field, fill, find, form, review, status } = await openEvents();
    const next = { ...event, title: 'Second event', slug: 'second-1', roomStartCode: '000300' };
    find('new').click();
    fill(event);
    review();
    find('verify').click();
    await vi.waitFor(() => expect(find('create').disabled).toBe(false));
    find('new').click();
    fill(next);
    find('create').click();
    find('apply').click();
    await vi.waitFor(() => expect(status()).toContain('2 codes were applied'));
    await vi.waitFor(() => expect(find('new').disabled).toBe(false));
    expect(form.hidden).toBe(false);
    find('form-cancel').click();
    find('new').click();
    expect(Object.keys(next).map((name) => field(name).value)).toEqual(Object.values(next));
  });

  it('says why no other event or file can be opened while a code file waits', async () => {
    const { fill, find, form, review, status } = await openEvents();
    find('new').click();
    fill(event);
    review();
    find('verify').click();
    await vi.waitFor(() => expect(find('create').disabled).toBe(false));
    find('create').click();
    const openPicker = vi.spyOn(find('import-input'), 'click');
    for (const name of ['new', 'import']) {
      find('download').click();
      find('status').textContent = '';
      expect(find(name).disabled).toBe(false);
      find(name).click();
      expect(status()).toBe(
        'A code file for “Summer event” is waiting to be applied. Start that event first, or leave the page to discard it.',
      );
    }
    expect(form.hidden).toBe(true);
    expect(openPicker).not.toHaveBeenCalled();
  });

  it('continues a command-line file with separate rooms and its own label', async () => {
    const { campaigns, find, importFile, rooms, status, vouchers } = await openEvents();
    const file = {
      format: 'mxqr-pro-grant-vouchers-v1',
      warning: 'PLAINTEXT VOUCHER CODES. Store and distribute securely. This file is not tracked.',
      exportedAt: '2026-08-09T00:00:00.000Z',
      requestId: `batch_${'Z'.repeat(22)}`,
      campaign: {
        slug: `summer--${'a'.repeat(56)}`,
        title: 'Summer event',
        startsAt: 1,
        endsAt: null,
        perAccountLimit: 2,
      },
      roomLabelPrefix: 'Summer rooms',
      vouchers: [
        { roomCode: '000205', code: 'MXQ-AAAAA-BBBBB-CCCCC-DDDDD' },
        { roomCode: '000200', code: 'MXQ-EEEEE-FFFFF-GGGGG-HHHHH' },
        { roomCode: '000201', code: 'MXQ-JJJJJ-KKKKK-MMMMM-NNNNN' },
      ],
    };
    importFile({ ...file, campaign: { ...file.campaign, perAccountLimit: 11 } });
    await vi.waitFor(() => expect(status()).toContain('event details in the code file'));
    // The server creates no new event with this limit; it only continues a stored one.
    importFile(file);
    await vi.waitFor(() =>
      expect(status()).toBe(
        'This event is not on the server yet, and a new event allows only 1 room per account.',
      ),
    );
    expect(find('apply').disabled).toBe(true);
    campaigns.set(file.campaign.slug, { ...file.campaign, status: 'draft' });
    importFile(file);
    await vi.waitFor(() => expect(status()).toContain('Loaded 3 codes'));
    expect(find('meta').textContent).toContain('000200–000201, 000205 · 3 rooms · 2 per account');
    await vi.waitFor(() => expect(find('apply').disabled).toBe(false));
    find('apply').click();
    await vi.waitFor(() => expect(status()).toContain('3 codes were applied'));
    expect(vouchers[0].vouchers).toEqual(file.vouchers);
    expect(campaigns.get(file.campaign.slug)).toMatchObject({
      perAccountLimit: 2,
      status: 'active',
    });
    expect([...rooms.values()].map((room) => room.label).sort()).toEqual([
      'Summer rooms · 000200',
      'Summer rooms · 000201',
      'Summer rooms · 000205',
    ]);
  });

  it('shows a state in the same words and color in the list and the detail', () => {
    const chip = /\.pro-grant-campaign-state \{[^}]*\}/u.exec(adminStyles)?.[0];
    expect(chip).toBeDefined();
    expect(chip).not.toContain('text-transform');
    expect(adminStyles).toMatch(
      /\.pro-grant-campaign-state\[data-state='scheduled'\] \{[^}]*color: var\(--warn\);/u,
    );
  });
});

describe('PRO event start that fails at a room', () => {
  const roomCodes = Array.from({ length: 12 }, (_, index) => String(500 + index).padStart(6, '0'));

  it('registers no further rooms, waits for the sent requests, and says what was added', async () => {
    installAdminDom();
    document
      .querySelector('[data-pro-room-form]')!
      .insertAdjacentHTML('beforebegin', '<section class="pro-room-register-panel"></section>');
    const rooms = new Map<string, Record<string, unknown>>();
    const sent: string[] = [];
    const held: Array<() => void> = [];
    let failing = true;
    let listFailing = false;
    let campaignStatus = 'draft';
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const { pathname } = new URL(String(input), location.origin);
        const method = String(init?.method || 'GET').toUpperCase();
        const body = JSON.parse(String(init?.body || '{}'));
        if (pathname === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (pathname === '/api/admin/pro-rooms') {
          if (method === 'GET') return Response.json({ rooms: [...rooms.values()] });
          sent.push(body.roomCode);
          if (failing) {
            if (body.roomCode === roomCodes[1]) {
              return Response.json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, { status: 503 });
            }
            await new Promise<void>((resolve) => held.push(resolve));
          }
          const room = {
            roomCode: body.roomCode,
            roomGeneration: 0,
            label: body.label,
            status: 'registered',
            activationState: 'unactivated',
          };
          rooms.set(body.roomCode, room);
          return Response.json({ room });
        }
        if (pathname === '/api/admin/pro-grants/campaigns' && method === 'GET') {
          return listFailing
            ? Response.json({ error: 'PRO_GRANT_UNAVAILABLE' }, { status: 503 })
            : Response.json({ campaigns: [] });
        }
        if (pathname.endsWith('/vouchers')) {
          return Response.json({
            requestId: body.requestId,
            campaign: { slug: 'recovery-5' },
            count: body.vouchers.length,
            mappings: body.vouchers.map((voucher: any, index: number) => ({
              voucherId: `voucher_${String(index).padStart(22, 'A')}`,
              roomCode: voucher.roomCode,
              roomGeneration: 0,
              status: 'available',
            })),
          });
        }
        if (pathname.endsWith('/status')) campaignStatus = body.status;
        return Response.json({ cards: [], summary: {} });
      }),
    );
    // Added before by hand, so it is not one of the new rooms.
    rooms.set(roomCodes[0]!, {
      roomCode: roomCodes[0],
      roomGeneration: 0,
      status: 'registered',
      activationState: 'unactivated',
    });
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
    const json = JSON.stringify({
      format: 'mxqr-pro-grant-vouchers-v1',
      warning: 'PLAINTEXT VOUCHER CODES. Store and distribute securely.',
      exportedAt: '2026-08-09T00:00:00.000Z',
      requestId: `batch_${'Z'.repeat(22)}`,
      campaign: {
        slug: 'recovery-5',
        title: 'Recovery',
        startsAt: 1,
        endsAt: null,
        perAccountLimit: 1,
      },
      vouchers: roomCodes.map((roomCode, index) => ({
        roomCode,
        code: `MXQ-AAAAA-BBBBB-CCCCC-DDD${String(index).padStart(2, '0')}`,
      })),
    });
    const importInput = document.querySelector<HTMLInputElement>('[data-pro-grant-import-input]')!;
    Object.defineProperty(importInput, 'files', {
      configurable: true,
      value: [{ size: json.length, text: async () => json }],
    });
    importInput.dispatchEvent(new Event('change', { bubbles: true }));
    const start = document.querySelector<HTMLButtonElement>('[data-pro-grant-apply]')!;
    const status = document.querySelector<HTMLElement>('[data-pro-grant-status]')!;
    await vi.waitFor(() => expect(status.textContent).toContain('Loaded 12 codes'));

    start.click();
    await vi.waitFor(() => expect(held).toHaveLength(3));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).toEqual(roomCodes.slice(0, 4));
    // The other three requests are still open.
    expect(start.disabled).toBe(true);
    expect(status.classList.contains('is-error')).toBe(false);
    for (const release of held) release();
    await vi.waitFor(() => expect(start.disabled).toBe(false));
    expect(status.textContent).toBe(
      'The PRO room service is unavailable. Registration stopped. 2 new rooms were added to PRO Rooms. The same batch remains in memory, so you can check the status and retry.',
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).toHaveLength(4);
    expect(campaignStatus).toBe('draft');

    failing = false;
    listFailing = true;
    start.click();
    await vi.waitFor(() =>
      expect(status.textContent).toBe(
        '12 codes were applied. Keep the downloaded file secure. The event list could not be refreshed; press Refresh to check it.',
      ),
    );
    expect(status.classList.contains('is-error')).toBe(false);
    expect([...rooms.keys()].sort()).toEqual(roomCodes);
    expect(campaignStatus).toBe('active');
  });
});

describe('admin status lines', () => {
  it('shows a failed load as an error until the next load starts', async () => {
    installAdminDom();
    let failing = false;
    let offline = false;
    let held: Promise<void> | null = null;
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        await held;
        if (offline) throw new TypeError('Failed to fetch');
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (failing && ['/api/admin/metrics', '/api/admin/pro-rooms'].includes(path)) {
          return Response.json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, { status: 503 });
        }
        const generatedAt = new Date().toISOString();
        return Response.json({ generatedAt, revision: 0, cards: [], summary: {}, rooms: [] });
      }),
    );
    window.eval(adminScript);
    const header = document.querySelector<HTMLElement>('[data-updated-at]')!;
    const rooms = document.querySelector<HTMLElement>('[data-pro-room-list-status]')!;
    const refresh = () => document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );

    failing = true;
    refresh();
    for (const line of [header, rooms]) {
      await vi.waitFor(() => expect(line.textContent).toBe('The PRO room service is unavailable.'));
      expect(line.classList.contains('is-error')).toBe(true);
    }

    failing = false;
    let release!: () => void;
    held = new Promise((resolve) => {
      release = resolve;
    });
    refresh();
    await vi.waitFor(() =>
      expect([header.textContent, rooms.textContent]).toEqual(['Refreshing...', 'Refreshing...']),
    );
    for (const line of [header, rooms]) expect(line.classList.contains('is-error')).toBe(false);
    release();
    await vi.waitFor(() => expect(header.textContent).toMatch(/ updated /));
    expect(rooms.textContent).toBe('0 rooms');
    for (const line of [header, rooms]) expect(line.classList.contains('is-error')).toBe(false);

    offline = true;
    refresh();
    for (const line of [header, rooms]) {
      await vi.waitFor(() =>
        expect(line.textContent).toBe(
          'The server could not be reached. Check the connection, or reload the page to sign in again.',
        ),
      );
    }
  });

  it('says in each list that its refresh failed, unless a newer one runs', async () => {
    installAdminDom();
    document.querySelector('[data-dashboard]')!.insertAdjacentHTML(
      'beforeend',
      `<p data-article-status></p><p data-announcement-status></p>
      <textarea data-announcement-message></textarea>`,
    );
    let down = false;
    let held: Promise<void> | null = null;
    const lists = ['/api/admin/articles', '/api/admin/announcement', '/api/admin/pro-rooms'];
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        if (path === '/api/admin/pro-rooms' && init?.method === 'POST') {
          return Response.json({ error: 'REGISTRATION_BROKEN' }, { status: 500 });
        }
        if (lists.includes(path)) {
          await held;
          if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
          if (down) return Response.json({ error: 'LIST_BROKEN' }, { status: 503 });
        }
        const generatedAt = new Date().toISOString();
        return Response.json({ generatedAt, revision: 0, cards: [], summary: {}, rooms: [] });
      }),
    );
    window.eval(adminScript);
    const header = document.querySelector<HTMLElement>('[data-updated-at]')!;
    const lines = ['article', 'announcement', 'pro-room-list'].map((name) =>
      document.querySelector<HTMLElement>(`[data-${name}-status]`)!,
    );
    const texts = () => lines.map((line) => line.textContent);
    const refresh = () => document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    const failures = [
      'Articles refresh failed. (LIST_BROKEN)',
      'Announcement refresh failed. (LIST_BROKEN)',
      'PRO rooms refresh failed. (LIST_BROKEN)',
    ];
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    await vi.waitFor(() => expect(header.textContent).toMatch(/ updated /));

    down = true;
    refresh();
    await vi.waitFor(() => expect(texts()).toEqual(failures));
    for (const line of lines) expect(line.classList.contains('is-error')).toBe(true);
    await vi.waitFor(() =>
      expect(header.textContent).toMatch(/ updated .+, some sections failed$/),
    );

    // The list that is read again behind another failure says so too.
    lines[2]!.textContent = '';
    document.querySelector<HTMLInputElement>('[data-pro-room-code]')!.value = '000005';
    document
      .querySelector('[data-pro-room-form]')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(lines[2]!.textContent).toBe(failures[2]));

    down = false;
    let release!: () => void;
    held = new Promise((resolve) => {
      release = resolve;
    });
    refresh();
    refresh();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(texts()).toEqual(['Refreshing...', 'Refreshing...', 'Refreshing...']);
    expect(header.textContent).toBe('Refreshing...');
    release();
    await vi.waitFor(() => expect(header.textContent).toMatch(/ updated [^,]+, \d{4}, [\d:]+$/));
    expect(texts()).not.toContain('Refreshing...');
    for (const line of lines) expect(line.classList.contains('is-error')).toBe(false);
  });
});

describe('admin tabs', () => {
  const metricsAt = '2026-12-25T00:02:00.000Z';
  const roomsAt = '2026-12-25T09:30:00.000Z';
  let failing = false;
  let roomsFailing = false;
  function open(): void {
    installAdminDom();
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') return Response.json({ authenticated: true });
        if (path === '/api/admin/metrics') {
          return failing
            ? Response.json({ error: 'ADMIN_METRICS_QUERY_FAILED' }, { status: 500 })
            : Response.json({ generatedAt: metricsAt, cards: [], summary: {} });
        }
        if (path === '/api/admin/pro-rooms' && roomsFailing) {
          return Response.json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, { status: 503 });
        }
        return Response.json({ generatedAt: roomsAt, revision: 0, rooms: [] });
      }),
    );
    window.eval(adminScript);
  }
  const header = () => document.querySelector<HTMLElement>('[data-updated-at]')!.textContent;
  const rooms = () => document.querySelector('[data-pro-room-list-status]')!.textContent;
  const press = (tab: string) =>
    document.querySelector<HTMLButtonElement>(`[data-admin-tab="${tab}"]`)!.click();
  const time = (value: string) =>
    new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(value));

  afterEach(() => {
    failing = false;
    roomsFailing = false;
  });

  it('names the open tab also after some sections failed', async () => {
    roomsFailing = true;
    open();
    const failed = ', some sections failed';
    await vi.waitFor(() => expect(header()).toBe(`Analytics updated ${time(metricsAt)}`));
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(header()).toBe(`Analytics updated ${time(metricsAt)}${failed}`));
    press('pro-rooms');
    expect(header()).toBe(`PRO Rooms not loaded yet${failed}`);
    const line = document.querySelector('[data-updated-at]')!;
    expect(line.classList.contains('is-error')).toBe(true);
    await vi.waitFor(() =>
      expect(rooms()).toBe(
        'The PRO room list is temporarily unavailable. Refresh again in a moment.',
      ),
    );

    roomsFailing = false;
    press('pro-rooms');
    await vi.waitFor(() => expect(header()).toBe(`PRO Rooms updated ${time(roomsAt)}${failed}`));
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(header()).toBe(`PRO Rooms updated ${time(roomsAt)}`));
    expect(line.classList.contains('is-error')).toBe(false);
  });

  it('shows when the data of the open tab was read', async () => {
    open();
    await vi.waitFor(() => expect(header()).toBe(`Analytics updated ${time(metricsAt)}`));
    press('pro-rooms');
    await vi.waitFor(() => expect(header()).toBe(`PRO Rooms updated ${time(roomsAt)}`));
    press('operations');
    expect(header()).toBe(`Analytics updated ${time(metricsAt)}`);
    press('pro-rooms');
    expect(header()).toBe(`PRO Rooms updated ${time(roomsAt)}`);
  });

  it('keeps a failed refresh in the header when another tab opens', async () => {
    open();
    await vi.waitFor(() => expect(header()).toContain('Analytics updated'));
    failing = true;
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    const failure = 'Analytics refresh failed. (ADMIN_METRICS_QUERY_FAILED)';
    await vi.waitFor(() => expect(header()).toBe(failure));
    press('pro-rooms');
    expect(header()).toBe(failure);
    press('operations');
    expect(header()).toBe(failure);
  });

  it('opens the tab that was open before a reload, with its data', async () => {
    open();
    await vi.waitFor(() => expect(header()).toContain('Analytics updated'));
    press('pro-rooms');
    await vi.waitFor(() => expect(rooms()).toBe('0 rooms'));

    window.dispatchEvent(new Event('pagehide'));
    open();
    await vi.waitFor(() => expect(rooms()).toBe('0 rooms'));
    expect(document.querySelector('[data-dashboard-title]')!.textContent).toBe('PRO Rooms');
    expect(document.querySelector<HTMLElement>('[data-admin-view="operations"]')!.hidden).toBe(
      true,
    );
    await vi.waitFor(() => expect(header()).toBe(`PRO Rooms updated ${time(roomsAt)}`));
    press('operations');
    expect(header()).toBe(`Analytics updated ${time(metricsAt)}`);
  });

  it.each(['logout', 'an expired session'])(
    'loads no stored tab when %s ends the first service status check',
    async (end) => {
      sessionStorage.setItem('mxqr-admin-tab', 'pro-rooms');
      installAdminDom();
      document
        .querySelector('[data-dashboard]')!
        .insertAdjacentHTML(
          'beforeend',
          '<button data-service-status-trigger type="button">Service</button>',
        );
      const paths: string[] = [];
      let answerStatus!: (response: Response) => void;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = new URL(String(input), location.origin).pathname;
          paths.push(path);
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          if (path === '/api/admin/service-status') {
            return new Promise<Response>((resolve, reject) => {
              answerStatus = resolve;
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('aborted', 'AbortError')),
              );
            });
          }
          return Response.json({ generatedAt: roomsAt, revision: 0, rooms: [] });
        }),
      );
      window.eval(adminScript);
      await vi.waitFor(() => expect(paths).toContain('/api/admin/service-status'));

      if (end === 'logout') document.querySelector<HTMLButtonElement>('[data-logout]')!.click();
      else answerStatus(Response.json({ error: 'ADMIN_AUTH_REQUIRED' }, { status: 401 }));
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLElement>('[data-login-panel]')!.hidden).toBe(false),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(paths).toEqual([
        '/api/admin/session',
        '/api/admin/service-status',
        ...(end === 'logout' ? ['/api/admin/logout'] : []),
      ]);
    },
  );

  it('starts with the analytics when the stored tab does not exist', async () => {
    sessionStorage.setItem('mxqr-admin-tab', 'gone');
    open();
    await vi.waitFor(() => expect(header()).toContain('Analytics updated'));
    expect(document.querySelector('[data-dashboard-title]')!.textContent).toBe('Analytics');
  });
});

describe('admin article list', () => {
  /** Opens the dashboard and waits until it shows the given articles answer. */
  async function openArticles(
    answer: Record<string, unknown>,
    unavailable: () => boolean = () => false,
  ): Promise<HTMLElement> {
    installAdminDom();
    document.querySelector('[data-dashboard]')!.insertAdjacentHTML(
      'beforeend',
      `<button data-admin-tab="articles">Articles</button>
      <section data-admin-view="articles" hidden>
        <p data-article-status></p><div data-article-list></div>
      </section>`,
    );
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') {
          return Response.json({ authenticated: true, configured: true });
        }
        const generatedAt = new Date().toISOString();
        if (path === '/api/admin/articles') {
          return unavailable()
            ? Response.json({ error: 'ARTICLES_UNAVAILABLE' }, { status: 503 })
            : Response.json({ generatedAt, ...answer });
        }
        return Response.json({ generatedAt, cards: [], summary: {}, rooms: [] });
      }),
    );
    window.eval(adminScript);
    const list = document.querySelector<HTMLElement>('[data-article-list]')!;
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    document.querySelector<HTMLButtonElement>('[data-admin-tab="articles"]')!.click();
    await vi.waitFor(() => expect(list.childElementCount).toBeGreaterThan(0));
    window.dispatchEvent(new Event('pagehide'));
    return list;
  }

  const articleStatus = () => document.querySelector('[data-article-status]')?.textContent;
  const articleStatusIsError = () =>
    document.querySelector('[data-article-status]')?.classList.contains('is-error');
  const article = (slug: string, hidden = false) => ({
    slug,
    title: `Title of ${slug}`,
    pubDate: '2026-06-18T12:00:00.000Z',
    href: `/blog/${slug}`,
    source: 'backup',
    hidden,
  });

  it('offers Open only for an article that visitors can open', async () => {
    const list = await openArticles({
      source: 'live',
      articles: [article('shown'), article('hidden', true)],
    });
    const actions = Array.from(list.querySelectorAll('.article-actions'), (row) =>
      Array.from(row.children, (action) => action.textContent),
    );
    expect(actions).toEqual([['Open', 'Hide'], ['Restore']]);
    expect(list.querySelector('a')?.getAttribute('href')).toBe('/blog/shown');
  });

  it('tells a hidden article apart from the list that failed after it', async () => {
    let down = false;
    const list = await openArticles({ source: 'live', articles: [article('first')] }, () => down);
    down = true;
    const hide = [...list.querySelectorAll('button')].find(
      (button) => button.textContent === 'Hide',
    )!;
    hide.click();
    await vi.waitFor(() =>
      expect(articleStatus()).toBe(
        'Article hidden. The article list could not be refreshed; press Refresh to check it.',
      ),
    );
    expect(articleStatusIsError()).toBe(false);
    await vi.waitFor(() => expect(hide.disabled).toBe(false));

    down = false;
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(articleStatus()).toBe('1 visible · 0 hidden'));
  });

  it('says that the feed could not be loaded and whether the backup copy is shown', async () => {
    const empty = await openArticles({ source: 'backup', articles: [] });
    expect(articleStatus()).toBe('The blog feed could not be loaded.');
    expect(empty.textContent).toBe('There is no backup copy to show.');
    expect(articleStatusIsError()).toBe(true);

    await openArticles({ source: 'backup', articles: [article('first'), article('second', true)] });
    expect(articleStatus()).toBe(
      '1 visible · 1 hidden · The blog feed could not be loaded, so this is the backup copy.',
    );
    expect(articleStatusIsError()).toBe(false);

    await openArticles({ source: 'live', articles: [article('first')] });
    expect(articleStatus()).toBe('1 visible · 0 hidden');
  });
});
