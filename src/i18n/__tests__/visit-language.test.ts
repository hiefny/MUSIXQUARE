/** @vitest-environment jsdom */
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VISIT_LANGUAGE_KEY } from '../../core/navigation-contract.ts';
import { carryVisitLanguage, setVisitLanguage, takeCarriedLanguage } from '../visit-language.ts';

beforeEach(() => sessionStorage.clear());
afterEach(() => setVisitLanguage(null));

describe('visit language', () => {
  it('reaches the next document once', () => {
    setVisitLanguage('ja');
    expect(sessionStorage.getItem(VISIT_LANGUAGE_KEY)).toBeNull();
    carryVisitLanguage();
    expect(takeCarriedLanguage()).toBe('ja');
    expect(takeCarriedLanguage()).toBeNull();
  });

  it('removes a value no language matches', () => {
    sessionStorage.setItem(VISIT_LANGUAGE_KEY, 'xx-unknown');
    expect(takeCarriedLanguage()).toBeNull();
    expect(sessionStorage.getItem(VISIT_LANGUAGE_KEY)).toBeNull();
  });

  // bootstrap.ts is a classic script and cannot import the key.
  it('is read under the same key before the app starts', async () => {
    const bootstrap = await readFile('browser/classic-runtime/bootstrap.ts', 'utf8');
    expect(bootstrap).toContain(`sessionStorage.getItem('${VISIT_LANGUAGE_KEY}')`);
  });
});
