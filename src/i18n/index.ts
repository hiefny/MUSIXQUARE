/**
 * MUSIXQUARE — i18n Engine (Key-Based)
 *
 * Provides: t(), initI18n(), setLanguageMode(), getResolvedLanguage().
 * Translates DOM via data-i18n attributes + MutationObserver.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { fillCopyrightYear } from '../core/copyright-year.ts';
import en from './en.ts';
import { EN_PLURAL_MESSAGES } from './plural-en.ts';
import {
  PLURAL_PARAM_BY_KEY,
  type LocalePluralMessages,
  type PluralCategory,
  type PluralI18nKey,
} from './plural-contract.ts';

import type { I18nKey } from './ko.ts';
import { loadLocaleRecovery, type LocaleModule } from './locale-recovery.ts';
import {
  currentAppPathLanguage,
  restoreLocalizedAppPath,
  restoreRootAppHead,
  updateLocalizedAppPath,
} from './localized-app-document.ts';
import {
  languageDirection,
  LANGUAGE_OPTIONS,
  localizedAboutEntryPath,
  type LanguageCode,
} from './locales.ts';
import { matchLanguage, resolvePreferredLanguage } from './language-match.ts';
import { setVisitLanguage, takeCarriedLanguage } from './visit-language.ts';
export type { I18nKey };
export { LANGUAGE_OPTIONS } from './locales.ts';
export type { LanguageCode } from './locales.ts';

// ─── Language State ──────────────────────────────────────────────

type LanguageMode = LanguageCode | 'system';

let _mode: LanguageMode = 'system';
/** The language asked for. Its dictionary may still be loading, or may have failed to load. */
let _resolved: LanguageCode = _resolveSystem();
/** The language last put on screen; English until one has been. */
let _displayed: LanguageCode = 'en';

const _dicts: Partial<Record<LanguageCode, Record<string, string>>> = {
  en,
};

const _pluralRules = new Map<LanguageCode, Intl.PluralRules>();
const _pluralMessages: Partial<Record<LanguageCode, LocalePluralMessages>> = {
  en: EN_PLURAL_MESSAGES,
};

const _localeLoaders: Partial<Record<LanguageCode, () => Promise<LocaleModule>>> = {
  ar: () => import('./ar.ts'),
  bn: () => import('./bn.ts'),
  bg: () => import('./bg.ts'),
  cs: () => import('./cs.ts'),
  da: () => import('./da.ts'),
  de: () => import('./de.ts'),
  el: () => import('./el.ts'),
  es: () => import('./es.ts'),
  fa: () => import('./fa.ts'),
  fi: () => import('./fi.ts'),
  fil: () => import('./fil.ts'),
  fr: () => import('./fr.ts'),
  he: () => import('./he.ts'),
  hi: () => import('./hi.ts'),
  hu: () => import('./hu.ts'),
  id: () => import('./id.ts'),
  it: () => import('./it.ts'),
  gu: () => import('./gu.ts'),
  kn: () => import('./kn.ts'),
  ml: () => import('./ml.ts'),
  mr: () => import('./mr.ts'),
  nb: () => import('./nb.ts'),
  nl: () => import('./nl.ts'),
  ja: () => import('./ja.ts'),
  ko: () => import('./ko.ts'),
  pl: () => import('./pl.ts'),
  pa: () => import('./pa.ts'),
  'pt-br': () => import('./pt-br.ts'),
  ro: () => import('./ro.ts'),
  ru: () => import('./ru.ts'),
  ms: () => import('./ms.ts'),
  sv: () => import('./sv.ts'),
  ta: () => import('./ta.ts'),
  te: () => import('./te.ts'),
  th: () => import('./th.ts'),
  tr: () => import('./tr.ts'),
  uk: () => import('./uk.ts'),
  ur: () => import('./ur.ts'),
  vi: () => import('./vi.ts'),
  'zh-hans': () => import('./zh-hans.ts'),
  'zh-hant': () => import('./zh-hant.ts'),
};

const _loadingLocales = new Map<LanguageCode, Promise<void>>();
/** Locales whose module import never settled: another import would only join that request. */
const _stalledLocales = new Set<LanguageCode>();

/** How long each request for a locale (its module, then its recovery data) may take. */
const LOCALE_LOAD_TIMEOUT_MS = 8_000;
/** Startup opens in English when the language has not arrived by then; it still shows once it does. */
const STARTUP_LOCALE_WAIT_MS = 4_000;

// ─── Public API ─────────────────────────────────────────────────

type TranslationParams = Record<string, string | number>;

/**
 * Return the browser's primary system language when MUSIXQUARE supports it.
 *
 * Unlike the resolved UI language, this deliberately returns `null` when the
 * primary system language is unsupported instead of applying the English
 * fallback. Callers can therefore distinguish "English is preferred" from
 * "no system preference can be represented in the language picker".
 */
export function getSupportedSystemLanguage(): LanguageCode | null {
  try {
    return matchLanguage(navigator.language || navigator.languages?.[0] || '');
  } catch {
    return null;
  }
}

function _pluralCategory(value: number, code: LanguageCode): PluralCategory {
  try {
    let rules = _pluralRules.get(code);
    if (!rules) {
      rules = new Intl.PluralRules(_htmlLangFor(code));
      _pluralRules.set(code, rules);
    }
    return rules.select(value) as PluralCategory;
  } catch {
    // Ancient or embedded browsers without Intl.PluralRules still get the
    // English-style cardinal fallback instead of a broken placeholder.
    return value === 1 ? 'one' : 'other';
  }
}

function _translationTemplate(key: I18nKey, params?: TranslationParams): string {
  if (!Object.prototype.hasOwnProperty.call(en, key)) return key;
  // Until a lazy dictionary arrives, new text joins the language on screen.
  const code = getDisplayedLanguage();
  const dict = _dicts[code];
  const template = dict?.[key] ?? en[key] ?? key;
  const pluralKey = key as PluralI18nKey;
  const pluralParam = PLURAL_PARAM_BY_KEY[pluralKey];
  const pluralValue = pluralParam ? params?.[pluralParam] : undefined;

  if (typeof pluralValue === 'number' && Number.isFinite(pluralValue)) {
    const category = _pluralCategory(pluralValue, code);
    return _pluralMessages[code]?.[pluralKey]?.[category] ?? template;
  }

  return template;
}

function _interpolate(str: string, params?: TranslationParams): string {
  if (!params) return str;
  // Match only the original template; values may contain literal placeholders.
  return str.replace(/\{\{([^{}]+)\}\}/g, (slot, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : slot,
  );
}

/**
 * Translate a semantic key, optionally interpolating `{{param}}` placeholders.
 * Count-sensitive keys also select their locale's grammatical plural form.
 *
 * @example
 *   t('common.ok')                                   // "확인" or "OK"
 *   t('toast.device_disconnected', { name: 'iPhone' }) // "iPhone 연결이 끊어졌어요"
 *   t('toast.added_tracks', { count: 1 })             // "1 track added"
 */
export function t(key: I18nKey, params?: TranslationParams): string {
  return _interpolate(_translationTemplate(key, params), params);
}

/** Translate with HTML-safe interpolation (escapes param values for innerHTML contexts). */
export function tHtml(key: I18nKey, params?: Record<string, string | number>): string {
  const str = _translationTemplate(key, params);
  if (!params) return str;
  const escapedParams = Object.fromEntries(
    Object.entries(params).map(([k, v]) => [
      k,
      String(v).replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c,
      ),
    ]),
  );
  return _interpolate(str, escapedParams);
}

/** The language asked for (after system resolution), whether or not it could be loaded. */
export function getResolvedLanguage(): LanguageCode {
  return _resolved;
}

/** The language of the text on screen: what t() returns. */
export function getDisplayedLanguage(): LanguageCode {
  return _dicts[_resolved] ? _resolved : _displayed;
}

/**
 * The language a picker marks: the one asked for while it loads, else the one on
 * screen. A silent retry marks nothing, because its failure is never announced.
 */
export function getSelectedLanguage(): LanguageCode {
  return _applying ? _resolved : getDisplayedLanguage();
}

/** Whether the language asked for is still on its way to the screen, which shows another. */
export function isLanguageLoading(): boolean {
  return _applying && _resolved !== _displayed;
}

/**
 * Fetch a language's words before anyone asks for it, so that choosing it shows
 * them at once. This only fills the browser's module cache: nothing is shown,
 * kept or retried here, and choosing the language loads it as usual. Settles
 * once they have come, failed or taken too long. Choosing a language whose
 * request still hangs would only join it, so that asks for the recovery data at
 * once.
 */
export async function fetchLanguageAhead(code: LanguageCode): Promise<void> {
  if (_dicts[code] || _stalledLocales.has(code)) return;
  const settled = _localeLoaders[code]?.()
    .catch(() => undefined)
    .then(() => _stalledLocales.delete(code));
  if (settled && !(await _settlesWithin(settled, LOCALE_LOAD_TIMEOUT_MS))) {
    _stalledLocales.add(code);
  }
}

/**
 * The translation page opened on a language, the displayed one unless another
 * is named. When that page would pick the same language from the browser, the
 * address stays queryless so the analytics loader counts the visit.
 */
export function translateEntryPath(code = getDisplayedLanguage()): string {
  return code === _resolveSystem() ? '/translate' : `/translate?locale=${encodeURIComponent(code)}`;
}

/** Current document mode. A localized URL may override the durable preference for this visit. */
export function getLanguageMode(): LanguageMode {
  return _mode;
}

/**
 * Switch language mode as the user's choice. Persists to localStorage and
 * retranslates DOM; the language on screen stays when the new one cannot load.
 * A picker that marks the choice says how long its mark is to be seen moving
 * before the words change.
 */
export function setLanguageMode(mode: string, markMs = 0): void {
  _setLanguageMode(mode, markMs)
    .then((shown) => {
      if (!shown) bus.emit('ui:show-toast', t('toast.language_load_failed'));
    })
    .catch(_reportUpdateFailure);
}

function _reportUpdateFailure(error: unknown): void {
  log.warn('[i18n] Language mode update failed', error);
}

type LocalizedAppHead = typeof import('./localized-app-head.ts');
let _localizedAppHead: LocalizedAppHead | undefined;
let _localizedAppHeadLoad: Promise<LocalizedAppHead | undefined> | undefined;
let _localizedHeadIntent = 0;

function _loadLocalizedAppHead(): Promise<LocalizedAppHead | undefined> {
  if (_localizedAppHead) return Promise.resolve(_localizedAppHead);
  return (_localizedAppHeadLoad ??= import('./localized-app-head.ts')
    .then((module) => (_localizedAppHead = module))
    .catch(() => {
      _localizedAppHeadLoad = undefined;
      return undefined;
    }));
}

function _synchronizeLocalizedHead(documentLanguage: LanguageCode, intent: number): void {
  void _loadLocalizedAppHead()
    .then((head) => {
      if (!head || intent !== _localizedHeadIntent) return;
      return head.synchronizeLocalizedAppHead(
        documentLanguage,
        () => intent === _localizedHeadIntent,
      );
    })
    .catch(() => {
      // Metadata synchronization is best-effort; URL and translated UI already
      // hold the selected locale even if this deferred boundary fails.
    });
}

/** Restore canonical app metadata after an invite-room URL is cleaned in place. */
export function synchronizeCurrentLocalizedAppHead(): void {
  // Root metadata belongs to the shared app, even when its visible UI uses a
  // saved or browser language.
  restoreRootAppHead();
}

/** Resolves false when the language could not be loaded and is still the one asked for. */
async function _setLanguageMode(mode: string, markMs = 0): Promise<boolean> {
  const normalizedMode = _normalizeLanguageMode(mode);
  const resolved = normalizedMode === 'system' ? _resolveSystem() : normalizedMode;
  _mode = normalizedMode;
  setVisitLanguage(null);

  try {
    localStorage.setItem('musixquare-lang', normalizedMode);
  } catch {
    /* ignore */
  }

  if (updateLocalizedAppPath(resolved) === 'navigating') return true;
  await _presentLanguage(resolved, markMs);
  return _resolved !== resolved || Boolean(_dicts[resolved]);
}

/** Show a language and give an explicit locale entry that language's page metadata. */
async function _presentLanguage(resolved: LanguageCode, markMs = 0): Promise<void> {
  const headIntent = ++_localizedHeadIntent;
  _localizedAppHead?.cancelLocalizedAppHeadSync();
  await _applyLanguage(resolved, markMs);
  if (_resolved === resolved && _dicts[resolved] && currentAppPathLanguage() === resolved) {
    _synchronizeLocalizedHead(resolved, headIntent);
  }
}

function _initialLanguageMode(saved: string | null): LanguageMode {
  return _normalizeLanguageMode(saved || 'system');
}

/** Bootstrap — call once from app.ts. */
export async function initI18n(): Promise<void> {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('musixquare-lang');
  } catch {
    /* ignore */
  }

  const pathLanguage = currentAppPathLanguage();
  const savedMode = _initialLanguageMode(saved);
  // Read on every start, so a language carried here can never reach a later visit.
  const carriedLanguage = takeCarriedLanguage();
  const visitLanguage = pathLanguage ?? carriedLanguage;
  let presented: Promise<unknown>;
  if (visitLanguage) {
    // A localized URL owns this document's presentation without rewriting the
    // durable PWA preference, so returning to `/` still uses the saved choice.
    // The app's own way out of such a visit carries its language once instead.
    const savedLanguage = savedMode === 'system' ? _resolveSystem() : savedMode;
    const overridesSaved = visitLanguage !== savedLanguage;
    _mode = overridesSaved ? visitLanguage : savedMode;
    setVisitLanguage(overridesSaved ? visitLanguage : null);
    presented = _applyLanguage(visitLanguage);
  } else {
    presented = _setLanguageMode(savedMode);
  }
  // A dictionary that is slow to arrive must not hold the rest of bootstrap:
  // open in English and switch when it comes.
  if (!(await _settlesWithin(presented, STARTUP_LOCALE_WAIT_MS))) _renderLanguage();

  try {
    window.addEventListener('languagechange', () => {
      if (_mode === 'system') _setLanguageMode('system').catch(_reportUpdateFailure);
    });

    // Self-heal a lazy locale whose chunk failed to load (e.g. the saved
    // locale 404s during a startup network blip and the user never re-opens
    // the language dialog), and the font runtime beside it. Both are strict
    // no-ops while nothing is missing, so ordinary connectivity flaps never
    // re-emit 'i18n:changed' (and its re-render subscribers never churn).
    window.addEventListener('online', _retryMissingResources);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') _retryMissingResources();
    });

    // A history entry from before a language change still holds the old
    // language's path, which would win over the choice on the next reload.
    // This runs before the Back guard's own listener, so a new guard entry
    // copies the corrected path.
    window.addEventListener('popstate', () => restoreLocalizedAppPath(_resolved));
  } catch {
    /* ignore */
  }

  log.info('[i18n] Initialized');
}

// ─── DOM Translation ────────────────────────────────────────────

const I18N_ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'data-placeholder'] as const;

function _translateElement(el: Element): void {
  // innerHTML (help blocks) — use tHtml for safe interpolation
  const htmlKey = el.getAttribute('data-i18n-html');
  if (htmlKey) {
    el.innerHTML = fillCopyrightYear(tHtml(htmlKey as I18nKey));
    const aboutPath = localizedAboutEntryPath(getDisplayedLanguage());
    el.querySelectorAll<HTMLAnchorElement>('a[href="/about"]').forEach((link) => {
      link.setAttribute('href', aboutPath);
    });
    el.querySelectorAll<HTMLAnchorElement>('a[href="/translate"]').forEach((link) => {
      link.setAttribute('href', translateEntryPath());
    });
  }

  // textContent (skip if innerHTML already set — avoids overwrite)
  const textKey = el.getAttribute('data-i18n');
  if (textKey && !htmlKey) el.textContent = t(textKey as I18nKey);

  // Attributes
  for (const attr of I18N_ATTRS) {
    const key = el.getAttribute(`data-i18n-${attr}`);
    if (key) el.setAttribute(attr, t(key as I18nKey));
  }
}

const _I18N_SELECTOR =
  '[data-i18n],[data-i18n-html],[data-i18n-placeholder],[data-i18n-aria-label],[data-i18n-title],[data-i18n-alt],[data-i18n-data-placeholder]';

function _translateSubtree(root: Element | Document): void {
  if (root instanceof Element) _translateElement(root);
  root.querySelectorAll(_I18N_SELECTOR).forEach(_translateElement);
}

// ─── MutationObserver ───────────────────────────────────────────

let _observer: MutationObserver | null = null;

function _ensureObserver(): void {
  if (_observer || typeof MutationObserver === 'undefined') return;

  _observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'childList') {
        m.addedNodes.forEach((n) => {
          if (n.nodeType === 1) _translateSubtree(n as Element);
        });
      }
    }
  });

  try {
    _observer.observe(document.body || document.documentElement, {
      subtree: true,
      childList: true,
    });
  } catch {
    /* ignore */
  }
}

// ─── Internal ───────────────────────────────────────────────────

function _normalizeLanguageMode(value: string | null | undefined): LanguageMode {
  if (value === 'system') return 'system';
  return matchLanguage(value) ?? 'system';
}

function _resolveSystem(): LanguageCode {
  try {
    return resolvePreferredLanguage(navigator);
  } catch {
    return 'en';
  }
}

function _htmlLangFor(code: LanguageCode): string {
  return LANGUAGE_OPTIONS.find((lang) => lang.code === code)?.htmlLang ?? code;
}

function _loadLanguage(code: LanguageCode): Promise<void> {
  if (_dicts[code]) return Promise.resolve();
  const loader = _localeLoaders[code];
  if (!loader) return Promise.resolve();

  const existing = _loadingLocales.get(code);
  if (existing) return existing;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Promise<void>((resolve) => {
    let recovering = false;
    const giveUp = (error: unknown): void => {
      // Deliberately cache NOTHING on failure. _dicts is a presence-keyed
      // success cache (entry present = genuine dictionary for that code);
      // writing `en` under the failed code would launder a transient failure
      // (network blip, deploy-skew chunk 404) into permanent success and pin
      // the locale to English until a full reload. t()/tHtml already fall
      // back statelessly at read time; absence keeps the locale retryable
      // (re-select, languagechange, 'online', a visible page).
      log.warn(`[i18n] Failed to load locale "${code}", keeping the language on screen`, error);
      resolve();
    };
    const use = (mod: LocaleModule): void => {
      // The dictionary and its grammatical overrides are exports of one lazy
      // module. Commit both synchronously only after that chunk resolves, so a
      // deploy-skew failure can never leave mixed-language plural copy cached.
      if (!_dicts[code]) {
        _dicts[code] = mod.default;
        if (mod.pluralMessages) _pluralMessages[code] = mod.pluralMessages;
      }
      resolve();
      // One that arrives after its request was given up has no caller left to show it.
      if (_resolved === code && _displayed !== code && !_loadingLocales.has(code)) {
        _presentLanguage(code).catch(_reportUpdateFailure);
      }
    };
    // A failed ESM URL may stay failed in the document's module map (older
    // engines), and a stalled one is joined by every later import. The second
    // request therefore uses build-bound data, not eval/cache-busting.
    const recover = (error: unknown): void => {
      if (recovering) return;
      recovering = true;
      clearTimeout(timer);
      log.warn(`[i18n] Locale module "${code}" did not load, using its recovery data`, error);
      loadLocaleRecovery(code).then(use).catch(giveUp);
      // eslint-disable-next-line no-restricted-globals -- a language load is the page's, and must survive session timer cleanup
      timer = setTimeout(
        () => giveUp(new Error('Locale recovery timed out')),
        LOCALE_LOAD_TIMEOUT_MS,
      );
    };
    // eslint-disable-next-line no-restricted-globals -- a language load is the page's, and must survive session timer cleanup
    timer = setTimeout(() => {
      _stalledLocales.add(code);
      recover(new Error('Locale module timed out'));
    }, LOCALE_LOAD_TIMEOUT_MS);
    loader().then(use).catch(recover);
    if (_stalledLocales.has(code)) recover(new Error('Locale module stalled before'));
  }).finally(() => {
    clearTimeout(timer);
    _loadingLocales.delete(code);
  });

  _loadingLocales.set(code, pending);
  return pending;
}

/** Settles once what has just changed on the page has been on screen for `ms`. */
async function _drawnFor(ms: number): Promise<void> {
  // The first frame draws it; the second begins when that one has been drawn.
  for (let frame = 0; frame < 2; frame += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  // eslint-disable-next-line no-restricted-globals -- a language change is the page's, and must survive session timer cleanup
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Whether `work` settled within `ms`. It keeps running either way, and its failure is thrown. */
function _settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    // eslint-disable-next-line no-restricted-globals -- bootstrap waits on this one deadline, cleared when the work settles
    const timer = setTimeout(() => resolve(false), ms);
    work.then(() => resolve(true), reject).finally(() => clearTimeout(timer));
  });
}

/** Put the language asked for on screen, or stay with the one shown before it. */
function _renderLanguage(): void {
  _displayed = getDisplayedLanguage();
  // Words, document language and direction change together. While a lazy chunk
  // loads, and after it failed, the page keeps its complete previous language
  // (English at startup), so assistive technology never pronounces one
  // language through another. `_resolved` intentionally remains the language
  // asked for, so a retry can still show it.
  try {
    document.documentElement.setAttribute('lang', _htmlLangFor(_displayed));
    document.documentElement.setAttribute('dir', languageDirection(_displayed));
  } catch {
    /* ignore */
  }
  _ensureObserver();
  _translateSubtree(document.body || document.documentElement);

  // Notify components that cache translated strings outside of data-i18n
  // attributes (toast text, dialog contents, dynamically rendered lists, etc.).
  bus.emit('i18n:changed', _displayed);
}

/** Whether the last import of the font runtime failed, so 'online' or a visible page retries it. */
let _fontRuntimeFailed = false;

/**
 * Phase A of the app's font loading, for every language: Inter, the UI's own
 * script and the first family of its Han order (locale-fonts.ts owns the
 * sheets, their retries and phase B). Fonts are optional here: a half-open CSS
 * or runtime request must not hold the dictionary, the translated DOM or the
 * rest of app bootstrap hostage, and a late completion only declares fonts, so
 * it cannot select an older locale.
 *
 * The runtime is a lazy chunk the service worker installs with the app shell.
 * When its import fails anyway (a first visit offline, a half-open radio),
 * its own 'online' and retry listeners never registered, so this module
 * imports it again on 'online' and when the page becomes visible.
 */
function _loadFontRuntime(resolved: LanguageCode): void {
  void import('./locale-fonts.ts')
    .then(({ default: localeFonts }) => {
      _fontRuntimeFailed = false;
      return localeFonts.loadLanguageFonts(resolved);
    })
    .catch((error) => {
      _fontRuntimeFailed = true;
      log.warn(`[i18n] Failed to load font runtime for "${resolved}"`, error);
    });
}

function _retryMissingResources(): void {
  const code = _resolved;
  // A load in progress has its own deadline and shows its result itself.
  if (!_dicts[code] && !_loadingLocales.has(code)) {
    // Not the user's choice again: only the screen changes, never the saved
    // preference, and another failure leaves the page as it is.
    _loadLanguage(code)
      .then(() =>
        _dicts[code] && _resolved === code && _displayed !== code
          ? _presentLanguage(code)
          : undefined,
      )
      .catch(_reportUpdateFailure);
  }
  if (_fontRuntimeFailed) _loadFontRuntime(getDisplayedLanguage());
}

/** Whether the language asked for is still on its way to the screen. */
let _applying = false;

async function _applyLanguage(resolved: LanguageCode, markMs = 0): Promise<void> {
  _resolved = resolved;
  _applying = true;
  const marked = markMs > 0 ? _drawnFor(markMs) : null;
  _loadFontRuntime(resolved);

  if (!_dicts[resolved]) {
    await _loadLanguage(resolved);
    if (_resolved !== resolved) return;
    // The fonts follow the language that stays on screen.
    if (!_dicts[resolved]) _loadFontRuntime(getDisplayedLanguage());
  }
  if (marked) {
    await marked;
    if (_resolved !== resolved) return;
  }
  _applying = false;
  _renderLanguage();
}
