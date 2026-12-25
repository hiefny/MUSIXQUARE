import {
  loadDrafts,
  saveDrafts,
  validateProposal,
  type Draft,
  type Entry,
  type ProposalIssue,
  type StorageWarning,
} from './drafts';
import { loadTranslationCatalog } from './catalog-client';
import { createStorageSession } from './storage-session';
import { initCommunity } from './community';
import { createDraftRevisionId } from './draft-revision';
import { setTextInPlace } from '../../src/ui/text-in-place';
import {
  DEFAULT_PHRASE_ID,
  readTranslateAddress,
  takeSignInResult,
  translateAddressSearch,
  translateSignInReturn,
} from './address';

interface Language {
  code: string;
  nativeName: string;
  htmlLang: string;
}
interface Catalog {
  locale: Language;
  languages: Language[];
  entries: Entry[];
  separateCountForms?: string[];
}

function element<T extends HTMLElement>(id: string): T {
  const result = document.getElementById(id);
  if (!result) throw new Error(`Missing translation workspace element: ${id}`);
  return result as T;
}
const language = element<HTMLSelectElement>('language');
const surface = element<HTMLSelectElement>('surface');
const search = element<HTMLInputElement>('search');
const draftsOnly = element<HTMLInputElement>('drafts-only');
const proposal = element<HTMLTextAreaElement>('proposal');
const reason = element<HTMLTextAreaElement>('reason');
const phraseList = element<HTMLUListElement>('phrases');
const clearButton = element<HTMLButtonElement>('clear-draft');
const reviewButton = element<HTMLButtonElement>('review-source');
const storageSession = createStorageSession();
const initial = loadDrafts();
const draftKey = (locale: string, id: string) => `${locale}:${id}`;
const drafts = new Map(initial.drafts.map((draft) => [draftKey(draft.locale, draft.id), draft]));
const pageSize = 20;
const address = readTranslateAddress(window.location.search, window.navigator);
const signIn = takeSignInResult(window.location.search);
// Shown once in the submit status after the first phrase is selected.
let signInMessage =
  signIn.result === 'cancelled'
    ? 'Sign-in was cancelled.'
    : signIn.result === 'error'
      ? 'Couldn’t sign in. Try again.'
      : '';
let catalog: Catalog | null = null;
let selectedId = DEFAULT_PHRASE_ID;
// Untrusted. Requested by every load, Retry included, until the first phrase is selected.
let pendingPhrase = address.phrase;
let page = 0;
// What Clear draft last removed. Undo offers it only on its own language and phrase.
let cleared: Draft | undefined;
let requestedLocale = address.locale;
// The address follows the visitor's own language or phrase choice, not the first view.
let addressChosen = false;
let request: AbortController | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const community = initCommunity({
  currentDraft,
  canSubmit: () => {
    const entry = selectedEntry();
    const draft = currentDraft();
    return (
      !!entry &&
      !!draft &&
      !referencesChanged(draft, entry) &&
      validateProposal(entry, draft.proposed).length === 0
    );
  },
  prepareDraft: prepareSubmission,
  onSubmitted: removeDraft,
});

const issueMessages: Record<ProposalIssue, string> = {
  empty: 'Enter a suggestion.',
  unchanged: 'This matches the current translation.',
  'too-long': 'This suggestion is too long.',
  placeholders: 'Keep every {{variable}}, including repeats.',
  markup: 'Keep the original HTML tags and attributes.',
};
const storageMessages: Record<StorageWarning, string> = {
  unavailable: 'Local storage is unavailable. Copy your changes before leaving.',
  'invalid-data': 'Some saved data could not be read.',
  'too-large': 'Local storage is full. Copy your changes before leaving.',
  'read-failed': 'Saved drafts could not be read.',
  'write-failed': 'Drafts could not be saved. Copy your changes before leaving.',
};

function setStorageWarning(warning?: StorageWarning): void {
  const target = element('storage-warning');
  target.hidden = !warning && !storageSession.hasConflict;
  setTextInPlace(
    target,
    storageSession.hasConflict
      ? 'Drafts changed in another tab. Copy your changes before reloading.'
      : warning
        ? storageMessages[warning]
        : '',
  );
}

function setSaveStatus(message: string): void {
  setTextInPlace(element('save-status'), message);
}

function reportActionFailure(error: unknown): void {
  console.error(error);
  element('load-error').textContent = 'Couldn’t complete this action. Try again.';
  element('load-error').hidden = false;
}

function persist(): boolean {
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!storageSession.beforeSave()) {
    setStorageWarning();
    setSaveStatus('Saving paused. Copy your changes before reloading.');
    return false;
  }
  const result = saveDrafts([...drafts.values()]);
  if (result.ok) storageSession.afterSave();
  setStorageWarning(result.warning);
  // A write that removed the draft leaves nothing to call saved.
  setSaveStatus(
    !result.ok ? 'Not saved. Copy your changes.' : currentDraft() ? 'Saved locally' : '',
  );
  return result.ok;
}

/** This page's only history writer. */
function writeAddress(search: string): void {
  if (search === window.location.search) return;
  const { pathname, hash } = window.location;
  window.history.replaceState(window.history.state, '', `${pathname}${search}${hash}`);
  if (visitorActed) syncSharedAddress();
}

// Phone browsers share and bookmark the canonical link, not the address. It
// follows the address once a visitor acts here; search engines, which never do,
// keep the plain page.
let visitorActed = false;
function syncSharedAddress(): void {
  visitorActed = true;
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonical) canonical.href = canonical.href.split('?')[0] + window.location.search;
}
for (const type of ['pointerdown', 'keydown']) {
  document.addEventListener(type, syncSharedAddress, { once: true });
}

function updateSignInReturn(phrase: string | null): void {
  community.setSignInReturn(
    translateSignInReturn(
      window.location.pathname,
      catalog?.locale.code ?? requestedLocale,
      phrase,
    ),
  );
}

function rememberSelection(): void {
  if (!catalog || !selectedEntry()) return;
  writeAddress(translateAddressSearch(window.location.search, catalog.locale.code, selectedId));
}

function selectedEntry(): Entry | undefined {
  return catalog?.entries.find((entry) => entry.id === selectedId);
}

function currentDraft(): Draft | undefined {
  return catalog ? drafts.get(draftKey(catalog.locale.code, selectedId)) : undefined;
}

function clearedDraft(): Draft | undefined {
  return cleared &&
    cleared.locale === catalog?.locale.code &&
    cleared.id === selectedId &&
    !currentDraft()
    ? cleared
    : undefined;
}

/** The catalog phrase, or the draft of a phrase the app no longer uses. */
function shownPhrase(): Entry | undefined {
  return selectedEntry() ?? currentDraft() ?? clearedDraft();
}

function referencesChanged(draft: Draft, entry: Entry): boolean {
  return (
    draft.sourceEn !== entry.sourceEn ||
    draft.sourceKo !== entry.sourceKo ||
    draft.current !== entry.current ||
    draft.surface !== entry.surface ||
    draft.key !== entry.key
  );
}

async function prepareSubmission(draft: Draft): Promise<boolean> {
  const next = await fetchCatalog(draft.locale);
  if (catalog?.locale.code === draft.locale) {
    catalog = next;
    const phrase = shownPhrase();
    element('editor').hidden = !phrase;
    if (!selectedEntry()) {
      community.setContext(catalog.locale.code, undefined);
      updateSignInReturn(null);
      renderResults();
    }
    if (phrase) {
      renderReferences(phrase);
      renderValidation();
    }
  }

  const entry = next.entries.find((candidate) => candidate.id === draft.id);
  return (
    currentDraft() === draft &&
    !!entry &&
    !referencesChanged(draft, entry) &&
    validateProposal(entry, draft.proposed).length === 0 &&
    // Persist the exact revision before POST, even after an earlier save failed.
    // The server keeps the receipt keyed by its stable request ID if cleanup fails.
    persist()
  );
}

function removeDraft(draft: Draft, focusEditor = false): void {
  const key = draftKey(draft.locale, draft.id);
  // A late submission must never erase wording typed while the request was in flight.
  if (drafts.get(key) !== draft) return;
  const selected = currentDraft() === draft;
  drafts.delete(key);
  if (selected) {
    proposal.value = reason.value = '';
    community.clearSubmitStatus();
  }
  persist();
  renderValidation();
  renderResults();
  if (focusEditor) proposal.focus({ preventScroll: true });
}

/** Put the draft that Clear draft removed back on its phrase. */
function restoreDraft(draft: Draft): void {
  cleared = undefined;
  drafts.set(draftKey(draft.locale, draft.id), draft);
  proposal.value = draft.proposed;
  reason.value = draft.reason;
  community.clearSubmitStatus();
  persist();
  renderValidation();
  renderResults();
  proposal.focus({ preventScroll: true });
}

async function fetchCatalog(locale: string, signal?: AbortSignal): Promise<Catalog> {
  return loadTranslationCatalog(locale, signal);
}

function plainPreview(value: string): string {
  // Even imported HTML stays text. Only line-break notation is shown as a newline.
  return value.replace(/<br\s*\/?\s*>/gi, '\n');
}

// The browser language must not decide the match. English folding alone would miss
// Turkish wording (İ, ı), and Turkish folding alone an English capital I.
const SEARCH_LOCALES = ['en-US', 'tr'];

function filteredEntries(): Entry[] {
  if (!catalog) return [];
  const { code } = catalog.locale;
  let phrases = catalog.entries;
  if (draftsOnly.checked) {
    // Drafts of phrases that left the app stay reachable, after the ones in use.
    const used = new Set(phrases.map((entry) => entry.id));
    phrases = [
      ...phrases.filter((entry) => drafts.has(draftKey(code, entry.id))),
      ...[...drafts.values()].filter((draft) => draft.locale === code && !used.has(draft.id)),
    ];
  }
  const query = search.value.trim();
  const folds = SEARCH_LOCALES.map((locale) => ({
    locale,
    query: query.toLocaleLowerCase(locale),
  }));
  return phrases.filter((entry) => {
    if (surface.value !== 'all' && entry.surface !== surface.value) return false;
    return (
      !query ||
      [entry.key, entry.current, entry.sourceEn, entry.sourceKo].some((value) =>
        folds.some((fold) => value.toLocaleLowerCase(fold.locale).includes(fold.query)),
      )
    );
  });
}

function renderResults(): void {
  const entries = filteredEntries();
  const used = new Set(catalog?.entries.map((entry) => entry.id));
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  page = Math.min(page, totalPages - 1);
  element('result-count').textContent =
    `${entries.length} ${entries.length === 1 ? 'phrase' : 'phrases'}`;
  phraseList.replaceChildren();
  for (const entry of entries.slice(page * pageSize, (page + 1) * pageSize)) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'translation-phrase';
    button.dataset.entryId = entry.id;
    if (entry.id === selectedId) button.setAttribute('aria-current', 'true');
    const key = document.createElement('span');
    key.className = 'translation-phrase-key';
    const keyText = document.createElement('span');
    keyText.textContent = `${entry.surface === 'about' ? 'About' : 'App'} · ${entry.key}`;
    key.append(keyText);
    const marker = document.createElement('small');
    marker.textContent = used.has(entry.id) ? 'Draft' : 'No longer used';
    marker.hidden = !drafts.has(draftKey(catalog!.locale.code, entry.id));
    key.append(marker);
    const text = document.createElement('span');
    text.className = 'translation-phrase-text';
    text.lang = catalog!.locale.htmlLang;
    text.dir = 'auto';
    text.textContent = plainPreview(entry.current);
    button.append(key, text);
    button.addEventListener('click', () => {
      selectEntry(entry.id);
      addressChosen = true;
      rememberSelection();
      element('editor').scrollIntoView({ behavior: 'auto', block: 'start' });
      proposal.focus({ preventScroll: true });
    });
    item.append(button);
    phraseList.append(item);
  }
  if (!entries.length) {
    const empty = document.createElement('li');
    empty.className = 'translation-empty';
    empty.textContent = draftsOnly.checked ? 'No drafts match these filters.' : 'No phrases found.';
    phraseList.append(empty);
  }
  element('pagination').hidden = totalPages <= 1;
  element('page-number').textContent = `${page + 1} / ${totalPages}`;
  element<HTMLButtonElement>('previous-page').disabled = page === 0;
  element<HTMLButtonElement>('next-page').disabled = page + 1 === totalPages;
}

function renderIssues(messages: string[]): void {
  const list = element('proposal-issues');
  list.hidden = messages.length === 0;
  const shown = Array.from(list.children, (item) => item.textContent);
  if (shown.length === messages.length && shown.every((text, i) => text === messages[i])) return;
  list.replaceChildren(
    ...messages.map((message) => {
      const item = document.createElement('li');
      item.textContent = message;
      return item;
    }),
  );
}

function renderValidation(): void {
  if (!shownPhrase()) return;
  const entry = selectedEntry();
  const issues = entry && proposal.value ? validateProposal(entry, proposal.value) : [];
  const draft = currentDraft();
  const needsReview = !!entry && !!draft && referencesChanged(draft, entry);
  reviewButton.hidden = !needsReview;
  // A phrase the app dropped has nothing to compare with or submit to: its
  // draft can only be copied or cleared.
  proposal.readOnly = reason.readOnly = !entry;
  renderIssues([
    ...(entry
      ? []
      : [
          draft
            ? 'The app no longer uses this phrase. Copy your text or clear the draft.'
            : 'The app no longer uses this phrase.',
        ]),
    ...(needsReview ? ['References changed. Review them before submitting.'] : []),
    ...issues.map((issue) => issueMessages[issue]),
  ]);
  proposal.setAttribute('aria-invalid', String(issues.length > 0 || needsReview));
  setTextInPlace(element('character-count'), `${Array.from(proposal.value).length} characters`);
  const restorable = !!clearedDraft();
  setTextInPlace(clearButton, restorable ? 'Undo' : 'Clear draft');
  clearButton.disabled = !draft && !restorable;
  community.updateSubmit();
}

function renderReferences(entry: Entry): void {
  if (!catalog) return;
  element('selected-surface').textContent = entry.surface === 'about' ? 'About' : 'App';
  element('selected-key').textContent = entry.key;
  element('source-en').textContent = entry.sourceEn;
  element('current').textContent = entry.current;
  element('current').lang = catalog.locale.htmlLang;
  element('current-label').textContent = `Current · ${catalog.locale.nativeName}`;
  element('count-help').hidden = !catalog.separateCountForms?.includes(entry.id);
}

function selectEntry(id: string): void {
  if (saveTimer !== undefined) persist();
  selectedId = id;
  pendingPhrase = null;
  const entry = selectedEntry();
  const phrase = shownPhrase();
  element('editor').hidden = !phrase;
  community.clearSubmitStatus();
  if (catalog) community.setContext(catalog.locale.code, entry);
  updateSignInReturn(entry ? entry.id : null);
  if (!phrase || !catalog) return;
  const draft = currentDraft();
  renderReferences(phrase);
  proposal.value = draft?.proposed ?? '';
  proposal.lang = catalog.locale.htmlLang;
  proposal.dir = ['ar', 'fa', 'he', 'ur'].includes(catalog.locale.code) ? 'rtl' : 'ltr';
  reason.value = draft?.reason ?? '';
  setSaveStatus(
    !draft
      ? ''
      : entry && referencesChanged(draft, entry)
        ? 'References changed.'
        : 'Draft restored',
  );
  renderValidation();
  renderResults();
}

function updateDraft(): void {
  const entry = selectedEntry();
  if (!entry || !catalog) return;
  const key = draftKey(catalog.locale.code, entry.id);
  const hadDraft = drafts.has(key);
  // New text takes the place of the cleared draft.
  if (clearedDraft()) cleared = undefined;
  if (!proposal.value && !reason.value) drafts.delete(key);
  else
    drafts.set(key, {
      ...(drafts.get(key) ?? entry),
      locale: catalog.locale.code,
      proposed: proposal.value,
      reason: reason.value,
      updatedAt: new Date().toISOString(),
      revisionId: createDraftRevisionId(),
    });
  renderValidation();

  community.clearSubmitStatus();
  // Rebuild filtered results only when a phrase enters or leaves the draft list.
  if (draftsOnly.checked && hadDraft !== drafts.has(key)) renderResults();
  for (const button of phraseList.querySelectorAll<HTMLButtonElement>('button[data-entry-id]')) {
    if (button.dataset.entryId === entry.id) {
      const marker = button.querySelector('small');
      if (marker) marker.hidden = !drafts.has(key);
    }
  }
  setSaveStatus(
    storageSession.hasConflict ? 'Saving paused. Copy your changes before reloading.' : 'Saving…',
  );
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 300);
}

/** Scroll the phrase list alone, so the page stays where the visitor is. */
function revealSelectedPhrase(): void {
  const row = phraseList.querySelector('button[aria-current]')?.getBoundingClientRect();
  if (!row) return;
  const list = phraseList.getBoundingClientRect();
  phraseList.scrollTop += row.top - list.top - (list.height - row.height) / 2;
}

async function loadCatalog(locale: string, id = pendingPhrase ?? selectedId): Promise<void> {
  const fromAddress = id === pendingPhrase;
  const retry = element<HTMLButtonElement>('retry');
  const retryHadFocus = document.activeElement === retry;
  if (saveTimer !== undefined) persist();
  request?.abort();
  const active = new AbortController();
  request = active;
  requestedLocale = locale;
  catalog = null;
  community.setContext(locale, undefined);
  surface.disabled = search.disabled = draftsOnly.disabled = true;
  // Until a catalog has loaded, the language box holds only its state.
  const firstLoad = language.options.length <= 1;
  if (firstLoad) language.options[0]!.text = 'Loading…';
  element('editor').hidden = true;
  phraseList.replaceChildren();
  phraseList.setAttribute('aria-busy', 'true');
  element('result-count').textContent = 'Loading…';
  element('load-error').hidden = element('retry').hidden = element('pagination').hidden = true;
  try {
    const next = await fetchCatalog(locale, active.signal);
    if (active.signal.aborted) return;
    catalog = next;
    if (firstLoad) {
      language.replaceChildren(
        ...next.languages.map((lang) => new Option(lang.nativeName, lang.code)),
      );
    }
    language.value = next.locale.code;
    language.disabled = surface.disabled = search.disabled = draftsOnly.disabled = false;
    page = 0;
    const available = filteredEntries();
    // A requested phrase is untrusted: it only ever selects an id this catalog holds.
    const preferred = [id, DEFAULT_PHRASE_ID]
      .map((candidate) => available.find((entry) => entry.id === candidate))
      .find((entry) => !!entry);
    // An address phrase opens on the page of the list that shows it.
    const showsAddress = fromAddress && preferred?.id === id;
    if (showsAddress) page = Math.floor(available.indexOf(preferred) / pageSize);
    selectEntry(preferred?.id ?? available[0]?.id ?? next.entries[0]?.id ?? '');
    if (showsAddress) revealSelectedPhrase();
    if (addressChosen) rememberSelection();
    if (signInMessage) {
      element('submit-status').textContent = signInMessage;
      signInMessage = '';
    }
  } catch (error) {
    if (active.signal.aborted) return;
    element('load-error').textContent = 'Couldn’t load translations.';
    element('load-error').hidden = element('retry').hidden = false;
    element('result-count').textContent = 'Translations unavailable';
    if (firstLoad) language.options[0]!.text = 'Unavailable';
    console.error(error);
  } finally {
    if (request === active) {
      phraseList.setAttribute('aria-busy', 'false');
      // Retry hides itself, which takes its focus: back to it after another
      // failure, or on to the list it brought.
      const focused = document.activeElement;
      if (retryHadFocus && (!focused || focused === document.body || focused === retry)) {
        const phrase = phraseList.querySelector<HTMLElement>('[aria-current="true"]');
        (retry.hidden ? (phrase ?? search) : retry).focus();
      }
    }
  }
}

/** The first or last page disables the button that led there; focus goes to the other one. */
function turnPage(step: 1 | -1): void {
  const pressed = element<HTMLButtonElement>(step === 1 ? 'next-page' : 'previous-page');
  const hadFocus = document.activeElement === pressed;
  page += step;
  renderResults();
  phraseList.scrollTop = 0;
  if (hadFocus && pressed.disabled) {
    element(step === 1 ? 'previous-page' : 'next-page').focus({ preventScroll: true });
  }
}

language.addEventListener('change', () => {
  addressChosen = true;
  loadCatalog(language.value).catch(reportActionFailure);
});
surface.addEventListener('change', () => {
  page = 0;
  renderResults();
});
search.addEventListener('input', () => {
  page = 0;
  renderResults();
});
draftsOnly.addEventListener('change', () => {
  page = 0;
  renderResults();
});
element('previous-page').addEventListener('click', () => turnPage(-1));
element('next-page').addEventListener('click', () => turnPage(1));
element('retry').addEventListener('click', () => {
  loadCatalog(requestedLocale).catch(reportActionFailure);
});
proposal.addEventListener('input', updateDraft);
reason.addEventListener('input', updateDraft);
window.addEventListener('pagehide', () => {
  if (saveTimer !== undefined) persist();
});
// Back and Forward over this page's own # links bring an entry with an older choice.
window.addEventListener('popstate', () => {
  if (addressChosen) rememberSelection();
});
window.addEventListener('storage', (event) => {
  try {
    if (event.storageArea !== window.localStorage) return;
  } catch {
    return;
  }
  if (storageSession.observe(event.key, event.newValue)) {
    setStorageWarning();
    setSaveStatus('Saving paused. Copy your changes before reloading.');
  }
});
clearButton.addEventListener('click', (event) => {
  // The second click of a double-click must not reverse the first one.
  if (event.detail > 1) return;
  const restorable = clearedDraft();
  if (restorable) {
    restoreDraft(restorable);
    return;
  }
  const draft = currentDraft();
  if (!draft) return;
  cleared = draft;
  removeDraft(draft, true);
});
reviewButton.addEventListener('click', () => {
  const entry = selectedEntry();
  const draft = currentDraft();
  if (!entry || !draft) return;
  drafts.set(draftKey(draft.locale, draft.id), {
    ...draft,
    ...entry,
    updatedAt: new Date().toISOString(),
    revisionId: createDraftRevisionId(),
  });
  persist();
  renderValidation();

  proposal.focus();
});
setStorageWarning(initial.warning);
// The sign-in marker is read once; locale, phrase and the fragment stay.
writeAddress(signIn.search);
updateSignInReturn(null);

loadCatalog(requestedLocale).catch(reportActionFailure);
