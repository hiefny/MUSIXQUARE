// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileClassicRuntimeForBrowserTest } from './classic-runtime-test-asset.ts';
import { stubFetchWithServiceUp } from './helpers/admin-service-status.ts';

const script = compileClassicRuntimeForBrowserTest('admin.js');
const suggestion = {
  id: '27c46013-c03b-4b28-9691-aa80b7b85bdf',
  locale: 'fr',
  surface: 'app',
  key: 'common.save',
  sourceEn: 'Save',
  sourceKo: '저장',
  current: 'Sauvegarder',
  proposed: 'Enregistrer',
  reason: '',
  author: 'Translator',
  createdAt: 1788800000000,
  status: 'pending',
  revision: 4,
  votes: 12,
  outdated: false,
  applied: false,
};

function dom(): void {
  document.body.innerHTML = `<main class="admin-shell" data-admin-configured="true">
    <section data-login-panel><form data-login-form><input name="password"></form><p data-login-status></p></section>
    <section data-dashboard hidden><button data-logout>Logout</button><button data-refresh>Refresh</button>
      <button data-admin-tab="operations">Operations</button>
      <button data-admin-tab="translations">Translations</button>
      <section data-admin-view="translations" hidden>
        <select data-translation-status-filter><option value="pending">Pending</option><option value="approved">Approved</option><option value="all">All</option></select>
        <select data-translation-locale-filter><option value="">All languages</option><option value="fr">French</option></select><button data-translation-filter>Filter</button>
        <button data-translation-export>Export approved</button><p data-translation-status></p>
        <div data-translation-list></div><button data-translation-more hidden>More</button>
        <details data-translation-export-copy hidden><textarea data-translation-export-json></textarea></details>
      </section>
    </section></main>`;
}

function defaultResponse(path: string): Response {
  return path === '/api/admin/session'
    ? Response.json({ authenticated: true, configured: true })
    : Response.json({ generatedAt: new Date().toISOString(), cards: [], summary: {} });
}

async function start(tab = 'translations'): Promise<void> {
  window.eval(script);
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLElement>('[data-dashboard]')!.hidden).toBe(false),
  );
  document.querySelector<HTMLButtonElement>(`[data-admin-tab="${tab}"]`)!.click();
}

type Listed = typeof suggestion;

function numbered(count: number): Listed[] {
  return Array.from({ length: count }, (_, index) => ({
    ...suggestion,
    id: `27c46013-c03b-4b28-9691-${String(index + 1).padStart(12, '0')}`,
    key: `key.${index + 1}`,
  }));
}

/** Lists in pages of 20 and refuses a cursor of another filter, as the Worker does. */
function serve(
  stored: Listed[],
  {
    review,
    unavailable = () => false,
  }: { review?: (id: string) => void; unavailable?: () => boolean } = {},
): URL[] {
  const reads: URL[] = [];
  stubFetchWithServiceUp(
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), location.origin);
      const reviewed = /^\/api\/admin\/translations\/([^/]+)\/review$/u.exec(url.pathname)?.[1];
      if (reviewed) {
        review?.(reviewed);
        return Response.json({ suggestion: stored.find(({ id }) => id === reviewed) });
      }
      if (url.pathname !== '/api/admin/translations') return defaultResponse(url.pathname);
      reads.push(url);
      if (unavailable()) return Response.json({ error: 'UNAVAILABLE' }, { status: 503 });
      const status = url.searchParams.get('status');
      const locale = url.searchParams.get('locale');
      const filter = `${status}/${locale}`;
      const [made, after] = url.searchParams.get('cursor')?.split('|') ?? [filter, ''];
      if (made !== filter) return Response.json({ error: 'INVALID_CURSOR' }, { status: 400 });
      const matching = stored.filter(
        (item) =>
          item.id > after! &&
          (status === 'all' || item.status === status) &&
          (!locale || item.locale === locale),
      );
      return Response.json({
        suggestions: matching.slice(0, 20),
        nextCursor: matching.length > 20 ? `${filter}|${matching[19]!.id}` : null,
      });
    }),
  );
  return reads;
}

function rows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.translation-review-item'));
}

function row(key: string): HTMLElement {
  return rows().find((item) => item.querySelector('strong')!.textContent!.endsWith(` ${key}`))!;
}

function button(within: ParentNode, text: string): HTMLButtonElement {
  return Array.from(within.querySelectorAll('button')).find((item) => item.textContent === text)!;
}

function statusText(): string {
  return document.querySelector('[data-translation-status]')!.textContent!;
}

function choose(selector: string, value: string): void {
  const control = document.querySelector<HTMLSelectElement>(selector)!;
  control.value = value;
  expect(control.value).toBe(value);
  control.dispatchEvent(new Event('change', { bubbles: true }));
}

function action(text: string): HTMLButtonElement {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('.translation-review-actions button'),
  ).find((button) => button.textContent === text)!;
}

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  sessionStorage.clear();
});

describe('admin translation review', () => {
  it('renders contributor text literally and submits the displayed revision with admin CSRF', async () => {
    dom();
    const writes: RequestInit[] = [];
    let approved = false;
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), location.origin);
        if (url.pathname.endsWith('/review')) {
          writes.push(init!);
          approved = true;
          return Response.json({ suggestion: { ...suggestion, status: 'approved', revision: 5 } });
        }
        if (url.pathname === '/api/admin/translations')
          return Response.json({
            suggestions: approved
              ? []
              : [{ ...suggestion, proposed: '<img src=x onerror=alert(1)>' }],
            nextCursor: null,
          });
        return defaultResponse(url.pathname);
      }),
    );
    await start();
    await vi.waitFor(() => expect(action('Approve')).toBeDefined());
    expect(document.querySelector('[data-translation-list]')!.textContent).toContain(
      '<img src=x onerror=alert(1)>',
    );
    expect(document.querySelector('[data-translation-list] img')).toBeNull();
    action('Approve').click();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-translation-list]')!.childElementCount).toBe(0),
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]!.credentials).toBe('same-origin');
    expect(new Headers(writes[0]!.headers).get('X-MXQR-Admin-CSRF')).toBe('1');
    expect(JSON.parse(String(writes[0]!.body))).toEqual({
      status: 'approved',
      expectedRevision: 4,
    });
  });

  it('allows stale proposals to be rejected while keeping approval disabled after a failed write', async () => {
    dom();
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path.endsWith('/review'))
          return Response.json({ error: 'TRANSLATION_REVISION_MISMATCH' }, { status: 409 });
        if (path === '/api/admin/translations')
          return Response.json({
            suggestions: [{ ...suggestion, outdated: true }],
            nextCursor: null,
          });
        return defaultResponse(path);
      }),
    );
    await start();
    await vi.waitFor(() => expect(action('Approve')).toBeDefined());
    expect(action('Approve').disabled).toBe(true);
    const reason = document.getElementById(action('Approve').getAttribute('aria-describedby')!)!;
    expect(reason.textContent).toBe(
      'The source text changed, so this suggestion can only be rejected.',
    );
    expect(action('Reject').hasAttribute('aria-describedby')).toBe(false);
    action('Reject').click();
    await vi.waitFor(() => expect(action('Reject').disabled).toBe(false));
    expect(action('Approve').disabled).toBe(true);
  });

  it('keeps the newest filter when an older list response arrives late', async () => {
    dom();
    let finish!: (response: Response) => void;
    const held = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    let reads = 0;
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), location.origin);
        if (url.pathname === '/api/admin/translations') {
          reads++;
          return url.searchParams.get('status') === 'pending'
            ? held
            : Response.json({
                suggestions: [{ ...suggestion, status: 'approved', proposed: 'New filter result' }],
                nextCursor: null,
              });
        }
        return defaultResponse(url.pathname);
      }),
    );
    await start();
    await vi.waitFor(() => expect(reads).toBe(1));
    const filter = document.querySelector<HTMLSelectElement>('[data-translation-status-filter]')!;
    filter.value = 'approved';
    filter.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-translation-list]')!.textContent).toContain(
        'New filter result',
      ),
    );
    finish(
      Response.json({
        suggestions: [{ ...suggestion, proposed: 'Obsolete result' }],
        nextCursor: 'old-cursor',
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.querySelector('[data-translation-list]')!.textContent).not.toContain(
      'Obsolete result',
    );
    expect(document.querySelector<HTMLButtonElement>('[data-translation-more]')!.hidden).toBe(true);
  });

  it('does not expose a pending approved export after logout', async () => {
    dom();
    let finish!: (response: Response) => void;
    const held = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    let exports = 0;
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.origin).pathname;
        if (path === '/api/admin/translations/export') {
          exports++;
          return held;
        }
        if (path === '/api/admin/translations')
          return Response.json({ suggestions: [], nextCursor: null });
        return defaultResponse(path);
      }),
    );
    await start();
    document.querySelector<HTMLButtonElement>('[data-translation-export]')!.click();
    await vi.waitFor(() => expect(exports).toBe(1));
    document.querySelector<HTMLButtonElement>('[data-logout]')!.click();
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>('[data-dashboard]')!.hidden).toBe(true),
    );
    finish(
      Response.json({
        version: 1,
        kind: 'musixquare-approved-translations',
        drafts: [{ proposed: 'Private review data' }],
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(
      document.querySelector<HTMLTextAreaElement>('[data-translation-export-json]')!.value,
    ).toBe('');
    expect(
      document.querySelector<HTMLDetailsElement>('[data-translation-export-copy]')!.hidden,
    ).toBe(true);
  });

  it('loads again with Refresh after the first load of the opened tab failed', async () => {
    dom();
    let down = true;
    const reads = serve(numbered(1), { unavailable: () => down });
    await start();
    await vi.waitFor(() => expect(statusText()).toBe('Translation request failed. (UNAVAILABLE)'));
    down = false;
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(1));
    expect(statusText()).toBe('1 suggestion · most recommended first');
    expect(reads).toHaveLength(2);
  });

  it('does not load a tab with Refresh that was never opened', async () => {
    dom();
    const reads = serve(numbered(1));
    await start('operations');
    const fetched = vi.spyOn(globalThis, 'fetch');
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() =>
      expect(fetched.mock.calls.map(([input]) => String(input))).toContain(
        '/api/admin/announcement',
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reads).toEqual([]);
  });

  async function openSecondPage(): Promise<void> {
    await vi.waitFor(() => expect(rows()).toHaveLength(20));
    document.querySelector<HTMLButtonElement>('[data-translation-more]')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(40));
  }

  it('keeps the loaded pages and the other rows in place after a review', async () => {
    dom();
    const stored = numbered(45);
    const reads = serve(stored, {
      review: (id) => {
        const target = stored.find((item) => item.id === id)!;
        Object.assign(target, { status: 'rejected', revision: target.revision + 1 });
      },
    });
    await start();
    await openSecondPage();
    row('key.31').querySelector('details')!.open = true;
    const before = rows();
    button(row('key.30'), 'Reject').click();
    await vi.waitFor(() => expect(row('key.41')).toBeDefined());
    expect(row('key.30')).toBeUndefined();
    expect(rows()).toHaveLength(40);
    const others = before.filter((_, index) => index !== 29);
    expect(rows().map((item) => others.indexOf(item))).toEqual([...others.keys(), -1]);
    expect(row('key.31').querySelector('details')!.open).toBe(true);
    expect(reads).toHaveLength(4);
    document.querySelector<HTMLButtonElement>('[data-translation-more]')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(44));
  });

  it('shows a competing suggestion that an approval put back to pending', async () => {
    dom();
    const stored = numbered(30);
    Object.assign(stored[1]!, { status: 'approved' });
    serve(stored, {
      review: (id) => {
        Object.assign(stored[1]!, { status: 'pending', revision: 5 });
        Object.assign(
          stored.find((item) => item.id === id)!,
          { status: 'approved', revision: 5 },
        );
      },
    });
    await start();
    choose('[data-translation-status-filter]', 'all');
    await vi.waitFor(() => expect(button(row('key.2'), 'Approve')).toBeUndefined());
    document.querySelector<HTMLButtonElement>('[data-translation-more]')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(30));
    button(row('key.25'), 'Approve').click();
    await vi.waitFor(() => expect(button(row('key.2'), 'Approve')).toBeDefined());
    expect(rows()).toHaveLength(30);
    expect(rows().indexOf(row('key.25'))).toBe(24);
    expect(row('key.25').querySelector('.translation-review-state')!.textContent).toBe('approved');
    expect(button(row('key.25'), 'Approve')).toBeUndefined();
  });

  it('takes a reviewed suggestion out of the list also when the list cannot be read again', async () => {
    dom();
    const stored = numbered(3);
    let down = false;
    serve(stored, {
      unavailable: () => down,
      review: (id) => {
        down = true;
        Object.assign(
          stored.find((item) => item.id === id)!,
          { status: 'approved', revision: 5 },
        );
      },
    });
    await start();
    await vi.waitFor(() => expect(rows()).toHaveLength(3));
    button(row('key.2'), 'Approve').click();
    await vi.waitFor(() =>
      expect(statusText()).toBe(
        'Review saved. The suggestion list could not be refreshed; press Refresh to check it.',
      ),
    );
    expect(document.querySelector<HTMLElement>('[data-translation-status]')!.dataset.state).toBe(
      'ready',
    );
    expect(rows()).toEqual([row('key.1'), row('key.3')]);
    down = false;
    document.querySelector<HTMLButtonElement>('[data-refresh]')!.click();
    await vi.waitFor(() => expect(statusText()).toBe('2 suggestions · most recommended first'));
  });

  it('reads the list again when another session changed the reviewed suggestion', async () => {
    dom();
    const stored = numbered(3);
    serve(stored, {
      review: (id) => {
        Object.assign(
          stored.find((item) => item.id === id)!,
          { proposed: 'Edited', revision: 5 },
        );
      },
    });
    const listed = window.fetch;
    stubFetchWithServiceUp(
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const answer = await listed(input, init);
        return String(input).endsWith('/review')
          ? Response.json({ error: 'REVISION_CONFLICT' }, { status: 409 })
          : answer;
      }),
    );
    await start();
    await vi.waitFor(() => expect(rows()).toHaveLength(3));
    button(row('key.2'), 'Approve').click();
    await vi.waitFor(() =>
      expect(statusText()).toBe(
        'This suggestion changed in another session. Check it again before you review it.',
      ),
    );
    expect(row('key.2').textContent).toContain('Edited');
    expect(button(row('key.2'), 'Approve').disabled).toBe(false);
  });

  it('starts at the first page when another filter was chosen during a review', async () => {
    dom();
    const stored = numbered(45);
    serve(stored, {
      review: (id) => {
        Object.assign(
          stored.find((item) => item.id === id)!,
          { status: 'approved', revision: 5 },
        );
      },
    });
    await start();
    await openSecondPage();
    button(row('key.30'), 'Approve').click();
    choose('[data-translation-status-filter]', 'approved');
    await vi.waitFor(() => expect(statusText()).toBe('1 suggestion · most recommended first'));
    expect(rows()).toEqual([row('key.30')]);
  });

  it('continues the shown list after another filter could not be loaded', async () => {
    dom();
    let down = false;
    const reads = serve(numbered(25), { unavailable: () => down });
    await start();
    await vi.waitFor(() => expect(rows()).toHaveLength(20));
    down = true;
    choose('[data-translation-status-filter]', 'approved');
    await vi.waitFor(() => expect(statusText()).toBe('Translation request failed. (UNAVAILABLE)'));
    down = false;
    document.querySelector<HTMLButtonElement>('[data-translation-more]')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(25));
    expect(reads.at(-1)!.searchParams.get('status')).toBe('pending');
  });

  it('applies a chosen language at once', async () => {
    dom();
    const stored = numbered(30).map((item, index) => ({
      ...item,
      locale: index < 5 ? 'de' : 'fr',
    }));
    const reads = serve(stored);
    await start();
    await vi.waitFor(() => expect(rows()).toHaveLength(20));
    choose('[data-translation-locale-filter]', 'fr');
    await vi.waitFor(() => expect(row('key.1')).toBeUndefined());
    expect(reads.at(-1)!.searchParams.get('locale')).toBe('fr');
    document.querySelector<HTMLButtonElement>('[data-translation-more]')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(25));
    choose('[data-translation-locale-filter]', '');
    await vi.waitFor(() => expect(row('key.1')).toBeDefined());
    expect(reads.at(-1)!.searchParams.has('locale')).toBe(false);
  });
});
