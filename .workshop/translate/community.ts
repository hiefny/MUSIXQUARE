import {
  CommunityApiError,
  communityErrorMessage,
  getAccountSession,
  listSuggestions,
  recommendSuggestion,
  submitSuggestion,
  translationSignInUrl,
  withdrawSuggestion,
  type AccountSessionResponse,
  type Suggestion,
  type SuggestionQuery,
} from './community-client';
import type { Draft, Entry } from './drafts';
import { submissionRequestId } from './submission-request';
import { setTextInPlace } from '../../src/ui/text-in-place';

interface CommunityOptions {
  currentDraft(): Draft | undefined;
  canSubmit(): boolean;
  prepareDraft(draft: Draft): Promise<boolean>;
  onSubmitted(draft: Draft): void;
}

interface SuggestionRow {
  item: HTMLLIElement;
  update(suggestion: Suggestion): void;
}

export function initCommunity(options: CommunityOptions, root: Document = document) {
  function element<T extends HTMLElement>(id: string): T {
    const target = root.getElementById(id);
    if (!target) throw new Error(`Missing community element: ${id}`);
    return target as T;
  }
  const submit = element<HTMLButtonElement>('submit-suggestion');
  const signIn = element<HTMLAnchorElement>('suggest-sign-in');
  const voteSignIn = element<HTMLAnchorElement>('vote-sign-in');
  const submitStatus = element('submit-status');
  const boardStatus = element('suggestions-status');
  const list = element<HTMLUListElement>('community-suggestions');
  const sort = element<HTMLSelectElement>('suggestions-sort');
  const filter = element<HTMLSelectElement>('suggestions-filter');
  const more = element<HTMLButtonElement>('suggestions-more');
  const retry = element<HTMLButtonElement>('suggestions-retry');
  let context: { locale: string; entry: Entry | undefined } | null = null;
  let session: AccountSessionResponse | null = null;
  let sessionLoading = true;
  let sessionRead: Promise<void> | undefined;
  // The account the list was read for. The first list read goes out with the same
  // cookie as the first session read, so that session answer needs no second list.
  let listScope: string | null | undefined;
  let submitting = false;
  let submitHadFocus = false;
  let active: AbortController | undefined;
  let cursor: string | null = null;
  let suggestions: Suggestion[] = [];
  let retryAppend = false;
  // Why the server refused a row action, for the list read its new session starts.
  let refusal = '';
  // Rows changed while a list read is under way: that read may be older than they are.
  const changed = new Map<string, Suggestion>();
  const rows = new Map<string, SuggestionRow>();
  let queryKey = '';
  let disposed = false;
  const busy = new Set<string>();

  function setSignInReturn(returnTo: string): void {
    signIn.href = voteSignIn.href = translationSignInUrl(returnTo);
  }
  setSignInReturn('/translate');

  function reportFailure(error: unknown): void {
    if (!disposed) boardStatus.textContent = communityErrorMessage(error);
  }

  function sessionStopMessage(): string {
    const code = session?.authenticated ? 'ACCOUNT_SESSION_CHANGED' : 'AUTH_REQUIRED';
    return communityErrorMessage(new CommunityApiError(code, 0));
  }

  /** Gives back the focus a button lost while it was busy, unless something else took it. */
  function returnFocus(busyButton: HTMLElement, target: HTMLElement | null | undefined): void {
    const focused = root.activeElement;
    if (focused && focused !== root.body && focused !== busyButton) return;
    target?.focus({ preventScroll: true });
  }

  function updateSubmit(): void {
    const isBusy = sessionLoading || submitting;
    if (isBusy && !submit.disabled) submitHadFocus = root.activeElement === submit;
    const signedOut = !!session?.configured && !session.authenticated;
    signIn.hidden = !signedOut;
    voteSignIn.hidden = !signedOut;
    submit.hidden = signedOut;
    submit.disabled =
      sessionLoading ||
      submitting ||
      session?.configured === false ||
      (!!session?.authenticated && !options.canSubmit());
    setTextInPlace(
      submit,
      submitting
        ? 'Submitting…'
        : sessionLoading
          ? 'Checking sign-in…'
          : !session
            ? 'Retry sign-in'
            : !session.configured
              ? 'Sign-in unavailable'
              : 'Submit publicly',
    );
    if (isBusy || !submitHadFocus) return;
    submitHadFocus = false;
    // With nothing left to submit, the next step: checking the references that
    // changed, or another phrase.
    const review = element('review-source');
    const next = signedOut
      ? signIn
      : !submit.disabled
        ? submit
        : !review.hidden
          ? review
          : root.querySelector<HTMLElement>('#editor .translation-draft-link');
    returnFocus(submit, next);
  }

  async function refreshSession(): Promise<void> {
    // A known session stays usable while it is checked again: the server fences
    // every mutation with its scope, so a changed account is refused there.
    sessionLoading = !session;
    updateSubmit();
    if (sessionRead) return sessionRead;
    sessionRead = (async () => {
      try {
        const next = await getAccountSession();
        if (disposed) return;
        session = next;
        const accountChanged = listScope !== undefined && listScope !== next.statsScope;
        listScope = next.statsScope;
        if (accountChanged && context) load(false, refusal).catch(reportFailure);
        element('community-account').textContent = next.authenticated
          ? next.account?.nickname || 'Contributor'
          : '';
      } catch {
        if (disposed) return;
        if (!session) {
          listScope ??= null;
          element('community-account').textContent = 'Sign-in unavailable';
        }
      } finally {
        sessionLoading = false;
        sessionRead = undefined;
        if (!disposed) {
          updateSubmit();
          render();
        }
      }
    })();
    return sessionRead;
  }

  function query(): SuggestionQuery | null {
    if (!context) return null;
    const selected = filter.value === 'phrase' ? context.entry : undefined;
    return {
      locale: context.locale,
      sort: sort.value === 'new' ? 'new' : 'top',
      ...(selected ? { surface: selected.surface, key: selected.key } : {}),
    };
  }

  async function load(append = false, notice = ''): Promise<void> {
    const nextQuery = query();
    if (!nextQuery || disposed) return;
    active?.abort();
    const request = new AbortController();
    active = request;
    const pressed = [more, retry].find((button) => button === root.activeElement);
    const shown = append ? suggestions.length : 0;
    queryKey = JSON.stringify(nextQuery);
    changed.clear();
    if (!append) {
      suggestions = [];
      cursor = null;
      render();
    }
    list.setAttribute('aria-busy', 'true');
    more.disabled = true;
    retry.hidden = true;
    boardStatus.textContent = 'Loading…';
    try {
      const page = await listSuggestions(
        { ...nextQuery, ...(append && cursor ? { cursor } : {}) },
        request.signal,
      );
      if (request.signal.aborted || disposed) return;
      const existing = new Map(suggestions.map((suggestion) => [suggestion.id, suggestion]));
      for (const suggestion of page.suggestions) {
        existing.set(suggestion.id, changed.get(suggestion.id) ?? suggestion);
      }
      suggestions = [...existing.values()].filter(({ status }) => status !== 'withdrawn');
      cursor = page.nextCursor;
      // A row action may have reported its result while the list was loading.
      if (boardStatus.textContent === 'Loading…') {
        boardStatus.textContent = notice || (suggestions.length ? '' : 'No suggestions yet.');
      }
      render();
    } catch (error) {
      if (request.signal.aborted || disposed) return;
      boardStatus.textContent = communityErrorMessage(error);
      retry.hidden = false;
      retryAppend = append;
    } finally {
      if (active === request && !disposed) {
        active = undefined;
        list.setAttribute('aria-busy', 'false');
        more.hidden = !cursor;
        more.disabled = false;
        if (pressed) {
          // A pressed button with no more to load is gone: on to what it brought.
          const item = list.children[shown] ?? list.lastElementChild;
          returnFocus(pressed, pressed.hidden ? (item?.querySelector('summary') ?? sort) : pressed);
        }
      }
    }
  }

  function text(tag: string, value: string, className = ''): HTMLElement {
    const node = root.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function createRow(suggestion: Suggestion): SuggestionRow {
    let shown = suggestion;
    const item = root.createElement('li');
    item.className = 'translation-community-item';
    const heading = text('div', '', 'translation-community-heading');
    const author = text('span', '');
    const status = text('span', '', 'translation-community-status');
    heading.append(author, status);
    item.append(heading);
    item.append(
      text(
        'p',
        `${suggestion.surface === 'app' ? 'App' : 'About'} · ${suggestion.key}`,
        'translation-saved-key',
      ),
    );
    const wording = text('p', suggestion.proposed, 'translation-community-wording');
    wording.dir = 'auto';
    wording.lang = suggestion.locale;
    if (suggestion.proposed.length > 500) {
      const expanded = root.createElement('details');
      expanded.className = 'translation-community-expanded';
      const summary = text('summary', `${suggestion.proposed.slice(0, 180)}…`);
      summary.dir = 'auto';
      summary.lang = suggestion.locale;
      expanded.append(summary, wording);
      item.append(expanded);
    } else item.append(wording);
    if (suggestion.reason) item.append(text('p', suggestion.reason, 'translation-note'));
    const comparison = root.createElement('details');
    comparison.className = 'translation-text-preview';
    const compare = text('summary', 'Compare');
    comparison.append(compare);
    for (const [label, value, lang] of [
      ['Source (English)', suggestion.sourceEn, 'en'],
      ['Current translation', suggestion.current, suggestion.locale],
    ]) {
      comparison.append(text('p', label!, 'translation-reference-label'));
      const source = text('p', value!, 'translation-community-wording');
      source.dir = 'auto';
      source.lang = lang!;
      comparison.append(source);
    }
    item.append(comparison);
    const actions = text('div', '', 'translation-community-actions');
    const vote = root.createElement('button');
    vote.type = 'button';
    vote.className = 'translation-button translation-button--quiet';
    vote.addEventListener('click', () => {
      changeSuggestion(shown, 'vote').catch(reportFailure);
    });
    const date = root.createElement('time');
    date.dateTime = new Date(suggestion.createdAt).toISOString();
    date.textContent = new Date(suggestion.createdAt).toLocaleDateString();
    const withdraw = root.createElement('button');
    withdraw.type = 'button';
    withdraw.className = 'translation-button translation-button--quiet';
    withdraw.textContent = 'Withdraw';
    withdraw.addEventListener('click', () => {
      changeSuggestion(shown, 'withdraw').catch(reportFailure);
    });
    actions.append(vote, date);
    item.append(actions);

    return {
      item,
      update(next) {
        shown = next;
        author.textContent = next.author || 'Contributor';
        // Declined stays the result after a later release changed the references.
        status.textContent = next.applied
          ? 'Applied'
          : next.outdated && next.status !== 'rejected'
            ? 'Outdated'
            : {
                pending: 'Pending review',
                approved: 'Approved',
                rejected: 'Declined',
                withdrawn: 'Withdrawn',
              }[next.status];
        vote.textContent = `${next.voted ? 'Recommended' : 'Recommend'} · ${next.votes}`;
        vote.setAttribute('aria-pressed', String(next.voted));
        const open = ['pending', 'approved'].includes(next.status);
        const signedIn = !!session?.authenticated && !sessionLoading;
        // Nothing can be approved any more, so only an own recommendation can be taken back.
        const votable = open && (next.voted || !(next.outdated || next.applied));
        if (!votable && root.activeElement === vote) compare.focus({ preventScroll: true });
        vote.disabled = !signedIn || !votable;
        withdraw.disabled = !signedIn;
        // Natively disabling the pressed button would drop the keyboard focus.
        for (const action of [vote, withdraw]) {
          if (busy.has(next.id)) action.setAttribute('aria-disabled', 'true');
          else action.removeAttribute('aria-disabled');
        }
        if (!next.owned || next.applied || !open) withdraw.remove();
        else if (!withdraw.parentNode) actions.append(withdraw);
      },
    };
  }

  /** Bring the rows up to date in place, so open comparisons and the focus stay. */
  function render(): void {
    const ids = new Set(suggestions.map(({ id }) => id));
    for (const [id, { item }] of rows) {
      if (ids.has(id)) continue;
      item.remove();
      rows.delete(id);
    }
    suggestions.forEach((suggestion, index) => {
      let row = rows.get(suggestion.id);
      if (!row) {
        row = createRow(suggestion);
        rows.set(suggestion.id, row);
      }
      row.update(suggestion);
      const place = list.children[index] ?? null;
      if (place !== row.item) list.insertBefore(row.item, place);
    });
  }

  async function handleAuthError(error: unknown): Promise<void> {
    if (
      error instanceof CommunityApiError &&
      ['AUTH_REQUIRED', 'ACCOUNT_SESSION_CHANGED'].includes(error.code)
    ) {
      // The server refused the known session, so nothing may use it until the next read.
      session = null;
      await refreshSession();
    }
  }

  async function changeSuggestion(
    suggestion: Suggestion,
    action: 'vote' | 'withdraw',
  ): Promise<void> {
    const scope = session?.statsScope;
    if (!scope || busy.has(suggestion.id)) return;
    const originalQuery = queryKey;
    busy.add(suggestion.id);
    // Drop the result of an earlier action, but never the state of the list read.
    if (!active && retry.hidden) boardStatus.textContent = '';
    render();
    try {
      const updated =
        action === 'vote'
          ? await recommendSuggestion(suggestion.id, !suggestion.voted, scope)
          : await withdrawSuggestion(suggestion.id, scope);
      if (disposed || session?.statsScope !== scope) return;
      changed.set(updated.id, updated);
      suggestions = suggestions
        .map((item) => (item.id === updated.id ? updated : item))
        .filter(({ status }) => status !== 'withdrawn');
      if (queryKey === originalQuery && action === 'withdraw')
        boardStatus.textContent = 'Suggestion withdrawn.';
    } catch (error) {
      if (disposed) return;
      if (queryKey === originalQuery) {
        boardStatus.textContent = refusal = communityErrorMessage(error);
      }
      await handleAuthError(error);
      refusal = '';
    } finally {
      busy.delete(suggestion.id);
      if (!disposed) render();
    }
  }

  async function publish(): Promise<void> {
    if (submitting) return;
    if (!session) {
      await refreshSession();
      return;
    }
    const scope = session.statsScope;
    const draft = options.currentDraft();
    if (!scope || !draft || !options.canSubmit()) return;
    submitting = true;
    updateSubmit();
    submitStatus.textContent = 'Checking references…';
    // Another account must not get this one's result, but the visitor is told.
    const stopped = () => {
      if (disposed) return true;
      if (session?.statsScope === scope) return false;
      if (options.currentDraft() === draft) submitStatus.textContent = sessionStopMessage();
      return true;
    };
    try {
      const requestId = await submissionRequestId(draft);
      if (options.currentDraft() !== draft || stopped()) return;
      if (!(await options.prepareDraft(draft))) {
        // A draft that is still fit to submit was stopped by its save.
        if (options.currentDraft() === draft)
          submitStatus.textContent = options.canSubmit()
            ? 'Not submitted. Copy your changes, then reload the page.'
            : 'Review this draft before submitting.';
        return;
      }
      if (options.currentDraft() !== draft || stopped()) return;
      submitStatus.textContent = 'Submitting…';
      await submitSuggestion(draft, requestId, scope);
      if (stopped()) return;
      const selected = options.currentDraft() === draft;
      options.onSubmitted(draft);
      if (selected) submitStatus.textContent = 'Submitted · Pending review';
      else submitStatus.textContent = '';
      if (context?.locale === draft.locale) await load();
    } catch (error) {
      if (disposed) return;
      if (options.currentDraft() === draft) submitStatus.textContent = communityErrorMessage(error);
      if (error instanceof CommunityApiError && error.code === 'SOURCE_CHANGED') {
        await options.prepareDraft(draft).catch(() => undefined);
      }
      await handleAuthError(error);
    } finally {
      submitting = false;
      if (!disposed) updateSubmit();
    }
  }

  submit.addEventListener('click', () => {
    publish().catch(reportFailure);
  });
  sort.addEventListener('change', () => {
    load().catch(reportFailure);
  });
  filter.addEventListener('change', () => {
    load().catch(reportFailure);
  });
  more.addEventListener('click', () => {
    load(true).catch(reportFailure);
  });
  retry.addEventListener('click', () => {
    load(retryAppend).catch(reportFailure);
  });
  const focus = () => {
    refreshSession().catch(reportFailure);
  };
  root.defaultView?.addEventListener('focus', focus);
  refreshSession().catch(reportFailure);

  return {
    updateSubmit,
    setSignInReturn,
    clearSubmitStatus() {
      submitStatus.textContent = '';
    },
    setContext(locale: string, entry: Entry | undefined) {
      const previous = JSON.stringify(query());
      context = { locale, entry };
      const phraseOption = filter.querySelector<HTMLOptionElement>('option[value="phrase"]');
      if (phraseOption) phraseOption.disabled = !entry;
      if (!entry && filter.value === 'phrase') filter.value = 'all';
      if (previous !== JSON.stringify(query())) load().catch(reportFailure);
    },
    destroy() {
      disposed = true;
      active?.abort();
      root.defaultView?.removeEventListener('focus', focus);
    },
  };
}
