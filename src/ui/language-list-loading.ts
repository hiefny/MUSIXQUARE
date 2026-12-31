/**
 * What the language window downloads, in the order a person needs it, and what
 * it shows while a pressed language is on its way.
 *
 * Two dozen font files, 1.5 MB in all, draw the names of the 42 languages.
 * Asked for together as the window opened, they went ahead of the 20 KB a
 * pressed language needs, and on a slow connection the old words stayed for
 * eight seconds. Instead:
 *
 * - the window's own words come first, 2 KB for every language together, so a
 *   press changes them at once;
 * - then the words of the languages in view, so a press shows them soon after.
 *   Those of one view at a time: on a weak line a press waits behind them;
 * - then the fonts of the names in view;
 * - then the fonts of the other names, in groups while the window is open. A
 *   group that came quickly doubles the next one, so a fast line soon has every
 *   name and a slow one keeps room for the language a person presses;
 * - nothing is asked for while a pressed language is on its way.
 *
 * A name whose font has not been asked for shows in the device's font, as
 * letters do until their font arrives (.is-font-waiting in css/style.css). A
 * name the page can already draw, the language on screen before all, never
 * waits. The font owner (src/i18n/locale-fonts.ts) loads each font and keeps
 * its retries.
 */
import { log } from '../core/log.ts';
import { mayFetchAhead } from '../core/fetch-ahead.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { fetchLanguageAhead, isLanguageLoading, t } from '../i18n/index.ts';
import type { LanguageCode } from '../i18n/locales.ts';
import { MATERIAL_ELASTIC_SPINNER_PARTS } from './material-elastic-spinner.ts';

type LocaleFonts = (typeof import('../i18n/locale-fonts.ts'))['default'];
type WindowWords = typeof import('../i18n/language-window-words.ts');

interface LanguageRow {
  readonly code: LanguageCode;
  readonly option: HTMLElement;
  readonly name: HTMLElement;
}

const WAITING_CLASS = 'is-font-waiting';
/** A letter outside Latin-1, which the app's Latin face (always loaded) does not draw. */
const NEEDS_FONT = /[^\u0020-\u00ff]/u;
const SMALLEST_GROUP = 2;
const QUICK_GROUP_MS = 1_000;
/** The list has come to rest once it has not scrolled for this long. */
const REST_MS = 150;
const REST_TIMER = 'language-list-rest';

/** The font owner, a lazy chunk the page loads at startup. */
let localeFonts: LocaleFonts | null = null;
let windowWords: WindowWords | null = null;
let list: HTMLElement | null = null;
let rows: readonly LanguageRow[] = [];
/** The pressed language, until every word on the page is its own. */
let onItsWay: LanguageRow | null = null;
/** The rows in view, or about to be. */
let first: readonly LanguageRow[] = [];
/** The words of the rows in view, or of those before a scroll, are on their way. */
let wordsComing = false;
/** Names whose font did not load; the next opening asks again. */
const failed = new Set<LanguageRow>();
/** A lower or a taller window, once fitted, shows other rows. */
const sizes =
  typeof ResizeObserver === 'function' ? new ResizeObserver(readyRowsInViewAtRest) : null;
let open = false;
let loading = 0;
let loadingSince = 0;
/** How many names the next group out of view has. */
let group = SMALLEST_GROUP;

/** Follow a list the settings panel has just filled. Its names wait for their fonts. */
export function bindLanguageList(target: HTMLElement): void {
  hideLanguageList();
  list = target;
  rows = Array.from(
    target.querySelectorAll<HTMLElement>('.language-option[data-lang]'),
    (option) => ({
      code: option.dataset.lang as LanguageCode,
      option,
      name: option.querySelector<HTMLElement>('.language-option-native')!,
    }),
  );
  failed.clear();
  for (const { name } of rows) {
    if (NEEDS_FONT.test(name.textContent ?? '')) name.classList.add(WAITING_CLASS);
  }
  target.addEventListener('scroll', readyRowsInViewAtRest, { passive: true });
  sizes?.observe(target);
  loadLocaleFonts().catch(warnOfFailure);
}

/**
 * The window's button is pressed or focused: ready the rows it will open on,
 * the chosen language in their middle. The focus also comes back to it while
 * the window closes, which expects nothing.
 */
export function expectLanguageList(chosen: LanguageCode): void {
  if (open) return;
  const from = Math.max(0, rows.findIndex(({ code }) => code === chosen) - 3);
  loadWindowWords();
  sortNames();
  readyRows(rows.slice(from, from + 7));
}

/** The window opens: its first picture already has the names the page can draw. */
export function showLanguageList(): void {
  open = true;
  group = SMALLEST_GROUP;
  loadWindowWords();
  sortNames();
}

/** The window has closed: what is on its way arrives, and nothing more is asked for. */
export function hideLanguageList(): void {
  open = false;
  first = [];
  clearManagedTimer(REST_TIMER);
}

/** Ready the rows in view once the list, or a language change, has come to rest. */
export function readyRowsInViewAtRest(): void {
  if (open) setManagedTimer(REST_TIMER, readyRowsInView, REST_MS);
}

/** Ready the rows in view: at once where the list opens, else at rest. */
export function readyRowsInView(): void {
  if (!list || !open) return;
  const view = list.getBoundingClientRect();
  readyRows(
    rows.filter(({ option }) => {
      const box = option.getBoundingClientRect();
      return box.bottom > view.top && box.top < view.bottom;
    }),
  );
}

/**
 * From a press until every word on the page has changed, the window's own words
 * are already those of the pressed language, and a ring turns in its row where
 * the check will come: css/style.css shows it once the wait is long enough to
 * notice. Without a language on its way the window has the page's words again.
 */
export function showLanguageOnItsWay(code: LanguageCode | null): void {
  onItsWay = rows.find((row) => row.code === code) ?? null;
  // A row keeps its ring, which stands still while it does not show.
  const ring = onItsWay?.option.querySelector('.language-option-ring:empty');
  if (ring) {
    ring.innerHTML = `<span class="material-elastic-spinner">${MATERIAL_ELASTIC_SPINNER_PARTS}</span>`;
  }
  for (const row of rows) row.option.setAttribute('aria-busy', String(row === onItsWay));
  changeWindowWords();
}

function loadWindowWords(): void {
  if (windowWords) return;
  import('../i18n/language-window-words.ts')
    .then((module) => {
      windowWords = module;
      changeWindowWords();
    })
    .catch(warnOfFailure);
}

/** The window's words in the pressed language, or the page's again. */
function changeWindowWords(): void {
  if (!windowWords) return;
  const { LANGUAGE_WINDOW_KEYS: keys, LANGUAGE_WINDOW_WORDS: words } = windowWords;
  const row = onItsWay;
  // Words whose font is not here show in the device's: asked for now, that font
  // would go ahead of the words of the whole language.
  const fontIsHere = !row || canDraw(row.code, words[row.code].join(''));
  const dialog = list?.closest('.language-dialog');
  keys.forEach((key, index) => {
    const element = dialog?.querySelector<HTMLElement>(`[data-i18n="${key}"]`);
    if (!element) return;
    if (row) {
      const word = words[row.code][index]!;
      element.textContent = word;
      element.lang = row.name.lang;
      element.classList.toggle(WAITING_CLASS, !fontIsHere && NEEDS_FONT.test(word));
    } else if (element.lang) {
      element.textContent = t(key);
      element.removeAttribute('lang');
      element.classList.remove(WAITING_CLASS);
    }
  });
}

/** Whether the app's font for these words of a language is here. */
function canDraw(code: LanguageCode, words: string): boolean {
  if (!NEEDS_FONT.test(words)) return true;
  return Boolean(localeFonts?.drawableNativeNames(new Map([[code, words]])).has(code));
}

/** The words of these rows' languages, and then the fonts of their names. */
function readyRows(next: readonly LanguageRow[]): void {
  if (isLanguageLoading()) return;
  first = next;
  if (wordsComing) return;
  wordsComing = true;
  const words = mayFetchAhead() ? next.map(({ code }) => fetchLanguageAhead(code)) : [];
  Promise.all(words)
    .then(() => {
      wordsComing = false;
      if (first === next) askForNames();
      else readyRows(first);
    })
    .catch(warnOfFailure);
}

async function loadLocaleFonts(): Promise<LocaleFonts> {
  localeFonts ??= (await import('../i18n/locale-fonts.ts')).default;
  return localeFonts;
}

/** Names that failed wait again; names the page can already draw do not. */
function sortNames(): void {
  for (const { name } of failed) name.classList.add(WAITING_CLASS);
  failed.clear();
  const names = new Map(rows.map(({ code, name }) => [code, name.textContent ?? ''] as const));
  const drawable = localeFonts?.drawableNativeNames(names);
  for (const { code, name } of rows) {
    if (drawable?.has(code)) name.classList.remove(WAITING_CLASS);
  }
}

/** Ask for the fonts of the names in view, else of the next group of the others. */
function askForNames(): void {
  if (isLanguageLoading() || wordsComing) return;
  const waiting = rows.filter(({ name }) => name.classList.contains(WAITING_CLASS));
  const inView = waiting.filter((row) => first.includes(row));
  if (inView.length > 0) inView.forEach(askForName);
  else if (open && loading === 0) waiting.slice(0, group).forEach(askForName);
}

function askForName(row: LanguageRow): void {
  const { code, name } = row;
  name.classList.remove(WAITING_CLASS);
  if (loading === 0) loadingSince = performance.now();
  loading += 1;
  loadLocaleFonts()
    .then((fonts) => fonts.preloadNativeNameGlyphs(code, name.textContent ?? ''))
    .catch(() => false)
    .then((loaded) => {
      if (!loaded) failed.add(row);
      loading -= 1;
      if (loading > 0) return;
      const quick = performance.now() - loadingSince < QUICK_GROUP_MS;
      group = quick ? group * 2 : SMALLEST_GROUP;
      askForNames();
    })
    .catch(warnOfFailure);
}

function warnOfFailure(error: unknown): void {
  log.warn('[Settings] Language list loading failed', error);
}
