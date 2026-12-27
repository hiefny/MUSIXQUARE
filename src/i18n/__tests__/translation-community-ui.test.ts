import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { LANGUAGE_OPTIONS } from '../locales.ts';
import { initCommunity } from '../../../.workshop/translate/community';
import { CommunityApiError, type Suggestion } from '../../../.workshop/translate/community-client';
import { DRAFT_STORAGE_KEY, loadDrafts, type Draft } from '../../../.workshop/translate/drafts';

const api = vi.hoisted(() => ({
  session: vi.fn(),
  list: vi.fn(),
  submit: vi.fn(),
  recommend: vi.fn(),
  withdraw: vi.fn(),
  catalog: vi.fn(),
}));
vi.mock('../../../.workshop/translate/catalog-client', () => ({
  loadTranslationCatalog: api.catalog,
}));
vi.mock('../../../.workshop/translate/community-client', async (original) => ({
  ...(await original<typeof import('../../../.workshop/translate/community-client')>()),
  getAccountSession: api.session,
  listSuggestions: api.list,
  submitSuggestion: api.submit,
  recommendSuggestion: api.recommend,
  withdrawSuggestion: api.withdraw,
}));

const scope = 's'.repeat(43);
const signedIn = {
  configured: true,
  authenticated: true,
  statsScope: scope,
  account: { nickname: 'Translator', profileComplete: true },
};
const draft: Draft = {
  id: 'about:hero.h1',
  surface: 'about',
  key: 'hero.h1',
  sourceEn: 'Listen together.',
  sourceKo: '함께 들어요.',
  current: 'Écoutez ensemble.',
  locale: 'fr',
  proposed: 'Écoutons ensemble.',
  reason: '',
  updatedAt: '2026-09-08T12:00:00.000Z',
};
const suggestion: Suggestion = {
  ...draft,
  id: 'c52bff23-52e7-4e84-a791-c55557801902',
  author: 'Translator',
  createdAt: Date.parse(draft.updatedAt),
  status: 'pending',
  revision: 1,
  votes: 2,
  voted: false,
  owned: true,
  outdated: false,
  applied: false,
};
const html = readFileSync('.workshop/translate/translate.html', 'utf8');
const styles = readFileSync('.workshop/translate/translate.css', 'utf8');
let dom: JSDOM;
let community: ReturnType<typeof initCommunity>;
let selected: Draft | undefined;
let prepare: ReturnType<typeof vi.fn<(draft: Draft) => Promise<boolean>>>;
let submitted: ReturnType<typeof vi.fn<(draft: Draft) => void>>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function button(id: string): HTMLButtonElement {
  return dom.window.document.getElementById(id) as HTMLButtonElement;
}

async function start() {
  community = initCommunity(
    {
      currentDraft: () => selected,
      canSubmit: () => !!selected,
      prepareDraft: prepare,
      onSubmitted: submitted,
    },
    dom.window.document,
  );
  community.setContext('fr', draft);
  await vi.waitFor(() =>
    expect(button('submit-suggestion').textContent).not.toBe('Checking sign-in…'),
  );
  await vi.waitFor(() =>
    expect(
      dom.window.document.querySelector('#community-suggestions')?.getAttribute('aria-busy'),
    ).toBe('false'),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  dom = new JSDOM(html, { url: 'https://musixquare.com/translate' });
  selected = { ...draft };
  prepare = vi.fn(async () => true);
  submitted = vi.fn((snapshot: Draft) => {
    if (selected === snapshot) selected = undefined;
  });
  api.session.mockResolvedValue(signedIn);
  api.list.mockResolvedValue({ suggestions: [], nextCursor: null });
  api.submit.mockResolvedValue(suggestion);
  api.recommend.mockResolvedValue({ ...suggestion, votes: 3, voted: true });
  api.withdraw.mockResolvedValue({ ...suggestion, status: 'withdrawn' });
});

afterEach(() => {
  community?.destroy();
  dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
  dom.window.close();
  vi.unstubAllGlobals();
});

describe('translation community UI', () => {
  it('shows an explicit sign-in link without making a mutation or starting login', async () => {
    api.session.mockResolvedValue({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    await start();
    const signIn = dom.window.document.querySelector<HTMLAnchorElement>('#suggest-sign-in')!;
    expect(signIn.hidden).toBe(false);
    expect(signIn.getAttribute('href')).toBe('/api/auth/google/start?returnTo=%2Ftranslate');
    expect(button('submit-suggestion').hidden).toBe(true);
    expect(api.submit).not.toHaveBeenCalled();
    expect(api.recommend).not.toHaveBeenCalled();
  });

  it('retries an unavailable account read instead of assuming the visitor is signed out', async () => {
    api.session.mockRejectedValueOnce(new Error('offline'));
    await start();
    expect(button('submit-suggestion').textContent).toBe('Retry sign-in');
    expect(dom.window.document.getElementById('suggest-sign-in')?.hidden).toBe(true);
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(button('submit-suggestion').textContent).toBe('Submit publicly'));
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('does not submit when the draft changes during the fresh-reference check', async () => {
    const check = deferred<boolean>();
    prepare.mockReturnValue(check.promise);
    await start();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
    selected = { ...selected!, proposed: 'Une autre version.' };
    check.resolve(true);
    await vi.waitFor(() => expect(button('submit-suggestion').disabled).toBe(false));
    expect(api.submit).not.toHaveBeenCalled();
    expect(submitted).not.toHaveBeenCalled();
  });

  it('reuses an idempotency key after an uncertain response for the unchanged draft and account', async () => {
    api.submit.mockRejectedValueOnce(new Error('connection lost'));
    await start();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(button('submit-suggestion').disabled).toBe(false));
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
    expect(api.submit.mock.calls[0]?.[1]).toBe(api.submit.mock.calls[1]?.[1]);
    expect(api.submit.mock.calls[1]?.[2]).toBe(scope);
    await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce());
  });

  it('preserves newer wording and avoids a success message on a different draft after a late submit', async () => {
    const request = deferred<Suggestion>();
    api.submit.mockReturnValue(request.promise);
    await start();
    const original = selected;
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    const newer = { ...draft, proposed: 'Nouvelle version.' };
    selected = newer;
    request.resolve(suggestion);
    await vi.waitFor(() => expect(submitted).toHaveBeenCalledWith(original));
    expect(selected).toBe(newer);
    expect(dom.window.document.getElementById('submit-status')?.textContent).toBe('');
  });

  it('keeps retry identity across sign-in renewal while using the newly observed session fence', async () => {
    api.submit.mockRejectedValueOnce(new Error('response lost'));
    await start();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(button('submit-suggestion').disabled).toBe(false));
    api.session.mockResolvedValue({
      ...signedIn,
      statsScope: 't'.repeat(43),
      account: { ...signedIn.account, nickname: 'Renewed' },
    });
    dom.window.dispatchEvent(new dom.window.Event('focus'));
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('community-account')?.textContent).toBe('Renewed'),
    );
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
    expect(api.submit.mock.calls[1]![1]).toBe(api.submit.mock.calls[0]![1]);
    expect(api.submit.mock.calls[1]![2]).toBe('t'.repeat(43));
  });

  it('discards old language responses even when a request implementation ignores abort', async () => {
    await start();
    const old = deferred<{ suggestions: Suggestion[]; nextCursor: null }>();
    api.list.mockImplementation((query: { locale: string }) =>
      query.locale === 'ja'
        ? old.promise
        : Promise.resolve({
            suggestions: [{ ...suggestion, locale: 'de', proposed: 'Gemeinsam hören.' }],
            nextCursor: null,
          }),
    );
    community.setContext('ja', draft);
    community.setContext('de', draft);
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('community-suggestions')?.textContent).toContain(
        'Gemeinsam hören.',
      ),
    );
    old.resolve({
      suggestions: [{ ...suggestion, locale: 'ja', proposed: '古い応答' }],
      nextCursor: null,
    });
    await Promise.resolve();
    expect(dom.window.document.getElementById('community-suggestions')?.textContent).not.toContain(
      '古い応答',
    );
  });

  it('renders public author, note, and translation values as text and sends an explicit vote toggle', async () => {
    api.list.mockResolvedValue({
      suggestions: [
        {
          ...suggestion,
          author: '<img src=x onerror=alert(1)>',
          proposed: '<script>alert(1)</script>',
          reason: '<svg onload=alert(1)>',
        },
      ],
      nextCursor: null,
    });
    await start();
    const list = dom.window.document.getElementById('community-suggestions')!;
    expect(list.querySelector('img, script, svg')).toBeNull();
    expect(list.textContent).toContain('<script>alert(1)</script>');
    const vote = list.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
    vote.click();
    await vi.waitFor(() => expect(api.recommend).toHaveBeenCalledWith(suggestion.id, true, scope));
  });

  it('returns the focus a busy button lost, or passes it on when the button is gone', async () => {
    const focused = () => dom.window.document.activeElement;
    // Browsers blur a button that is disabled; jsdom blurs only an enabled one.
    const pressAndLoseFocus = (pressed: HTMLButtonElement) => {
      pressed.focus();
      pressed.click();
      expect(pressed.disabled).toBe(true);
      pressed.disabled = false;
      pressed.blur();
      pressed.disabled = true;
      expect(focused()).toBe(dom.window.document.body);
    };
    api.list.mockResolvedValue({ suggestions: [suggestion], nextCursor: 'two' });
    await start();
    const more = button('suggestions-more');
    const second = { ...suggestion, id: 'c52bff23-52e7-4e84-a791-c55557801903' };
    const third = { ...suggestion, id: 'c52bff23-52e7-4e84-a791-c55557801904' };

    api.list.mockResolvedValueOnce({ suggestions: [second], nextCursor: 'three' });
    pressAndLoseFocus(more);
    await vi.waitFor(() => expect(more.disabled).toBe(false));
    expect(focused()).toBe(more);

    // The last page: on to the first suggestion it brought.
    api.list.mockResolvedValueOnce({ suggestions: [third], nextCursor: null });
    pressAndLoseFocus(more);
    await vi.waitFor(() => expect(more.hidden).toBe(true));
    const items = dom.window.document.querySelectorAll('.translation-community-item');
    expect(items).toHaveLength(3);
    expect(focused()?.closest('li')).toBe(items[2]);

    // Submitted: nothing is left to submit, so another phrase is next.
    const submit = button('submit-suggestion');
    dom.window.document.getElementById('editor')!.hidden = false;
    pressAndLoseFocus(submit);
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(submit.textContent).toBe('Submit publicly'));
    expect(submit.disabled).toBe(true);
    expect(focused()?.textContent).toBe('Choose another phrase');

    // A failed submission can be sent again.
    selected = { ...draft };
    community.updateSubmit();
    api.submit.mockRejectedValueOnce(new TypeError('offline'));
    pressAndLoseFocus(submit);
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    expect(focused()).toBe(submit);
  });

  it('refreshes authentication after a scope conflict and keeps the local draft', async () => {
    api.submit.mockRejectedValue(new CommunityApiError('ACCOUNT_SESSION_CHANGED', 409));
    await start();
    api.session.mockResolvedValue({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    button('submit-suggestion').click();
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('suggest-sign-in')?.hidden).toBe(false),
    );
    expect(selected).toBeDefined();
    expect(submitted).not.toHaveBeenCalled();
    expect(dom.window.document.getElementById('submit-status')?.textContent).toContain(
      'account changed',
    );
  });

  const row = (index: number, patch: Partial<Suggestion> = {}): Suggestion => ({
    ...suggestion,
    id: `c52bff23-52e7-4e84-a791-${String(index).padStart(12, '0')}`,
    proposed: `Proposition ${index}`,
    ...patch,
  });
  const rows = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, index) => row(from + index));
  const items = () => [
    ...dom.window.document.querySelectorAll<HTMLLIElement>('#community-suggestions > li'),
  ];
  const voteButton = (item: HTMLLIElement) =>
    item.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
  const boardStatus = () => dom.window.document.getElementById('suggestions-status')?.textContent;
  const submitStatus = () => dom.window.document.getElementById('submit-status')?.textContent;
  const focusWindow = () => dom.window.dispatchEvent(new dom.window.Event('focus'));
  const signedOut = { configured: true, authenticated: false, account: null, statsScope: null };

  async function startWithTwoPages() {
    api.list.mockResolvedValueOnce({ suggestions: rows(0, 20), nextCursor: 'next' });
    await start();
    api.list.mockResolvedValueOnce({ suggestions: rows(20, 40), nextCursor: 'last' });
    button('suggestions-more').click();
    await vi.waitFor(() => expect(items()).toHaveLength(40));
  }

  it('keeps the draft and says why when too many suggestions wait for review', async () => {
    api.submit.mockRejectedValue(new CommunityApiError('SUGGESTION_LIMIT', 409));
    await start();
    button('submit-suggestion').click();
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('submit-status')?.textContent).toBe(
        'Too many of your suggestions are waiting for review. Try again later.',
      ),
    );
    expect(submitted).not.toHaveBeenCalled();
    expect(button('submit-suggestion').disabled).toBe(false);
  });

  it('marks an own declined suggestion, also after the references changed', async () => {
    const declined = { ...suggestion, status: 'rejected' as const };
    api.list.mockResolvedValue({
      suggestions: [
        declined,
        { ...declined, id: 'c52bff23-52e7-4e84-a791-c55557801903', outdated: true },
      ],
      nextCursor: null,
    });
    await start();
    const items = [...dom.window.document.querySelectorAll('.translation-community-item')];
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.querySelector('.translation-community-status')?.textContent).toBe('Declined');
      expect(item.querySelector<HTMLButtonElement>('button[aria-pressed]')?.disabled).toBe(true);
      expect(item.textContent).not.toContain('Withdraw');
    }
  });

  it('takes no new recommendation on an outdated or applied suggestion, only an own one back', async () => {
    const voted = { ...suggestion, outdated: true, voted: true, votes: 3 };
    api.list.mockResolvedValue({
      suggestions: [
        voted,
        { ...suggestion, id: 'c52bff23-52e7-4e84-a791-c55557801903', outdated: true },
        {
          ...suggestion,
          id: 'c52bff23-52e7-4e84-a791-c55557801904',
          status: 'approved',
          outdated: true,
          applied: true,
        },
      ],
      nextCursor: null,
    });
    api.recommend.mockResolvedValue({ ...voted, voted: false, votes: 2 });
    await start();
    const votes = [
      ...dom.window.document.querySelectorAll<HTMLButtonElement>(
        '#community-suggestions button[aria-pressed]',
      ),
    ];
    expect(votes.map(({ disabled }) => disabled)).toEqual([false, true, true]);
    votes[0]!.focus();
    votes[0]!.click();
    await vi.waitFor(() => expect(votes[0]!.textContent).toBe('Recommend · 2'));
    expect(api.recommend).toHaveBeenCalledWith(suggestion.id, false, scope);
    expect(votes[0]!.disabled).toBe(true);
    // The button it was on is closed now, so the focus stays in the row.
    expect(dom.window.document.activeElement?.textContent).toBe('Compare');
    expect(dom.window.document.activeElement?.closest('li')).toBe(votes[0]!.closest('li'));
  });

  it('changes only the recommended row and keeps the loaded pages and the focus', async () => {
    await startWithTwoPages();
    const reads = api.list.mock.calls.length;
    const answer = deferred<Suggestion>();
    api.recommend.mockReturnValue(answer.promise);
    const before = items();
    const vote = voteButton(before[30]!);
    vote.focus();
    vote.click();
    expect(vote.getAttribute('aria-disabled')).toBe('true');
    expect(vote.disabled).toBe(false);
    vote.click();
    answer.resolve(row(30, { votes: 3, voted: true }));
    await vi.waitFor(() => expect(vote.textContent).toBe('Recommended · 3'));
    expect(vote.getAttribute('aria-pressed')).toBe('true');
    expect(vote.hasAttribute('aria-disabled')).toBe(false);
    expect(items()).toEqual(before);
    expect(dom.window.document.activeElement).toBe(vote);
    expect(api.recommend).toHaveBeenCalledOnce();
    expect(api.list).toHaveBeenCalledTimes(reads);

    api.recommend.mockResolvedValue(row(30));
    vote.click();
    await vi.waitFor(() => expect(vote.textContent).toBe('Recommend · 2'));
    expect(api.recommend.mock.calls[1]?.[1]).toBe(false);
  });

  it('keeps a new vote and a withdrawal when an older list read answers later', async () => {
    api.list.mockResolvedValueOnce({ suggestions: rows(0, 2), nextCursor: 'next' });
    await start();
    const older = deferred<{ suggestions: Suggestion[]; nextCursor: null }>();
    api.list.mockReturnValueOnce(older.promise);
    button('suggestions-more').click();
    api.recommend.mockResolvedValue(row(0, { votes: 3, voted: true }));
    api.withdraw.mockResolvedValue(row(1, { status: 'withdrawn' }));
    const [first, second] = items();
    voteButton(first!).click();
    [...second!.querySelectorAll('button')]
      .find((node) => node.textContent === 'Withdraw')!
      .click();
    await vi.waitFor(() => expect(boardStatus()).toBe('Suggestion withdrawn.'));
    older.resolve({ suggestions: [row(0), row(1), row(2)], nextCursor: null });
    await vi.waitFor(() =>
      expect(items().map((item) => voteButton(item).textContent)).toEqual([
        'Recommended · 3',
        'Recommend · 2',
      ]),
    );
    expect(items()[1]?.textContent).toContain('Proposition 2');
    expect(boardStatus()).toBe('Suggestion withdrawn.');
  });

  it('continues from the loaded pages when Try again follows a failed Load more', async () => {
    api.list.mockResolvedValueOnce({ suggestions: rows(0, 20), nextCursor: 'next' });
    await start();
    api.list.mockRejectedValueOnce(new Error('offline'));
    button('suggestions-more').click();
    await vi.waitFor(() => expect(button('suggestions-retry').hidden).toBe(false));
    api.list.mockResolvedValueOnce({ suggestions: rows(20, 40), nextCursor: null });
    button('suggestions-retry').click();
    await vi.waitFor(() => expect(items()).toHaveLength(40));
    expect(api.list.mock.lastCall?.[0]).toMatchObject({ cursor: 'next' });
  });

  it('reads the list once at start and leaves it alone when the account is unchanged', async () => {
    api.list.mockResolvedValue({ suggestions: rows(0, 2), nextCursor: null });
    await start();
    expect(voteButton(items()[0]!).disabled).toBe(false);
    expect(api.list).toHaveBeenCalledOnce();
    const comparison = items()[0]!.querySelector<HTMLDetailsElement>(
      'details.translation-text-preview',
    )!;
    comparison.open = true;
    focusWindow();
    await vi.waitFor(() => expect(api.session).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect(items()[0]!.contains(comparison)).toBe(true);
    expect(comparison.open).toBe(true);
    expect(api.list).toHaveBeenCalledOnce();

    api.session.mockResolvedValue({ ...signedIn, statsScope: 't'.repeat(43) });
    focusWindow();
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it('submits on the first click while a known sign-in is checked again', async () => {
    await start();
    const check = deferred<typeof signedIn>();
    api.session.mockReturnValueOnce(check.promise);
    focusWindow();
    expect(button('submit-suggestion').textContent).toBe('Submit publicly');
    expect(button('submit-suggestion').disabled).toBe(false);
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce());
    check.resolve(signedIn);
  });

  it('shows the result when the sign-in check fails during the submission', async () => {
    const request = deferred<Suggestion>();
    api.submit.mockReturnValue(request.promise);
    await start();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    api.session.mockRejectedValueOnce(new Error('offline'));
    focusWindow();
    await vi.waitFor(() => expect(api.session).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve));
    request.resolve(suggestion);
    await vi.waitFor(() => expect(submitStatus()).toBe('Submitted · Pending review'));
    expect(button('submit-suggestion').textContent).toBe('Submit publicly');
  });

  it.each([
    [signedOut, 'Sign in to continue.'],
    [{ ...signedIn, statsScope: 't'.repeat(43) }, 'Your account changed. Try again.'],
  ])('says why a submission stopped when the account changed meanwhile', async (next, message) => {
    const check = deferred<boolean>();
    prepare.mockReturnValueOnce(check.promise);
    const request = deferred<Suggestion>();
    api.submit.mockReturnValue(request.promise);
    await start();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
    api.session.mockResolvedValue(next);
    focusWindow();
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    check.resolve(true);
    await vi.waitFor(() => expect(submitStatus()).toBe(message));
    expect(api.submit).not.toHaveBeenCalled();

    // The same after the request has left: its result belongs to the other account.
    api.session.mockResolvedValue(signedIn);
    focusWindow();
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    expect(submitStatus()).toBe('Submitting…');
    api.session.mockResolvedValue(next);
    focusWindow();
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(4));
    request.resolve(suggestion);
    await vi.waitFor(() => expect(submitStatus()).toBe(message));
    expect(submitted).not.toHaveBeenCalled();
  });

  it('keeps the reason of a refused recommendation after the list is read again', async () => {
    api.list.mockResolvedValue({ suggestions: rows(0, 2), nextCursor: null });
    await start();
    api.recommend.mockRejectedValue(new CommunityApiError('AUTH_REQUIRED', 401));
    api.session.mockResolvedValue(signedOut);
    voteButton(items()[0]!).click();
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(items()).toHaveLength(2));
    expect(boardStatus()).toBe('Sign in to continue.');
    // A later sign-in reads the list again; the old reason no longer applies.
    api.session.mockResolvedValue(signedIn);
    focusWindow();
    await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    await vi.waitFor(() => expect(items()).toHaveLength(2));
    expect(boardStatus()).toBe('');
  });

  it('marks every compared text with its own language', async () => {
    api.list.mockResolvedValue({
      suggestions: [row(0, { proposed: 'x'.repeat(501) })],
      nextCursor: null,
    });
    await start();
    const [item] = items();
    expect(item!.querySelector<HTMLElement>('.translation-community-expanded summary')!.lang).toBe(
      'fr',
    );
    const compared = item!.querySelectorAll<HTMLElement>(
      '.translation-text-preview .translation-community-wording',
    );
    expect([...compared].map((node) => [node.textContent, node.lang])).toEqual([
      [draft.sourceEn, 'en'],
      [draft.current, 'fr'],
    ]);
  });
});

describe('translation editor submission integration', () => {
  const portuguese = { code: 'pt-br', nativeName: 'Português', htmlLang: 'pt-BR' };

  async function startEditor() {
    vi.resetModules();
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('Option', dom.window.Option);
    api.catalog.mockResolvedValue({
      locale: portuguese,
      languages: [
        { code: 'en', nativeName: 'English', htmlLang: 'en' },
        { code: 'ko', nativeName: '한국어', htmlLang: 'ko' },
        portuguese,
      ],
      entries: [{ ...draft, current: 'Ouvir juntos.' }],
    });
    await import('../../../.workshop/translate/main');
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('editor')?.hidden).toBe(false),
    );
    await vi.waitFor(() => expect(button('submit-suggestion').textContent).toBe('Submit publicly'));
  }

  function typeProposal(value: string) {
    const input = dom.window.document.getElementById('proposal') as HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    return input;
  }

  async function reloadEditor() {
    // As on a real reload, pagehide flushes a pending draft save before the
    // next page reads storage, and its timer cannot fire into a later page.
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
    const saved = dom.window.localStorage.getItem(DRAFT_STORAGE_KEY);
    dom.window.close();
    dom = new JSDOM(html, { url: 'https://musixquare.com/translate' });
    if (saved !== null) dom.window.localStorage.setItem(DRAFT_STORAGE_KEY, saved);
    await startEditor();
  }

  it('saves, reviews and submits real editor inputs when randomUUID is unavailable', async () => {
    const provider = globalThis.crypto;
    const getRandomValues = vi.fn(provider.getRandomValues.bind(provider));
    vi.stubGlobal('crypto', { getRandomValues, subtle: provider.subtle });
    await startEditor();
    const input = typeProposal('Vamos ouvir juntos.');
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('save-status')?.textContent).toBe('Saved locally'),
    );
    const first = loadDrafts(dom.window.localStorage).drafts[0]!;
    expect(first).toMatchObject({ proposed: input.value, locale: 'pt-br' });
    expect(first.revisionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    const reason = dom.window.document.getElementById('reason') as HTMLTextAreaElement;
    reason.value = 'More natural wording';
    reason.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await vi.waitFor(() =>
      expect(loadDrafts(dom.window.localStorage).drafts[0]?.reason).toBe(reason.value),
    );
    const edited = loadDrafts(dom.window.localStorage).drafts[0]!;
    expect(edited.revisionId).not.toBe(first.revisionId);

    api.catalog.mockResolvedValue({
      locale: portuguese,
      languages: [portuguese],
      entries: [
        {
          id: draft.id,
          surface: draft.surface,
          key: draft.key,
          sourceEn: 'Listen together, wherever you are.',
          sourceKo: draft.sourceKo,
          current: 'Ouvir juntos.',
        },
      ],
    });
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(button('review-source').hidden).toBe(false));
    expect(api.submit).not.toHaveBeenCalled();
    button('review-source').click();
    const reviewed = loadDrafts(dom.window.localStorage).drafts[0]!;
    expect(reviewed.sourceEn).toBe('Listen together, wherever you are.');
    expect(reviewed.revisionId).not.toBe(edited.revisionId);
    expect(reviewed.revisionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    expect(api.submit.mock.calls[0]![0]).toEqual(reviewed);
    expect(api.submit.mock.calls[0]![1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.submit.mock.calls[0]![2]).toBe(scope);
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(loadDrafts(dom.window.localStorage).drafts).toEqual([]);
    expect(getRandomValues).toHaveBeenCalled();
    expect(crypto.randomUUID).toBeUndefined();
  });

  it('replays the saved request after a lost response and a full editor reload', async () => {
    await startEditor();
    api.submit.mockRejectedValueOnce(new Error('response lost after server committed'));
    typeProposal('Vamos ouvir juntos.');
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(button('submit-suggestion').disabled).toBe(false));
    const firstId = api.submit.mock.calls[0]![1];
    await reloadEditor();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
    expect(api.submit.mock.calls[1]![1]).toBe(firstId);
  });

  it('retains the server request identity if successful submission cleanup cannot be saved', async () => {
    await startEditor();
    const setItem = dom.window.Storage.prototype.setItem;
    api.submit.mockImplementationOnce(async () => {
      dom.window.Storage.prototype.setItem = () => {
        throw new Error('quota');
      };
      return suggestion;
    });
    const input = typeProposal('Vamos ouvir juntos.');
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(dom.window.document.getElementById('storage-warning')?.hidden).toBe(false);
    dom.window.Storage.prototype.setItem = setItem;
    const firstId = api.submit.mock.calls[0]![1];
    await reloadEditor();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
    expect(api.submit.mock.calls[1]![1]).toBe(firstId);
  });

  it('blocks POST on an earlier failed save and retries only after persistence recovers', async () => {
    await startEditor();
    const write = vi.spyOn(dom.window.Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const input = typeProposal('Vamos ouvir juntos.');
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
    button('submit-suggestion').click();
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('submit-status')?.textContent).toBe(
        'Not submitted. Copy your changes, then reload the page.',
      ),
    );
    expect(api.submit).not.toHaveBeenCalled();
    expect(input.value).toBe('Vamos ouvir juntos.');
    write.mockRestore();
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
  });

  it('blocks submission of an in-memory draft after another tab changes storage', async () => {
    await startEditor();
    typeProposal('Vamos ouvir juntos.');
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
    const remote = JSON.stringify({ version: 1, drafts: [{ ...draft, reason: 'Other tab' }] });
    dom.window.localStorage.setItem(DRAFT_STORAGE_KEY, remote);
    button('submit-suggestion').click();
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('submit-status')?.textContent).toBe(
        'Not submitted. Copy your changes, then reload the page.',
      ),
    );
    expect(api.submit).not.toHaveBeenCalled();
    expect(dom.window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBe(remote);
  });

  it('assigns a new identity when the user writes another proposal with the same wording', async () => {
    await startEditor();
    const input = typeProposal('Vamos ouvir juntos.');
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(input.value).toBe(''));
    const firstId = api.submit.mock.calls[0]![1];
    typeProposal('Vamos ouvir juntos.');
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
    expect(api.submit.mock.calls[1]![1]).not.toBe(firstId);
  });

  it.each([
    { code: 'en', nativeName: 'English', current: draft.sourceEn, proposed: 'Listen as one.' },
    { code: 'ko', nativeName: '한국어', current: draft.sourceKo, proposed: '같이 들어요.' },
  ])('submits $code wording suggestions with the English source intact', async (target) => {
    await startEditor();
    const language = dom.window.document.getElementById('language') as HTMLSelectElement;
    expect(Array.from(language.options, (option) => option.value)).toEqual(['en', 'ko', 'pt-br']);
    const locale = { code: target.code, nativeName: target.nativeName, htmlLang: target.code };
    api.catalog.mockResolvedValue({
      locale,
      languages: [locale, portuguese],
      entries: [{ ...draft, current: target.current }],
    });
    api.submit.mockResolvedValue({
      ...suggestion,
      locale: target.code,
      current: target.current,
      proposed: target.proposed,
    });
    language.value = target.code;
    language.dispatchEvent(new dom.window.Event('change'));
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('current-label')?.textContent).toBe(
        `Current · ${target.nativeName}`,
      ),
    );
    expect(dom.window.document.getElementById('source-en')?.textContent).toBe(draft.sourceEn);
    expect(dom.window.document.getElementById('current')?.textContent).toBe(target.current);
    const input = typeProposal(target.proposed);
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    expect(api.submit.mock.calls[0]?.[0]).toMatchObject({
      locale: target.code,
      key: draft.key,
      sourceEn: draft.sourceEn,
      sourceKo: draft.sourceKo,
      current: target.current,
      proposed: target.proposed,
    });
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(dom.window.document.getElementById('submit-status')?.textContent).toBe(
      'Submitted · Pending review',
    );
  });

  it('boots the concise page, preserves edits made during submission, then clears only an acknowledged draft', async () => {
    await startEditor();
    const hero = dom.window.document.querySelector('.policy-hero p')!;
    expect(hero.textContent?.replace(/\s+/gu, ' ').trim()).toBe(
      'Help MUSIXQUARE feel natural in your language.A clearer word can make all the difference.',
    );
    expect(hero.querySelectorAll('br')).toHaveLength(1);
    expect(
      dom.window.document.querySelector('.translation-editor-actions')?.textContent,
    ).not.toContain('Public suggestion');
    expect(
      dom.window.document.querySelector('#saved, #export, #wording-preview, #source-ko'),
    ).toBeNull();
    expect(
      dom.window.document.querySelector('#source-en')?.previousElementSibling?.textContent,
    ).toBe('Source (English)');
    const pending = deferred<Suggestion>();
    api.submit.mockReturnValueOnce(pending.promise);
    const input = typeProposal('Vamos ouvir juntos.');
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalledOnce());
    typeProposal('Vamos escutar juntos.');
    pending.resolve({ ...suggestion, locale: 'pt-br', proposed: 'Vamos ouvir juntos.' });
    await vi.waitFor(() => expect(button('submit-suggestion').disabled).toBe(false));
    expect(input.value).toBe('Vamos escutar juntos.');
    expect(button('clear-draft').disabled).toBe(false);
    api.submit.mockResolvedValue({ ...suggestion, locale: 'pt-br', proposed: input.value });
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(button('clear-draft').disabled).toBe(true);
    expect(dom.window.document.getElementById('submit-status')?.textContent).toBe(
      'Submitted · Pending review',
    );
  });

  it('says a draft is saved locally only while there is one', async () => {
    await startEditor();
    const saveStatus = () => dom.window.document.getElementById('save-status')?.textContent;
    const input = typeProposal('Vamos ouvir juntos.');
    await vi.waitFor(() => expect(saveStatus()).toBe('Saved locally'));
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(saveStatus()).toBe('');
    typeProposal('Escutemos juntos.');
    await vi.waitFor(() => expect(saveStatus()).toBe('Saved locally'));
    button('clear-draft').click();
    expect(saveStatus()).toBe('');
    typeProposal('Escutemos juntos.');
    typeProposal('');
    expect(saveStatus()).toBe('Saving…');
    await vi.waitFor(() => expect(saveStatus()).toBe(''));
  });

  it('restores saved drafts, filters them, and clears only the selected language draft', async () => {
    const saved = {
      ...draft,
      locale: 'pt-br',
      current: 'Ouvir juntos.',
      proposed: 'Vamos ouvir juntos.',
    };
    dom.window.localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ version: 1, drafts: [saved, draft] }),
    );
    await startEditor();
    const input = dom.window.document.getElementById('proposal') as HTMLTextAreaElement;
    expect(input.value).toBe(saved.proposed);
    expect((dom.window.document.getElementById('surface') as HTMLSelectElement).value).toBe('all');
    const filter = dom.window.document.getElementById('drafts-only') as HTMLInputElement;
    filter.checked = true;
    filter.dispatchEvent(new dom.window.Event('change'));
    expect(dom.window.document.querySelectorAll('#phrases button')).toHaveLength(1);
    button('clear-draft').click();
    expect(input.value).toBe('');
    expect(dom.window.document.querySelectorAll('#phrases button')).toHaveLength(0);
    expect(JSON.parse(dom.window.localStorage.getItem(DRAFT_STORAGE_KEY)!).drafts).toEqual([draft]);
    expect(dom.window.document.activeElement).toBe(input);
    typeProposal('Escutemos juntos.');
    expect(dom.window.document.querySelectorAll('#phrases button')).toHaveLength(1);
    typeProposal('');
    expect(dom.window.document.querySelectorAll('#phrases button')).toHaveLength(0);
  });

  function saveInBrowser(...saved: Draft[]) {
    dom.window.localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ version: 1, drafts: saved }),
    );
  }
  const stored = () =>
    JSON.parse(dom.window.localStorage.getItem(DRAFT_STORAGE_KEY)!).drafts as Draft[];
  const field = (id: string) => dom.window.document.getElementById(id) as HTMLTextAreaElement;
  const issues = () => dom.window.document.getElementById('proposal-issues')?.textContent;

  function showDraftsOnly() {
    const filter = dom.window.document.getElementById('drafts-only') as HTMLInputElement;
    filter.checked = true;
    filter.dispatchEvent(new dom.window.Event('change'));
    return Array.from(
      dom.window.document.querySelectorAll<HTMLButtonElement>('#phrases button'),
      (row) => row,
    );
  }

  it('brings a cleared draft back once with Undo, on its own phrase only', async () => {
    const other = { ...draft, id: 'about:hero.p', key: 'hero.p', current: 'Outra frase.' };
    await startEditor();
    api.catalog.mockResolvedValue({
      locale: portuguese,
      languages: [portuguese],
      entries: [{ ...draft, current: 'Ouvir juntos.' }, other],
    });
    const language = dom.window.document.getElementById('language') as HTMLSelectElement;
    language.dispatchEvent(new dom.window.Event('change'));
    const row = (id: string) =>
      dom.window.document.querySelector<HTMLButtonElement>(`[data-entry-id="${id}"]`);
    await vi.waitFor(() => expect(row(other.id)).not.toBeNull());

    typeProposal('Vamos ouvir juntos.');
    field('reason').value = 'More natural';
    field('reason').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const clear = button('clear-draft');
    expect(clear.textContent).toBe('Clear draft');
    clear.click();
    expect(field('proposal').value).toBe('');
    expect(stored()).toEqual([]);
    expect(clear.textContent).toBe('Undo');
    expect(clear.disabled).toBe(false);

    // The second click of a double-click must not bring the text straight back.
    clear.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(field('proposal').value).toBe('');

    row(other.id)!.click();
    expect(clear.textContent?.trim()).toBe('Clear draft');
    expect(clear.disabled).toBe(true);
    row(draft.id)!.click();
    clear.click();
    expect(field('proposal').value).toBe('Vamos ouvir juntos.');
    expect(field('reason').value).toBe('More natural');
    expect(stored()).toMatchObject([
      { id: draft.id, locale: 'pt-br', proposed: 'Vamos ouvir juntos.', reason: 'More natural' },
    ]);
    expect(clear.textContent).toBe('Clear draft');

    // Nor may the second click of a double-click on Undo clear the text again.
    clear.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(field('proposal').value).toBe('Vamos ouvir juntos.');
    expect(clear.textContent).toBe('Clear draft');

    clear.click();
    typeProposal('Escutemos juntos.');
    typeProposal('');
    expect(clear.textContent).toBe('Clear draft');
    expect(clear.disabled).toBe(true);
  });

  it('lists a draft of a phrase the app dropped, to read and clear but not to submit', async () => {
    const orphan = {
      ...draft,
      locale: 'pt-br',
      id: 'app:toast.retired',
      surface: 'app' as const,
      key: 'toast.retired',
      current: 'Frase antiga.',
      proposed: 'Frase melhor.',
      reason: 'Shorter',
    };
    saveInBrowser(orphan, { ...orphan, locale: 'fr' });
    await startEditor();
    const rows = showDraftsOnly();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain('toast.retired');
    expect(rows[0]!.textContent).toContain('No longer used');
    rows[0]!.click();
    expect(dom.window.document.getElementById('editor')?.hidden).toBe(false);
    expect(field('proposal').value).toBe('Frase melhor.');
    expect(field('reason').value).toBe('Shorter');
    expect(field('proposal').readOnly).toBe(true);
    expect(field('reason').readOnly).toBe(true);
    expect(issues()).toBe('The app no longer uses this phrase. Copy your text or clear the draft.');
    expect(button('submit-suggestion').disabled).toBe(true);

    button('clear-draft').click();
    expect(dom.window.document.querySelectorAll('#phrases button')).toHaveLength(0);
    expect(stored()).toMatchObject([{ locale: 'fr' }]);
    // The cleared field holds no text to copy and no draft to clear.
    expect(issues()).toBe('The app no longer uses this phrase.');
    button('clear-draft').click();
    expect(stored()).toHaveLength(2);
    expect(issues()).toBe('The app no longer uses this phrase. Copy your text or clear the draft.');
    expect(field('proposal').value).toBe('Frase melhor.');
  });

  it('keeps the text in view when the phrase leaves the app before the submission', async () => {
    await startEditor();
    typeProposal('Vamos ouvir juntos.');
    api.catalog.mockResolvedValue({
      locale: portuguese,
      languages: [portuguese],
      entries: [{ ...draft, id: 'about:hero.p', key: 'hero.p' }],
    });
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(issues()).toContain('The app no longer uses this phrase.'));
    expect(dom.window.document.getElementById('editor')?.hidden).toBe(false);
    expect(field('proposal').value).toBe('Vamos ouvir juntos.');
    await vi.waitFor(() =>
      expect(dom.window.document.getElementById('submit-status')?.textContent).toBe(
        'Review this draft before submitting.',
      ),
    );
    expect(button('submit-suggestion').disabled).toBe(true);
    expect(api.submit).not.toHaveBeenCalled();
    expect(showDraftsOnly()).toHaveLength(1);
  });

  it('removes no node while a suggestion is typed, so Ctrl+Z takes back the whole text', async () => {
    await startEditor();
    typeProposal('V');
    const observer = new dom.window.MutationObserver(() => undefined);
    observer.observe(dom.window.document, { childList: true, subtree: true });
    typeProposal('Va');
    // The pending save writes the status line too.
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
    typeProposal('Vam');
    expect(dom.window.document.getElementById('character-count')?.textContent).toBe('3 characters');
    expect(dom.window.document.getElementById('save-status')?.textContent).toBe('Saving…');
    const removed = observer.takeRecords().filter(({ removedNodes }) => removedNodes.length > 0);
    expect(removed).toEqual([]);
    observer.disconnect();
  });

  it('tells that a phrase has separate wording for some counts', async () => {
    await startEditor();
    const help = () => dom.window.document.getElementById('count-help')?.hidden;
    expect(help()).toBe(true);
    api.catalog.mockResolvedValue({
      locale: portuguese,
      languages: [portuguese],
      entries: [{ ...draft, current: 'Ouvir juntos.' }],
      separateCountForms: [draft.id],
    });
    dom.window.document.getElementById('language')!.dispatchEvent(new dom.window.Event('change'));
    await vi.waitFor(() => expect(help()).toBe(false));
  });

  it('preserves another tab’s snapshot and keeps local edits available when saving is paused', async () => {
    await startEditor();
    const input = typeProposal('Vamos ouvir juntos.');
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
    const remote = JSON.stringify({ version: 1, drafts: [{ ...draft, reason: 'Other tab' }] });
    dom.window.localStorage.setItem(DRAFT_STORAGE_KEY, remote);
    dom.window.dispatchEvent(
      new dom.window.StorageEvent('storage', {
        key: DRAFT_STORAGE_KEY,
        newValue: remote,
        storageArea: dom.window.localStorage,
      }),
    );
    typeProposal('Vamos escutar juntos.');
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
    expect(input.value).toBe('Vamos escutar juntos.');
    expect(dom.window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBe(remote);
    expect(dom.window.document.getElementById('storage-warning')?.hidden).toBe(false);
    expect(dom.window.document.getElementById('save-status')?.textContent).toContain(
      'Copy your changes',
    );
  });

  it('requires explicit re-review when the source changed before submission', async () => {
    await startEditor();
    const input = typeProposal('Vamos ouvir juntos.');
    api.catalog.mockResolvedValue({
      locale: portuguese,
      languages: [portuguese],
      entries: [
        { ...draft, sourceEn: 'Listen together, wherever you are.', current: 'Ouvir juntos.' },
      ],
    });
    button('submit-suggestion').click();
    await vi.waitFor(() => expect(button('review-source').hidden).toBe(false));
    expect(api.submit).not.toHaveBeenCalled();
    expect(input.value).toBe('Vamos ouvir juntos.');
    expect(button('submit-suggestion').disabled).toBe(true);
    button('review-source').click();
    await vi.waitFor(() => expect(button('submit-suggestion').disabled).toBe(false));
  });
});

describe('translation page language and phrase address', () => {
  const languages = LANGUAGE_OPTIONS.map(({ code, nativeName, htmlLang }) => ({
    code,
    nativeName,
    htmlLang,
  }));
  const longKey = `hero.${'x'.repeat(1100)}`;
  const entries = [
    {
      id: 'app:app.search_title',
      surface: 'app' as const,
      key: 'app.search_title',
      sourceEn: 'MUSIXQUARE',
      sourceKo: 'MUSIXQUARE',
    },
    {
      id: draft.id,
      surface: draft.surface,
      key: draft.key,
      sourceEn: draft.sourceEn,
      sourceKo: draft.sourceKo,
    },
    {
      id: 'app:play',
      surface: 'app' as const,
      key: 'play',
      sourceEn: 'Play',
      sourceKo: '재생',
    },
    {
      id: `about:${longKey}`,
      surface: 'about' as const,
      key: longKey,
      sourceEn: 'Long',
      sourceKo: 'Long',
    },
  ];
  const signInHref = (returnTo: string) =>
    `/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`;

  function catalogFor(code: string) {
    const locale = languages.find((language) => language.code === code);
    if (!locale) throw new Error(`Unexpected catalog request: ${code}`);
    return {
      locale,
      languages,
      entries: entries.map((entry) => ({ ...entry, current: `${entry.sourceEn} (${code})` })),
    };
  }

  /** Start the page script; the catalog is served by `catalog`. */
  async function loadPage(
    url: string,
    browserLanguages: readonly string[],
    catalog: (code: string) => unknown = catalogFor,
  ) {
    // Flush the outgoing page's pending draft save, so its timer cannot write
    // later into another test's page or after the environment is torn down.
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
    dom.window.close();
    dom = new JSDOM(html, { url });
    Object.defineProperty(dom.window.navigator, 'languages', {
      configurable: true,
      get: () => browserLanguages,
    });
    Object.defineProperty(dom.window.navigator, 'language', {
      configurable: true,
      get: () => browserLanguages[0] ?? '',
    });
    dom.window.HTMLElement.prototype.scrollIntoView = () => undefined;
    vi.resetModules();
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('Option', dom.window.Option);
    api.session.mockResolvedValue({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    api.catalog.mockImplementation(async (code: string) => catalog(code));
    await import('../../../.workshop/translate/main');
  }

  const editorShown = () =>
    vi.waitFor(() => expect(dom.window.document.getElementById('editor')?.hidden).toBe(false));

  async function openPage(
    url: string,
    browserLanguages: readonly string[],
    catalog?: (code: string) => unknown,
  ) {
    await loadPage(url, browserLanguages, catalog);
    await editorShown();
  }

  const requestedLocales = () => api.catalog.mock.calls.map(([code]) => code as string);
  const selectedKey = () => dom.window.document.getElementById('selected-key')?.textContent;
  const languageSelect = () => dom.window.document.getElementById('language') as HTMLSelectElement;
  const signInLinks = () =>
    ['suggest-sign-in', 'vote-sign-in'].map((id) =>
      dom.window.document.getElementById(id)?.getAttribute('href'),
    );

  it.each([
    [['ko-KR', 'en-US'], 'ko'],
    [['ja'], 'ja'],
    [['de-AT', 'de'], 'de'],
    [['zh-TW'], 'zh-hant'],
    [['pt-PT'], 'pt-br'],
    [['sw-KE'], 'en'],
    [['sw-KE', 'fr-CA', 'ko'], 'fr'],
  ])('opens browser languages %j on %s like the App', async (browserLanguages, expected) => {
    await openPage('https://musixquare.com/translate', browserLanguages);
    expect(requestedLocales()).toEqual([expected]);
    expect(languageSelect().value).toBe(expected);
    expect(selectedKey()).toBe(draft.key);
    expect(dom.window.location.search).toBe('');
  });

  it('prefers a supported ?locale over the browser language', async () => {
    await openPage('https://musixquare.com/translate?locale=fr', ['ko-KR']);
    expect(requestedLocales()).toEqual(['fr']);
    expect(languageSelect().value).toBe('fr');
  });

  it.each(['xx', 'pt-PT', 'FR', '<img src=x onerror=alert(1)>', ''])(
    'ignores unsupported ?locale=%s and never renders it',
    async (value) => {
      await openPage(`https://musixquare.com/translate?locale=${encodeURIComponent(value)}`, [
        'ko-KR',
      ]);
      expect(requestedLocales()).toEqual(['ko']);
      expect(dom.window.document.querySelector('img')).toBeNull();
      expect(dom.window.document.body.innerHTML).not.toContain('onerror');
    },
  );

  it('selects an existing ?phrase and keeps the first phrase for an unknown one', async () => {
    await openPage('https://musixquare.com/translate?locale=ja&phrase=app%3Aplay', ['ko']);
    expect(selectedKey()).toBe('play');
    expect(
      dom.window.document.querySelector('[data-entry-id="app:play"]')?.getAttribute('aria-current'),
    ).toBe('true');
    vi.unstubAllGlobals();
    await openPage(
      'https://musixquare.com/translate?locale=ja&phrase=app%3A%3Cb%3Emissing%3C%2Fb%3E',
      ['ko'],
    );
    expect(selectedKey()).toBe(draft.key);
    expect(dom.window.document.querySelector('b')).toBeNull();
  });

  it('selects the address phrase when Retry follows a failed first catalog load', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => consoleError.mockRestore());
    let calls = 0;
    await loadPage(
      'https://musixquare.com/translate?locale=ja&phrase=app%3Aplay',
      ['ko'],
      (code: string) => {
        calls += 1;
        if (calls === 1) throw new Error('Catalog request failed: 503');
        return catalogFor(code);
      },
    );
    await vi.waitFor(() => expect(button('retry').hidden).toBe(false));
    expect(dom.window.document.getElementById('editor')?.hidden).toBe(true);

    button('retry').focus();
    button('retry').click();
    button('retry').blur();
    await editorShown();
    expect(dom.window.document.activeElement?.getAttribute('data-entry-id')).toBe('app:play');
    expect(requestedLocales()).toEqual(['ja', 'ja']);
    expect(selectedKey()).toBe('play');
    expect(
      dom.window.document.querySelector('[data-entry-id="app:play"]')?.getAttribute('aria-current'),
    ).toBe('true');
    expect(Object.fromEntries(new URLSearchParams(dom.window.location.search))).toEqual({
      locale: 'ja',
      phrase: 'app:play',
    });
  });

  it('offers no draft filter and no waiting text while no catalog is loaded', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => consoleError.mockRestore());
    const gates = [deferred<unknown>(), deferred<unknown>()];
    let calls = 0;
    await loadPage(
      'https://musixquare.com/translate?locale=ja',
      ['ko'],
      () => gates[calls++]!.promise,
    );
    const drafts = () => dom.window.document.getElementById('drafts-only') as HTMLInputElement;
    expect(drafts().disabled).toBe(true);
    expect(languageSelect().textContent?.trim()).toBe('Loading…');
    gates[0]!.reject(new Error('Catalog request failed: 503'));
    await vi.waitFor(() => expect(button('retry').hidden).toBe(false));
    expect(drafts().disabled).toBe(true);
    expect(languageSelect().textContent?.trim()).toBe('Unavailable');

    button('retry').click();
    expect(languageSelect().textContent?.trim()).toBe('Loading…');
    gates[1]!.resolve(catalogFor('ja'));
    await editorShown();
    expect(drafts().disabled).toBe(false);
    expect(languageSelect().value).toBe('ja');
  });

  it('dims the whole draft filter and draws no empty list while no catalog is loaded', () => {
    expect(styles).toMatch(
      /\.translation-doc \.translation-checkbox:has\(:disabled\) \{\s*cursor: default;\s*opacity: 0\.45;/u,
    );
    // The box would look fainter than its text if both rules dimmed it.
    expect(styles).toMatch(
      /\.translation-doc \.translation-checkbox input:disabled \{\s*cursor: default;\s*opacity: 1;/u,
    );
    expect(styles).toMatch(/\.translation-phrases:empty \{\s*display: none;/u);
  });

  it('scrolls the list alone to the address phrase, and leaves it alone otherwise', async () => {
    const rect = (top: number, height: number) => ({ top, height }) as DOMRect;
    const open = async (search: string) => {
      vi.unstubAllGlobals();
      const page = loadPage(`https://musixquare.com/translate${search}`, ['ko'], (code) => {
        // The page is in place by now: rows of 60px under a list that starts at 200.
        dom.window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
          const rows = [...dom.window.document.querySelectorAll('#phrases button')];
          const index = rows.indexOf(this);
          return index < 0 ? rect(200, 100) : rect(200 + index * 60, 60);
        };
        return catalogFor(code);
      });
      await page;
      await editorShown();
      return dom.window.document.getElementById('phrases')!.scrollTop;
    };
    // The third row sits 120px down; the middle of a 100px list is 20px above it.
    expect(await open('?phrase=app%3Aplay')).toBe(100);
    expect(selectedKey()).toBe('play');
    expect(await open('')).toBe(0);
  });

  it('opens the list on the page that holds the address phrase', async () => {
    const many = Array.from({ length: 45 }, (_, index) => ({
      id: `app:phrase.${index}`,
      surface: 'app' as const,
      key: `phrase.${index}`,
      sourceEn: `Phrase ${index}`,
      sourceKo: `문구 ${index}`,
    }));
    const pagedCatalog = (code: string) => ({
      ...catalogFor(code),
      entries: [...many, entries[1]!].map((entry) => ({ ...entry, current: entry.sourceEn })),
    });
    const pageNumber = () => dom.window.document.getElementById('page-number')?.textContent;
    const current = () =>
      dom.window.document.querySelector('[aria-current="true"]')?.getAttribute('data-entry-id');

    await openPage(
      'https://musixquare.com/translate?locale=ko&phrase=app%3Aphrase.30',
      ['en-US'],
      pagedCatalog,
    );
    expect(selectedKey()).toBe('phrase.30');
    expect(pageNumber()).toBe('2 / 3');
    expect(current()).toBe('app:phrase.30');
    // The button that reached the last or first page is off; the other takes its focus.
    button('next-page').focus();
    button('next-page').click();
    expect(button('next-page').disabled).toBe(true);
    expect(dom.window.document.activeElement).toBe(button('previous-page'));
    button('previous-page').click();
    expect(dom.window.document.activeElement).toBe(button('previous-page'));
    button('previous-page').click();
    expect(dom.window.document.activeElement).toBe(button('next-page'));

    // The last phrase of a page and the first of the next.
    vi.unstubAllGlobals();
    await openPage(
      'https://musixquare.com/translate?locale=ko&phrase=app%3Aphrase.19',
      ['en-US'],
      pagedCatalog,
    );
    expect(pageNumber()).toBe('1 / 3');
    expect(current()).toBe('app:phrase.19');
    vi.unstubAllGlobals();
    await openPage(
      'https://musixquare.com/translate?locale=ko&phrase=app%3Aphrase.20',
      ['en-US'],
      pagedCatalog,
    );
    expect(pageNumber()).toBe('2 / 3');
    expect(current()).toBe('app:phrase.20');
    vi.unstubAllGlobals();
    await openPage(
      `https://musixquare.com/translate?locale=ko&phrase=${encodeURIComponent(draft.id)}`,
      ['en-US'],
      pagedCatalog,
    );
    expect(selectedKey()).toBe(draft.key);
    expect(pageNumber()).toBe('3 / 3');
    expect(current()).toBe(draft.id);
  });

  it('keeps the chosen language and phrase in the address and the sign-in return', async () => {
    await openPage('https://musixquare.com/translate', ['ko-KR']);
    const historyLength = dom.window.history.length;
    // The return is built from the shown language and catalog phrase, never from raw query text.
    const shown = signInHref(
      `/translate?${new URLSearchParams({ locale: 'ko', phrase: draft.id })}`,
    );
    expect(signInLinks()).toEqual([shown, shown]);
    expect(dom.window.location.search).toBe('');

    languageSelect().value = 'fr';
    languageSelect().dispatchEvent(new dom.window.Event('change'));
    await vi.waitFor(() => expect(dom.window.location.search).toContain('locale=fr'));
    expect(new URLSearchParams(dom.window.location.search).get('phrase')).toBe(draft.id);

    dom.window.document.querySelector<HTMLButtonElement>('[data-entry-id="app:play"]')!.click();
    expect(selectedKey()).toBe('play');
    const params = new URLSearchParams(dom.window.location.search);
    expect(Object.fromEntries(params)).toEqual({ locale: 'fr', phrase: 'app:play' });
    expect(dom.window.location.pathname).toBe('/translate');
    expect(dom.window.history.length).toBe(historyLength);
    const returnTo = `/translate${dom.window.location.search}`;
    expect(signInLinks()).toEqual([signInHref(returnTo), signInHref(returnTo)]);
  });

  it('keeps the shown phrase in the address when Back leaves a link of the page', async () => {
    await openPage('https://musixquare.com/translate?locale=fr', ['ko-KR']);
    const phrase = (id: string) =>
      dom.window.document.querySelector<HTMLButtonElement>(`[data-entry-id="${id}"]`)!;
    phrase('app:play').click();
    dom.window.document.querySelector<HTMLAnchorElement>('a[href="#workspace"]')!.click();
    await vi.waitFor(() => expect(dom.window.location.hash).toBe('#workspace'));
    const historyLength = dom.window.history.length;
    phrase('app:app.search_title').click();
    dom.window.history.back();
    await vi.waitFor(() => expect(dom.window.location.hash).toBe(''));
    expect(selectedKey()).toBe('app.search_title');
    await vi.waitFor(() =>
      expect(Object.fromEntries(new URLSearchParams(dom.window.location.search))).toEqual({
        locale: 'fr',
        phrase: 'app:app.search_title',
      }),
    );
    expect(dom.window.history.length).toBe(historyLength);
  });

  it('searches English and Turkish wording in any case, whatever the browser language', async () => {
    const wording = ['Invite link copied', 'Copy invite', 'İptal', 'Işık'];
    // A Turkish browser: the default lower case of I is ı.
    const lower = String.prototype.toLocaleLowerCase;
    const spy = vi.spyOn(String.prototype, 'toLocaleLowerCase').mockImplementation(function (
      this: string,
      locale?: Intl.LocalesArgument,
    ) {
      return lower.call(this, locale ?? 'tr');
    });
    onTestFinished(() => spy.mockRestore());
    await openPage('https://musixquare.com/translate?locale=tr', ['tr'], (code) => ({
      ...catalogFor(code),
      entries: wording.map((current, index) => ({
        ...entries[2]!,
        id: `app:wording.${index}`,
        key: `wording.${index}`,
        current,
      })),
    }));
    const search = dom.window.document.getElementById('search') as HTMLInputElement;
    const found = (value: string) => {
      search.value = value;
      search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      return [...dom.window.document.querySelectorAll('.translation-phrase-text')].map(
        (node) => node.textContent,
      );
    };
    expect(found('invite')).toEqual(wording.slice(0, 2));
    expect(found('INVITE')).toEqual(wording.slice(0, 2));
    expect(found('iptal')).toEqual(['İptal']);
    expect(found('İPTAL')).toEqual(['İptal']);
    expect(found('ışık')).toEqual(['Işık']);
  });

  it('returns from sign-in to the same language and phrase', async () => {
    await openPage(
      'https://musixquare.com/translate?locale=fr&phrase=app%3Aplay&accountAuth=success',
      ['ko-KR'],
    );
    expect(requestedLocales()).toEqual(['fr']);
    expect(selectedKey()).toBe('play');
  });

  it('drops the phrase from an over-long sign-in return so the Worker keeps the page', async () => {
    await openPage(
      `https://musixquare.com/translate?locale=ko&phrase=${encodeURIComponent(`about:${longKey}`)}`,
      ['en-US'],
    );
    expect(selectedKey()).toBe(longKey);
    expect(signInLinks()).toEqual([
      signInHref('/translate?locale=ko'),
      signInHref('/translate?locale=ko'),
    ]);
  });

  it('pins the sign-in return bound to the Worker limit', () => {
    const limit = (path: string) =>
      /RETURN_TO_MAX_UTF8_BYTES = (\d[\d_]*);/u.exec(readFileSync(path, 'utf8'))?.[1];
    expect(limit('.workshop/translate/address.ts')).toBe(limit('cloudflare/account-auth.ts'));
    expect(limit('cloudflare/account-auth.ts')).toBe('1024');
  });

  const submitStatus = () => dom.window.document.getElementById('submit-status')?.textContent;
  const afterSessionRead = () =>
    vi.waitFor(() => expect(button('submit-suggestion').textContent).not.toBe('Checking sign-in…'));

  it.each([
    ['cancelled', 'Sign-in was cancelled.'],
    ['error', 'Couldn’t sign in. Try again.'],
    ['success', ''],
  ])(
    'shows the accountAuth=%s result in the submit status and keeps only locale and phrase',
    async (outcome, message) => {
      await openPage(
        `https://musixquare.com/translate?locale=fr&accountAuth=${outcome}&phrase=app%3Aplay#suggestions`,
        ['ko-KR'],
      );
      await afterSessionRead();
      expect(Object.fromEntries(new URLSearchParams(dom.window.location.search))).toEqual({
        locale: 'fr',
        phrase: 'app:play',
      });
      expect(dom.window.location.pathname).toBe('/translate');
      expect(dom.window.location.hash).toBe('#suggestions');
      expect(requestedLocales()).toEqual(['fr']);
      expect(selectedKey()).toBe('play');
      expect(submitStatus()).toBe(message);
      expect(
        [...dom.window.document.querySelectorAll('[role="alert"]')].every(
          (alert) => (alert as HTMLElement).hidden,
        ),
      ).toBe(true);
    },
  );

  it('clears a sign-in result once the visitor edits, and ignores unknown results', async () => {
    await openPage('https://musixquare.com/translate?accountAuth=cancelled', ['ja']);
    await afterSessionRead();
    expect(dom.window.location.search).toBe('');
    expect(submitStatus()).toBe('Sign-in was cancelled.');
    const proposal = dom.window.document.getElementById('proposal') as HTMLTextAreaElement;
    proposal.value = 'x';
    proposal.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(submitStatus()).toBe('');

    await openPage('https://musixquare.com/translate?locale=ko&accountAuth=%3Cb%3Ebold%3C%2Fb%3E', [
      'ja',
    ]);
    await afterSessionRead();
    expect(dom.window.location.search).toBe('?locale=ko');
    expect(submitStatus()).toBe('');
    expect(dom.window.document.querySelector('b')).toBeNull();
  });
});
