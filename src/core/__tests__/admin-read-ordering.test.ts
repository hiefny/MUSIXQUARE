// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileClassicRuntimeForBrowserTest } from './classic-runtime-test-asset.ts';
import { stubFetchWithServiceUp } from './helpers/admin-service-status.ts';

const adminScript = compileClassicRuntimeForBrowserTest('admin.js');

function installDom(): void {
  document.body.innerHTML = `
    <main class="admin-shell" data-admin-configured="true">
      <section data-login-panel><form data-login-form></form><p data-login-status></p></section>
      <section data-dashboard hidden>
        <button data-refresh>Refresh</button><p data-updated-at></p>
        <button data-admin-tab="announcements">Announcements</button>
        <button data-admin-tab="pro-rooms">PRO rooms</button>
        <section data-admin-view="announcements">
          <form data-announcement-form><input type="checkbox" data-announcement-enabled>
            <textarea data-announcement-message></textarea><input data-announcement-expires>
            <button type="submit">Save</button></form><p data-announcement-status></p>
        </section>
        <section data-admin-view="pro-rooms"><section class="pro-room-register-panel"></section>
          <div data-pro-room-list></div><p data-pro-room-list-status></p></section>
      </section>
    </main>`;
}

function heldJson(payload: unknown, signal: AbortSignal | null | undefined) {
  let finish!: () => void;
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        const abort = () => controller.error(new DOMException('Aborted', 'AbortError'));
        signal?.addEventListener('abort', abort, { once: true });
        finish = () => {
          signal?.removeEventListener('abort', abort);
          if (signal?.aborted) return;
          controller.enqueue(new TextEncoder().encode(JSON.stringify(payload)));
          controller.close();
        };
      },
    }),
  );
  return { response, finish: () => finish() };
}

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  sessionStorage.clear();
});

describe('admin reads crossing a mutation', () => {
  it.each([
    { initialRead: 'failed', discard: false },
    { initialRead: 'failed', discard: true },
    { initialRead: 'saved', discard: false },
    { initialRead: 'saved', discard: true },
  ])(
    'requires explicit draft disposal before refreshing a $initialRead initial read: $discard',
    async ({ initialRead, discard }) => {
      installDom();
      let gets = 0;
      // The dashboard reads the announcement once by itself when it starts.
      let started = initialRead === 'saved';
      const writes: Array<Record<string, unknown>> = [];
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(discard);
      stubFetchWithServiceUp(
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = String(input);
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          if (path === '/api/admin/announcement') {
            if (init?.method === 'POST') {
              writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
            } else if (!started || (++gets === 1 && initialRead === 'failed')) {
              return Response.json(
                { error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE' },
                { status: 503 },
              );
            }
            return Response.json({
              revision: gets + writes.length,
              announcement: writes.at(-1) || { message: 'Server notice', enabled: true },
              history: [],
            });
          }
          return Response.json({ cards: [], summary: {}, rooms: [], campaigns: [], articles: [] });
        }),
      );
      window.eval(adminScript);
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
      );
      const message = document.querySelector<HTMLTextAreaElement>('[data-announcement-message]')!;
      const status = document.querySelector<HTMLElement>('[data-announcement-status]')!;
      await vi.waitFor(() =>
        expect(status.textContent).toMatch(
          initialRead === 'failed' ? /temporarily unavailable/ : /^Active/,
        ),
      );
      started = true;
      document.querySelector<HTMLButtonElement>('[data-admin-tab="announcements"]')!.click();
      if (initialRead === 'failed') await vi.waitFor(() => expect(gets).toBe(1));
      if (initialRead === 'failed')
        await vi.waitFor(() => expect(status.textContent).toContain('temporarily unavailable'));
      else await vi.waitFor(() => expect(message.value).toBe('Server notice'));
      message.value = 'An unsaved draft worth keeping';
      document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
      await vi.waitFor(() =>
        expect(document.querySelector('[data-updated-at]')?.textContent).toMatch(
          !discard && initialRead === 'failed'
            ? /^Announcements not loaded yet$/
            : /^Announcements updated /,
        ),
      );
      expect(confirm).toHaveBeenCalledOnce();
      expect(confirm).toHaveBeenCalledWith(
        'Discard your unsaved announcement changes and load the current announcement?',
      );
      expect(message.value).toBe(discard ? 'Server notice' : 'An unsaved draft worth keeping');
      expect(gets).toBe(discard ? 2 : 1);
      document.querySelector<HTMLFormElement>('[data-announcement-form]')!.requestSubmit();
      if (!discard && initialRead === 'failed') {
        await vi.waitFor(() =>
          expect(status.textContent).toBe('Refresh the announcement before saving.'),
        );
        expect(writes).toHaveLength(0);
      } else {
        await vi.waitFor(() => expect(writes).toHaveLength(1));
        expect(writes[0]).toMatchObject({
          expectedRevision: discard ? 2 : 1,
          message: discard ? 'Server notice' : 'An unsaved draft worth keeping',
        });
      }
    },
  );

  it.each(['success', 'failure'] as const)(
    'preserves a maintenance %s while an older inline refresh body finishes later',
    async (outcome) => {
      installDom();
      document.querySelector('[data-dashboard]')!.insertAdjacentHTML(
        'afterbegin',
        `<button data-admin-tab="maintenance" data-service-status-trigger></button>
       <section data-admin-view="maintenance" hidden><section data-service-status-panel><h2 data-service-status-state></h2>
         <p data-service-status-description></p><p data-service-status-updated></p>
         <p data-service-status-error></p><button data-service-status-change>Change</button>
         <div data-service-status-confirmation hidden><p data-service-status-confirmation-copy></p>
           <button data-service-status-cancel>Cancel</button>
           <button data-service-status-confirm>Change</button>
         </div>
       </section></section>`,
      );
      let reads = 0;
      let held: ReturnType<typeof heldJson> | undefined;
      let releaseMutation!: () => void;
      const mutationPending = new Promise<void>((resolve) => {
        releaseMutation = resolve;
      });
      let status = {
        enabled: false,
        revision: 0,
        updatedAt: null as string | null,
        settlesAt: null as string | null,
      };
      const writes: unknown[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = String(input);
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          if (path === '/api/admin/service-status') {
            if (init?.method === 'POST') {
              const body = JSON.parse(String(init.body)) as {
                enabled: boolean;
                expectedRevision: number;
              };
              writes.push(body);
              if (writes.length === 1) await mutationPending;
              if (outcome === 'failure' && writes.length === 1) {
                return Response.json({ error: 'CONTROL_UNAVAILABLE' }, { status: 503 });
              }
              if (body.expectedRevision !== status.revision) {
                return Response.json(
                  { error: 'SERVICE_STATUS_CONFLICT', serviceStatus: status },
                  { status: 409 },
                );
              }
              status = {
                enabled: body.enabled,
                revision: status.revision + 1,
                updatedAt: new Date().toISOString(),
                settlesAt: new Date(Date.now() + 30_000).toISOString(),
              };
            } else if (++reads === 2) {
              held = heldJson({ serviceStatus: { ...status } }, init?.signal);
              return held.response;
            }
            return Response.json({ generatedAt: new Date().toISOString(), serviceStatus: status });
          }
          return Response.json({ revision: 0, announcement: {}, cards: [], summary: {} });
        }),
      );
      window.eval(adminScript);
      const trigger = document.querySelector<HTMLButtonElement>('[data-service-status-trigger]')!;
      const confirm = document.querySelector<HTMLButtonElement>('[data-service-status-confirm]')!;
      const error = document.querySelector<HTMLElement>('[data-service-status-error]')!;
      await vi.waitFor(() => expect(trigger.dataset.state).toBe('operational'));
      trigger.click();
      await vi.waitFor(() => expect(held).toBeDefined());
      document.querySelector<HTMLButtonElement>('[data-service-status-change]')!.click();
      expect(confirm.disabled).toBe(false);
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      confirm.click();
      await vi.waitFor(() => expect(writes).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect.soft(error.textContent).toBe('');
      expect.soft(error.hidden).toBe(true);
      expect.soft(focus).not.toHaveBeenCalled();
      expect(confirm.disabled).toBe(true);
      releaseMutation();
      if (outcome === 'success') {
        await vi.waitFor(() => expect(trigger.dataset.state).toBe('activating'));
        expect(status).toMatchObject({ enabled: true, revision: 1 });
      } else {
        await vi.waitFor(() =>
          expect(error.textContent).toBe(
            'The service state could not be changed. (CONTROL_UNAVAILABLE)',
          ),
        );
        expect(status).toMatchObject({ enabled: false, revision: 0 });
      }
      const acceptedError = error.textContent;
      held!.finish();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(trigger.dataset.state).toBe(outcome === 'success' ? 'activating' : 'operational');
      expect(confirm.disabled).toBe(outcome === 'success');
      expect(error.textContent).toBe(acceptedError);
      expect(writes).toHaveLength(1);

      // A later tab read still accepts the current server revision and
      // targets it in the next change, including retry after a rejected mutation.
      document.querySelector<HTMLButtonElement>('[data-service-status-cancel]')!.click();
      status = { enabled: true, revision: 2, updatedAt: new Date().toISOString(), settlesAt: null };
      trigger.click();
      await vi.waitFor(() => expect(trigger.dataset.state).toBe('maintenance'));
      document.querySelector<HTMLButtonElement>('[data-service-status-change]')!.click();
      expect(confirm.disabled).toBe(false);
      confirm.click();
      await vi.waitFor(() => expect(writes).toHaveLength(2));
      expect(writes[1]).toMatchObject({ enabled: false, expectedRevision: 2 });
      await vi.waitFor(() => expect(trigger.dataset.state).toBe('resuming'));
      expect(status).toMatchObject({ enabled: false, revision: 3 });
    },
  );

  it('says which lists were not read again because maintenance started', async () => {
    installDom();
    document.querySelector('[data-dashboard]')!.insertAdjacentHTML(
      'afterbegin',
      `<button data-service-status-trigger>Service status</button>
       <button data-service-status-change>Change</button>
       <div data-service-status-confirmation hidden>
         <button data-service-status-confirm>Change</button></div>
       <button data-admin-tab="translations">Translations</button>
       <section data-admin-view="translations" hidden>
         <p data-translation-status></p><div data-translation-list></div></section>
       <p data-article-status></p>`,
    );
    const slow = ['/api/admin/pro-rooms', '/api/admin/announcement', '/api/admin/translations'];
    const held: Array<ReturnType<typeof heldJson>> = [];
    let hold = false;
    const updatedAt = '2026-01-02T03:04:05.000Z';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/session') return Response.json({ authenticated: true });
        if (path === '/api/admin/service-status') {
          const enabled = init?.method === 'POST';
          return Response.json({
            serviceStatus: { enabled, revision: Number(enabled), updatedAt },
          });
        }
        const payload = {
          generatedAt: updatedAt,
          revision: 0,
          announcement: {},
          cards: [],
          summary: {},
          rooms: [],
          campaigns: [],
          articles: [],
          suggestions: [],
          nextCursor: null,
        };
        if (!hold || !slow.includes(path)) return Response.json(payload);
        const answer = heldJson(payload, init?.signal);
        held.push(answer);
        return answer.response;
      }),
    );
    window.eval(adminScript);
    const header = document.querySelector<HTMLElement>('[data-updated-at]')!;
    const article = document.querySelector<HTMLElement>('[data-article-status]')!;
    const lines = ['pro-room-list', 'announcement', 'translation'].map((name) =>
      document.querySelector<HTMLElement>(`[data-${name}-status]`)!,
    );
    await vi.waitFor(() => expect(header.textContent).toMatch(/ updated /));
    document.querySelector<HTMLButtonElement>('[data-admin-tab="translations"]')!.click();
    await vi.waitFor(() => expect(lines[2]!.textContent).toBe('No suggestions.'));

    hold = true;
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(held).toHaveLength(3));
    await vi.waitFor(() => expect(article.textContent).toBe('0 visible · 0 hidden'));
    document.querySelector<HTMLButtonElement>('[data-service-status-change]')!.click();
    document.querySelector<HTMLButtonElement>('[data-service-status-confirm]')!.click();
    await vi.waitFor(() => expect(header.textContent).toMatch(/^Maintenance active since /));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect.soft(header.textContent).toMatch(/^Maintenance active since /);
    expect
      .soft(lines.map((line) => line.textContent))
      .toEqual(Array(3).fill('Not refreshed: maintenance started.'));
    // A list that had already answered is up to date.
    expect(article.textContent).toBe('0 visible · 0 hidden');
  });

  it('preserves new edits made after discard consent while service status is still loading', async () => {
    installDom();
    document
      .querySelector('[data-dashboard]')!
      .insertAdjacentHTML(
        'afterbegin',
        '<button data-service-status-trigger>Service status</button>',
      );
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let statusReads = 0;
    let announcementReads = 0;
    let held: ReturnType<typeof heldJson> | undefined;
    const writes: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === '/api/admin/session') return Response.json({ authenticated: true });
        if (path === '/api/admin/service-status') {
          const payload = { serviceStatus: { enabled: false, revision: 0 } };
          if (++statusReads === 2) {
            held = heldJson(payload, init?.signal);
            return held.response;
          }
          return Response.json(payload);
        }
        if (path === '/api/admin/announcement') {
          if (init?.method === 'POST')
            writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          else announcementReads++;
          return Response.json({
            revision: 1 + writes.length,
            announcement: writes.at(-1) || { message: 'Saved notice', enabled: true },
            history: [],
          });
        }
        return Response.json({ cards: [], summary: {}, rooms: [], campaigns: [], articles: [] });
      }),
    );
    window.eval(adminScript);
    const message = document.querySelector<HTMLTextAreaElement>('[data-announcement-message]')!;
    await vi.waitFor(() => expect(message.value).toBe('Saved notice'));
    message.value = 'Draft approved for discard';
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(held).toBeDefined());
    message.value = 'New edits after that consent';
    held!.finish();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-updated-at]')?.textContent).toMatch(/ updated /),
    );
    expect(announcementReads).toBe(1);
    expect(message.value).toBe('New edits after that consent');
    document.querySelector<HTMLFormElement>('[data-announcement-form]')!.requestSubmit();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      expectedRevision: 1,
      message: 'New edits after that consent',
    });
  });

  it.each(['metrics', 'service-status', 'unchanged'] as const)(
    'preserves initial dashboard navigation while %s completes',
    async (endpoint) => {
      installDom();
      document.querySelector('[data-dashboard]')!.insertAdjacentHTML(
        'afterbegin',
        `<button data-admin-tab="operations">Operations</button>
         <section data-admin-view="operations"></section>
         <button data-service-status-trigger>Service status</button>`,
      );
      let held: ReturnType<typeof heldJson> | undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = String(input);
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          const payload =
            path === '/api/admin/service-status'
              ? { serviceStatus: { enabled: false, revision: 0 } }
              : { revision: 0, announcement: {}, cards: [], summary: {} };
          const holdPath = endpoint === 'service-status' ? endpoint : 'metrics';
          if (path === `/api/admin/${holdPath}` && !held) {
            held = heldJson(payload, init?.signal);
            return held.response;
          }
          return Response.json(payload);
        }),
      );
      window.eval(adminScript);
      await vi.waitFor(() => expect(held).toBeDefined());
      expect(document.querySelector<HTMLElement>('[data-dashboard]')!.hidden).toBe(false);
      const target = endpoint === 'unchanged' ? 'operations' : 'announcements';
      const button = document.querySelector<HTMLButtonElement>(`[data-admin-tab="${target}"]`)!;
      if (endpoint !== 'unchanged') button.click();
      expect(button.getAttribute('aria-pressed')).toBe('true');
      held!.finish();
      await vi.waitFor(() =>
        expect(document.querySelector('[data-updated-at]')!.textContent).toMatch(/ updated /),
      );
      expect(button.getAttribute('aria-pressed')).toBe('true');
      expect(document.querySelector<HTMLElement>(`[data-admin-view="${target}"]`)!.hidden).toBe(
        false,
      );
    },
  );

  it.each(['data', 'status-operational', 'status-maintenance', 'status-unavailable', 'unchanged'])(
    'preserves the selected tab through a delayed %s refresh',
    async (scenario) => {
      installDom();
      document
        .querySelector('[data-dashboard]')!
        .insertAdjacentHTML(
          'afterbegin',
          '<button data-service-status-trigger>Service status</button>',
        );
      let holdRefresh = false;
      let held: ReturnType<typeof heldJson> | undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = String(input);
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          const payload =
            path === '/api/admin/service-status'
              ? {
                  serviceStatus: {
                    enabled: holdRefresh && scenario === 'status-maintenance',
                    revision: 0,
                  },
                }
              : {
                  revision: 0,
                  announcement: {},
                  campaigns: [],
                  rooms: [],
                  articles: [],
                  cards: [],
                  summary: {},
                };
          const holdPath = scenario.startsWith('status-')
            ? '/api/admin/service-status'
            : '/api/admin/metrics';
          if (holdRefresh && !held && path === holdPath) {
            held = heldJson(payload, init?.signal);
            return scenario === 'status-unavailable'
              ? new Response(held.response.body, { status: 503 })
              : held.response;
          }
          return Response.json(payload);
        }),
      );
      window.eval(adminScript);
      await vi.waitFor(() =>
        expect(document.querySelector('[data-announcement-status]')?.textContent).toBe('Disabled'),
      );
      const rooms = document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!;
      const announcements = document.querySelector<HTMLButtonElement>(
        '[data-admin-tab="announcements"]',
      )!;
      rooms.click();
      await vi.waitFor(() =>
        expect(document.querySelector('[data-pro-room-list-status]')?.textContent).toBe('0 rooms'),
      );
      holdRefresh = true;
      document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
      await vi.waitFor(() => expect(held).toBeDefined());
      if (scenario !== 'unchanged') announcements.click();
      const selected = scenario === 'unchanged' ? rooms : announcements;
      expect(selected.getAttribute('aria-pressed')).toBe('true');
      held!.finish();
      await vi.waitFor(() =>
        expect(document.querySelector('[data-updated-at]')?.textContent).toMatch(
          /( updated |Maintenance active|Service status unavailable)/,
        ),
      );
      expect(selected.getAttribute('aria-pressed')).toBe('true');
      expect(
        document.querySelector<HTMLElement>(`[data-admin-view="${selected.dataset.adminTab}"]`)
          ?.hidden,
      ).toBe(false);
    },
  );

  it.each(['before-first-body', 'after-first-body', 'while-first-body-pending'])(
    'keeps an announcement draft typed %s while startup analytics finishes',
    async (timing) => {
      installDom();
      document
        .querySelector('[data-dashboard]')!
        .insertAdjacentHTML(
          'afterbegin',
          '<button data-service-status-trigger>Service status</button>',
        );
      let metrics: ReturnType<typeof heldJson> | undefined;
      let announcement: ReturnType<typeof heldJson> | undefined;
      let gets = 0;
      let revision = 1;
      const writes: Array<Record<string, unknown>> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = String(input);
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          if (path === '/api/admin/service-status')
            return Response.json({ serviceStatus: { enabled: false, revision: 0 } });
          if (path === '/api/admin/metrics' && !metrics) {
            metrics = heldJson(
              { cards: [], summary: {}, generatedAt: new Date().toISOString() },
              init?.signal,
            );
            return metrics.response;
          }
          if (path === '/api/admin/announcement') {
            if (init?.method === 'POST') {
              writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
              revision += 1;
            } else gets += 1;
            const payload = {
              revision,
              announcement: writes.at(-1) || {
                message: revision === 1 ? 'Saved notice' : 'Explicitly refreshed notice',
                enabled: true,
                expiresAt: null,
              },
              history: [],
            };
            if (timing !== 'after-first-body' && gets === 1 && !announcement) {
              announcement = heldJson(payload, init?.signal);
              return announcement.response;
            }
            return Response.json(payload);
          }
          return Response.json({ cards: [], summary: {}, rooms: [], campaigns: [], articles: [] });
        }),
      );
      window.eval(adminScript);
      await vi.waitFor(() => expect(metrics).toBeDefined());
      document.querySelector<HTMLButtonElement>('[data-admin-tab="announcements"]')!.click();
      const message = document.querySelector<HTMLTextAreaElement>('[data-announcement-message]')!;
      const enabled = document.querySelector<HTMLInputElement>('[data-announcement-enabled]')!;
      const expires = document.querySelector<HTMLInputElement>('[data-announcement-expires]')!;
      if (timing !== 'after-first-body') await vi.waitFor(() => expect(announcement).toBeDefined());
      else await vi.waitFor(() => expect(message.value).toBe('Saved notice'));
      message.value = 'Unsaved unique draft';
      enabled.checked = false;
      expires.value = '2032-04-05 12:34';
      if (timing === 'while-first-body-pending') {
        metrics!.finish();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(gets).toBe(1);
      }
      announcement?.finish();
      await vi.waitFor(() =>
        expect(document.querySelector('[data-announcement-status]')?.textContent).toBe('Active'),
      );
      if (timing !== 'while-first-body-pending') metrics!.finish();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(message.value).toBe('Unsaved unique draft');
      expect(enabled.checked).toBe(false);
      expect(expires.value).toBe('2032-04-05 12:34');
      expect(gets).toBe(1);
      expect(writes).toHaveLength(0);
      if (timing !== 'after-first-body') {
        // The preserved initial draft has never displayed a server revision.
        // A successful GET alone must not authorize overwriting that notice.
        document.querySelector<HTMLFormElement>('[data-announcement-form]')!.requestSubmit();
        await vi.waitFor(() =>
          expect(document.querySelector('[data-announcement-status]')?.textContent).toBe(
            'Refresh the announcement before saving.',
          ),
        );
        expect(writes).toHaveLength(0);
        expect(message.value).toBe('Unsaved unique draft');
      }
      // The explicit refresh still replaces the draft and advances the CAS revision.
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      revision = 2;
      document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
      await vi.waitFor(() => expect(message.value).toBe('Explicitly refreshed notice'));
      expect(enabled.checked).toBe(true);
      expect(expires.value).toBe('');
      document.querySelector<HTMLFormElement>('[data-announcement-form]')!.requestSubmit();
      await vi.waitFor(() => expect(writes).toHaveLength(1));
      expect(writes[0]).toMatchObject({
        expectedRevision: 2,
        message: 'Explicitly refreshed notice',
      });
    },
  );

  it('keeps a draft through an initial failed read and tab retry until explicit refresh establishes its base', async () => {
    installDom();
    let gets = 0;
    // The dashboard reads the announcement once by itself when it starts.
    let opened = false;
    let failedRead: ReturnType<typeof heldJson> | undefined;
    const writes: Array<Record<string, unknown>> = [];
    const expiresAt = '2099-01-01T00:00:59.123Z';
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === '/api/admin/session') return Response.json({ authenticated: true });
        if (path === '/api/admin/announcement') {
          if (init?.method === 'POST')
            writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          else if (!opened) {
            return Response.json(
              { error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE' },
              { status: 503 },
            );
          } else if (++gets === 1) {
            failedRead = heldJson(
              { error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE' },
              init?.signal,
            );
            return new Response(failedRead.response.body, { status: 503 });
          }
          return Response.json({
            revision: 7 + writes.length,
            announcement: writes.at(-1) || {
              message: 'Existing server notice',
              enabled: true,
              expiresAt,
            },
            history: [],
          });
        }
        return Response.json({ cards: [], summary: {}, rooms: [], campaigns: [], articles: [] });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    const tab = document.querySelector<HTMLButtonElement>('[data-admin-tab="announcements"]')!;
    const message = document.querySelector<HTMLTextAreaElement>('[data-announcement-message]')!;
    const enabled = document.querySelector<HTMLInputElement>('[data-announcement-enabled]')!;
    const expires = document.querySelector<HTMLInputElement>('[data-announcement-expires]')!;
    const status = document.querySelector<HTMLElement>('[data-announcement-status]')!;
    const form = document.querySelector<HTMLFormElement>('[data-announcement-form]')!;
    await vi.waitFor(() => expect(status.textContent).toContain('temporarily unavailable'));
    opened = true;
    tab.click();
    await vi.waitFor(() => expect(failedRead).toBeDefined());
    message.value = 'Draft entered during the failed request';
    enabled.checked = false;
    expires.value = '2032-04-05 12:34';
    failedRead!.finish();
    await vi.waitFor(() => expect(status.textContent).toContain('temporarily unavailable'));
    tab.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(gets).toBe(1);
    expect(message.value).toBe('Draft entered during the failed request');
    expect(enabled.checked).toBe(false);
    expect(expires.value).toBe('2032-04-05 12:34');
    form.requestSubmit();
    await vi.waitFor(() =>
      expect(status.textContent).toBe('Refresh the announcement before saving.'),
    );
    expect(writes).toHaveLength(0);

    // Only the explicit refresh replaces this draft with a displayed server base.
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(message.value).toBe('Existing server notice'));
    expect(gets).toBe(2);
    expect(enabled.checked).toBe(true);
    expect(expires.value).not.toBe('2032-04-05 12:34');
    message.value = 'Reviewed message edit';
    form.requestSubmit();
    await vi.waitFor(() => {
      expect(writes).toHaveLength(1);
      expect(message.disabled).toBe(false);
    });
    expect(writes[0]).toMatchObject({
      expectedRevision: 7,
      message: 'Reviewed message edit',
      enabled: true,
      expiresAt,
    });
    expect(message.value).toBe('Reviewed message edit');
    expect(status.textContent).toMatch(/^Active/);
  });

  it('keeps edits made after an explicit refresh starts and retains their original revision fence', async () => {
    installDom();
    let gets = 0;
    let held: ReturnType<typeof heldJson> | undefined;
    const writes: Array<Record<string, unknown>> = [];
    const latest = {
      revision: 2,
      announcement: { message: 'Another session changed this', enabled: true, expiresAt: null },
      history: [],
    };
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === '/api/admin/session') return Response.json({ authenticated: true });
        if (path === '/api/admin/announcement') {
          if (init?.method === 'POST') {
            writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
            return Response.json(
              { error: 'ADMIN_ANNOUNCEMENT_CONFLICT', ...latest },
              { status: 409 },
            );
          }
          if (++gets === 2) {
            held = heldJson(latest, init?.signal);
            return held.response;
          }
          return Response.json({
            revision: 1,
            announcement: { message: 'Saved notice', enabled: true, expiresAt: null },
            history: [],
          });
        }
        return Response.json({ cards: [], summary: {}, rooms: [], campaigns: [], articles: [] });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    document.querySelector<HTMLButtonElement>('[data-admin-tab="announcements"]')!.click();
    const message = document.querySelector<HTMLTextAreaElement>('[data-announcement-message]')!;
    const enabled = document.querySelector<HTMLInputElement>('[data-announcement-enabled]')!;
    const expires = document.querySelector<HTMLInputElement>('[data-announcement-expires]')!;
    await vi.waitFor(() => expect(message.value).toBe('Saved notice'));
    message.value = 'Draft being discarded by explicit refresh';
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(held).toBeDefined());
    message.value = 'New edits while refresh was pending';
    enabled.checked = false;
    expires.value = '2032-04-05 12:34';
    held!.finish();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-announcement-status]')?.textContent).toBe('Active'),
    );
    expect(message.value).toBe('New edits while refresh was pending');
    expect(enabled.checked).toBe(false);
    expect(expires.value).toBe('2032-04-05 12:34');
    document.querySelector<HTMLFormElement>('[data-announcement-form]')!.requestSubmit();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      expectedRevision: 1,
      message: 'New edits while refresh was pending',
      enabled: false,
    });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-announcement-status]')?.textContent).toContain(
        'changed in another session',
      ),
    );
    expect(message.value).toBe('Another session changed this');
  });

  it.each(['expired', 'expired-and-changed', 'logged-out'] as const)(
    'keeps an unsaved announcement and its fence only when the session ends by itself: %s',
    async (ending) => {
      installDom();
      document
        .querySelector('[data-dashboard]')!
        .insertAdjacentHTML('afterbegin', '<button data-logout>Logout</button>');
      const expiresAt = '2099-01-01T00:00:59.123Z';
      let stored = {
        revision: 4,
        announcement: { message: 'Saved notice', enabled: true, expiresAt },
        history: [] as unknown[],
      };
      let sessionEnded = false;
      let gets = 0;
      const writes: Array<Record<string, unknown>> = [];
      stubFetchWithServiceUp(
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const path = String(input);
          if (path === '/api/admin/session') return Response.json({ authenticated: true });
          if (path === '/api/admin/login' || path === '/api/admin/logout') {
            sessionEnded = false;
            return Response.json({ ok: true });
          }
          if (sessionEnded) return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });
          if (path === '/api/admin/announcement') {
            if (init?.method !== 'POST') {
              gets += 1;
              return Response.json(stored);
            }
            const body = JSON.parse(String(init.body)) as Record<string, unknown>;
            writes.push(body);
            if (body.expectedRevision !== stored.revision) {
              return Response.json(
                { error: 'ADMIN_ANNOUNCEMENT_CONFLICT', ...stored },
                { status: 409 },
              );
            }
            return Response.json({
              revision: stored.revision + 1,
              announcement: body,
              history: [],
            });
          }
          return Response.json({ cards: [], summary: {}, rooms: [], campaigns: [], articles: [] });
        }),
      );
      window.eval(adminScript);
      const dashboard = document.querySelector<HTMLElement>('[data-dashboard]')!;
      const tab = document.querySelector<HTMLButtonElement>('[data-admin-tab="announcements"]')!;
      const message = document.querySelector<HTMLTextAreaElement>('[data-announcement-message]')!;
      const enabled = document.querySelector<HTMLInputElement>('[data-announcement-enabled]')!;
      const status = document.querySelector<HTMLElement>('[data-announcement-status]')!;
      const form = document.querySelector<HTMLFormElement>('[data-announcement-form]')!;
      await vi.waitFor(() => expect(dashboard.hidden).toBe(false));
      tab.click();
      await vi.waitFor(() => expect(message.value).toBe('Saved notice'));
      message.value = 'Unsaved draft';
      enabled.checked = false;

      if (ending === 'logged-out') {
        document.querySelector<HTMLButtonElement>('[data-logout]')!.click();
        await vi.waitFor(() => expect(dashboard.hidden).toBe(true));
      } else {
        sessionEnded = true;
        form.requestSubmit();
        await vi.waitFor(() =>
          expect(document.querySelector('[data-login-status]')?.textContent).toBe(
            'Admin session expired. Your unsaved text is kept.',
          ),
        );
        expect(dashboard.hidden).toBe(true);
      }
      if (ending === 'expired-and-changed') {
        stored = {
          revision: 5,
          announcement: { ...stored.announcement, message: 'Another session changed this' },
          history: [{ action: 'updated', message: 'Another session changed this' }],
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      document.querySelector<HTMLFormElement>('[data-login-form]')!.requestSubmit();
      await vi.waitFor(() => expect(dashboard.hidden).toBe(false));
      tab.click();
      await vi.waitFor(() => expect(status.textContent).toMatch(/^Active - expires /u));
      expect(gets).toBe(2);
      if (ending === 'logged-out') {
        expect(message.value).toBe('Saved notice');
        expect(enabled.checked).toBe(true);
        return;
      }
      expect(message.value).toBe('Unsaved draft');
      expect(enabled.checked).toBe(false);
      tab.click();
      expect(gets).toBe(2);

      form.requestSubmit();
      await vi.waitFor(() => expect(writes).toHaveLength(1));
      expect(writes[0]).toMatchObject({
        message: 'Unsaved draft',
        enabled: false,
        expiresAt,
        expectedRevision: 4,
      });
      if (ending === 'expired-and-changed') {
        await vi.waitFor(() => expect(status.textContent).toContain('changed in another session'));
      } else {
        await vi.waitFor(() => expect(status.textContent).toMatch(/^Disabled/u));
      }
    },
  );

  it('preserves a saved announcement when an older refresh body finishes later', async () => {
    installDom();
    let gets = 0;
    let held: ReturnType<typeof heldJson> | undefined;
    let revision = 1;
    let message = 'Old announcement';
    const writes: unknown[] = [];
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === '/api/admin/session') return Response.json({ authenticated: true });
        if (path === '/api/admin/announcement') {
          if (init?.method === 'POST') {
            const body = JSON.parse(String(init.body));
            writes.push(body);
            revision += 1;
            message = body.message;
          } else gets += 1;
          const payload = { revision, announcement: { message, enabled: true }, history: [] };
          if (init?.method !== 'POST' && gets === 2) {
            held = heldJson(payload, init?.signal);
            return held.response;
          }
          return Response.json(payload);
        }
        return Response.json({ campaigns: [], rooms: [], articles: [], cards: [], summary: {} });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    document.querySelector<HTMLButtonElement>('[data-admin-tab="announcements"]')!.click();
    const input = document.querySelector<HTMLTextAreaElement>('[data-announcement-message]')!;
    await vi.waitFor(() => expect(input.value).toBe('Old announcement'));
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(held).toBeDefined());
    input.value = 'New announcement';
    const form = document.querySelector<HTMLFormElement>('[data-announcement-form]')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(input.disabled).toBe(false));
    expect(writes).toHaveLength(1);
    held!.finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(input.value).toBe('New announcement');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toMatchObject({ expectedRevision: 2, message: 'New announcement' });
  });

  it('preserves a paused campaign when an earlier refresh body finishes later', async () => {
    installDom();
    let gets = 0;
    let held: ReturnType<typeof heldJson> | undefined;
    let status = 'active';
    const writes: string[] = [];
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === '/api/admin/session') return Response.json({ authenticated: true });
        if (path === '/api/admin/pro-grants/campaigns/test/status') {
          status = JSON.parse(String(init?.body)).status;
          writes.push(status);
          return Response.json({ ok: true });
        }
        if (path === '/api/admin/pro-grants/campaigns') {
          gets += 1;
          const payload = {
            campaigns: [
              {
                campaign: {
                  slug: 'test',
                  title: 'Test event',
                  status,
                  startsAt: Date.now() - 1_000,
                  endsAt: null,
                  perAccountLimit: 1,
                },
                counts: { total: 1, available: 1 },
                roomCodes: ['000100'],
              },
            ],
          };
          if (gets === 2) {
            held = heldJson(payload, init?.signal);
            return held.response;
          }
          return Response.json(payload);
        }
        return Response.json({
          revision: 0,
          announcement: {},
          rooms: [],
          articles: [],
          cards: [],
          summary: {},
        });
      }),
    );
    window.eval(adminScript);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')?.hidden).toBe(false),
    );
    document.querySelector<HTMLButtonElement>('[data-admin-tab="pro-rooms"]')!.click();
    const button = document.querySelector<HTMLButtonElement>('[data-pro-grant-pause]')!;
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(held).toBeDefined());
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe('Resume'));
    held!.finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(button.textContent).toBe('Resume');
    button.click();
    await vi.waitFor(() => expect(writes).toEqual(['paused', 'active']));
  });
});
