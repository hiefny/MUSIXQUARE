/**
 * The language of a visit that began at an explicit language address and
 * differs from the saved or browser language. It is never saved: `/` and room
 * addresses own no language, so when the app itself sends the page to one of
 * them in the middle of such a visit, the next document in the tab gets the
 * language once through sessionStorage. A person who opens `/` themselves
 * still gets the saved choice.
 */

import { VISIT_LANGUAGE_KEY } from '../core/navigation-contract.ts';
import { matchLanguage } from './language-match.ts';
import type { LanguageCode } from './locales.ts';

let _visitLanguage: LanguageCode | null = null;

/** Null once the user picks a language: that choice is saved, so `/` shows it anyway. */
export function setVisitLanguage(code: LanguageCode | null): void {
  _visitLanguage = code;
}

/** Leave this visit's language for the document the app is about to open. */
export function carryVisitLanguage(): void {
  if (!_visitLanguage) return;
  try {
    globalThis.sessionStorage?.setItem(VISIT_LANGUAGE_KEY, _visitLanguage);
  } catch {
    // Storage can be denied; the next document then uses the saved choice.
  }
}

/** Read and remove the language the previous document left. */
export function takeCarriedLanguage(): LanguageCode | null {
  try {
    const carried = globalThis.sessionStorage?.getItem(VISIT_LANGUAGE_KEY) ?? null;
    if (carried !== null) globalThis.sessionStorage.removeItem(VISIT_LANGUAGE_KEY);
    return matchLanguage(carried);
  } catch {
    return null;
  }
}
