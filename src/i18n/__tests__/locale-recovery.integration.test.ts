/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ja from '../ja.ts';

const url = '/assets/locale-recovery-ja-12345678.json';
const body = () => ({ version: 1, locale: 'ja', dictionary: ja, pluralMessages: {} });
beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  document.body.replaceWith(document.createElement('body'));
  document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
  localStorage.setItem('musixquare-lang', 'ja');
  vi.stubGlobal('__MXQR_LOCALE_RECOVERY_URLS__', { ja: url });
  // Unlike a recoverable module mock, this models the document's permanently
  // rejected ESM URL. Only the independent data request can restore Japanese.
  vi.doMock('../ja.ts', () => {
    throw new Error('document module map failure');
  });
});
afterEach(() => {
  vi.doUnmock('../ja.ts');
  vi.unstubAllGlobals();
});

describe('locale recovery after a cached module failure', () => {
  it('opens in the saved language through one data fetch when its module fails', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => body() });
    vi.stubGlobal('fetch', fetch);
    const { initI18n, t } = await import('../index.ts');
    await initI18n();
    expect(t('setup.host_button')).toBe(ja['setup.host_button']);
    expect(document.documentElement.lang).toBe('ja');
    expect(fetch).toHaveBeenCalledExactlyOnceWith(url);
  });

  it.each([
    ['online', () => window.dispatchEvent(new Event('online'))],
    ['a visible page', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('recovers on %s and keeps later healthy events silent', async (_name, retry) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValue({ ok: true, json: async () => body() });
    vi.stubGlobal('fetch', fetch);
    const { initI18n, t } = await import('../index.ts');
    await initI18n();
    expect(document.documentElement.lang).toBe('en');
    expect(fetch).toHaveBeenCalledOnce();
    retry();
    await vi.waitFor(() => expect(t('setup.host_button')).toBe(ja['setup.host_button']));
    expect(document.documentElement.lang).toBe('ja');
    expect(fetch).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps data failures retryable and deduplicates concurrent user re-selections', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValue({ ok: true, json: async () => body() });
    vi.stubGlobal('fetch', fetch);
    const { initI18n, setLanguageMode, t } = await import('../index.ts');
    await initI18n();
    expect(fetch).toHaveBeenCalledOnce();
    expect(document.documentElement.lang).toBe('en');
    setLanguageMode('ja');
    setLanguageMode('ja');
    await vi.waitFor(() => expect(t('setup.host_button')).toBe(ja['setup.host_button']));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    { module: 'still has not come', arrives: false, requests: 1 },
    { module: 'has come meanwhile', arrives: true, requests: 0 },
  ])(
    'goes on without a module fetched ahead that hangs; picking it when it $module asks for the data $requests time(s)',
    async ({ arrives, requests }) => {
      let deliver!: () => void;
      vi.doMock('../ja.ts', async () => {
        await new Promise<void>((resolve) => {
          deliver = resolve;
        });
        return { default: ja, pluralMessages: {} };
      });
      const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => body() });
      vi.stubGlobal('fetch', fetch);
      localStorage.setItem('musixquare-lang', 'en');
      const { initI18n, fetchLanguageAhead, setLanguageMode, t } = await import('../index.ts');
      await initI18n();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const ahead = vi.fn();
        fetchLanguageAhead('ja').then(ahead, ahead);
        await vi.advanceTimersByTimeAsync(7_900);
        expect(ahead).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(100);
        expect(ahead).toHaveBeenCalledExactlyOnceWith(undefined);
        // Asked for ahead again, it keeps nobody waiting.
        await fetchLanguageAhead('ja');
      } finally {
        vi.useRealTimers();
      }
      if (arrives) {
        deliver();
        await vi.dynamicImportSettled();
      }
      expect(document.documentElement.lang).toBe('en');
      setLanguageMode('ja');
      await vi.waitFor(() => expect(document.documentElement.lang).toBe('ja'));
      expect(t('setup.host_button')).toBe(ja['setup.host_button']);
      expect(fetch).toHaveBeenCalledTimes(requests);
    },
  );

  it('does not let an old recovery response overwrite a newer language choice', async () => {
    let release!: (value: unknown) => void;
    const fetch = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetch);
    localStorage.setItem('musixquare-lang', 'en');
    const { initI18n, setLanguageMode, t } = await import('../index.ts');
    await initI18n();
    setLanguageMode('ja');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    setLanguageMode('en');
    release({ ok: true, json: async () => body() });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.documentElement.lang).toBe('en');
    expect(t('setup.host_button')).toBe('Create a Room');
    setLanguageMode('ja');
    await vi.waitFor(() => expect(document.documentElement.lang).toBe('ja'));
    expect(fetch).toHaveBeenCalledOnce();
  });
});
