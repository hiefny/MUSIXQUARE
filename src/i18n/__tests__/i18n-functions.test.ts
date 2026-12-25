/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { I18nKey } from '../index.ts';

// i18n/index.ts reads localStorage and navigator.languages at module scope.
// We test via dynamic import after setting up mocks.

interface LocalizedHeadFixture {
  readonly lang: string;
  readonly dir?: 'ltr' | 'rtl';
  readonly canonical: string;
  readonly title: string;
  readonly description?: string;
  readonly ogLocale?: string;
  readonly websiteSchema?: boolean;
}

function localizedHeadMarkup(fixture: LocalizedHeadFixture): string {
  const description = fixture.description ?? `${fixture.title} description`;
  const ogLocale = fixture.ogLocale ?? 'en_US';
  return `
    <title>${fixture.title}</title>
    <link rel="canonical" href="${fixture.canonical}">
    <meta name="description" content="${description}">
    <meta property="og:title" content="${fixture.title}">
    <meta property="og:description" content="${description} Open Graph">
    <meta property="og:url" content="${fixture.canonical}">
    <meta property="og:image" content="https://musixquare.com/og-image.png">
    <meta property="og:image:alt" content="${fixture.title} image">
    <meta property="og:locale" content="${ogLocale}">
    <meta property="og:locale:alternate" content="en_US">
    <meta name="twitter:title" content="${fixture.title}">
    <meta name="twitter:description" content="${description} Twitter">
    <meta name="twitter:image" content="https://musixquare.com/og-image.png">
    ${
      fixture.websiteSchema
        ? '<script type="application/ld+json" data-mxqr-website-schema>{"name":"MUSIXQUARE"}</script>'
        : ''
    }
  `;
}

function localizedDocument(fixture: LocalizedHeadFixture): string {
  return `<!doctype html><html lang="${fixture.lang}" dir="${fixture.dir ?? 'ltr'}"><head>${localizedHeadMarkup(fixture)}</head><body></body></html>`;
}

type AddedListener = [
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject | null,
  options: boolean | AddEventListenerOptions | undefined,
];

describe('i18n functions', () => {
  // Every row imports a fresh i18n module, and its initI18n() adds 'online',
  // 'visibilitychange' and 'languagechange' listeners to the one jsdom window
  // and document of this file. Left in place, a later row's 'online' event
  // also reaches an earlier row's module, which then retries its own font
  // runtime import through the later row's mock. Each row removes what it added.
  const addedListeners: AddedListener[] = [];

  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    for (const target of [window, document] as const) {
      const add = target.addEventListener.bind(target);
      vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
        addedListeners.push([target, type, listener, options]);
        add(type, listener, options);
      });
    }
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Not Found', { status: 404 }));
    window.history.replaceState(null, '', '/');
    localStorage.clear();
    sessionStorage.clear();
    document.head.innerHTML = localizedHeadMarkup({
      lang: 'en',
      canonical: 'https://musixquare.com/',
      title: 'MUSIXQUARE',
      websiteSchema: true,
    });
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('lang');
    document.documentElement.removeAttribute('dir');
  });

  afterEach(() => {
    for (const [target, type, listener, options] of addedListeners.splice(0)) {
      target.removeEventListener(type, listener, options);
    }
  });

  it('keeps About links on the displayed language across app language changes', async () => {
    localStorage.setItem('musixquare-lang', 'en');
    Object.defineProperty(navigator, 'languages', { value: ['ko-KR'], configurable: true });
    document.body.innerHTML = '<div data-i18n-html="legal.content_html"></div>';
    const { initI18n, setLanguageMode } = await import('../index.ts');
    await initI18n();
    const aboutLink = (): HTMLAnchorElement | null =>
      document.querySelector<HTMLAnchorElement>('a[href$="/about"]');

    expect(aboutLink()?.getAttribute('href')).toBe('/en/about');
    await setLanguageMode('ko');
    expect(aboutLink()?.getAttribute('href')).toBe('/ko/about');
    await setLanguageMode('en');
    expect(aboutLink()?.getAttribute('href')).toBe('/en/about');
    expect(window.location.pathname).toBe('/');
  });

  describe('t()', () => {
    it('returns Korean translation by default (system → ko)', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['ko-KR'],
        configurable: true,
      });
      Object.defineProperty(navigator, 'language', {
        value: 'ko-KR',
        configurable: true,
      });
      const { t, initI18n } = await import('../index.ts');
      await initI18n();
      const result = t('common.ok');
      expect(result).not.toBe('common.ok');
      expect(typeof result).toBe('string');
    });

    it('returns the key itself for missing translations', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['ko-KR'],
        configurable: true,
      });
      const { t, initI18n } = await import('../index.ts');
      await initI18n();
      expect(t('nonexistent.key.here' as I18nKey)).toBe('nonexistent.key.here');
    });

    it('interpolates {{param}} placeholders', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { t, initI18n } = await import('../index.ts');
      await initI18n();
      const result = t('test.{{name}}.greeting' as I18nKey, { name: 'World' });
      expect(result).toBe('test.World.greeting');
    });

    it('replaces multiple placeholders', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { t } = await import('../index.ts');
      const result = t('{{a}} and {{b}}' as I18nKey, { a: 'X', b: 'Y' });
      expect(result).toBe('X and Y');
    });

    it('handles numeric placeholder values', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { t } = await import('../index.ts');
      const result = t('count: {{n}}' as I18nKey, { n: 42 });
      expect(result).toBe('count: 42');
    });
  });

  describe('tHtml()', () => {
    it('escapes HTML special characters in params', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { tHtml } = await import('../index.ts');
      const result = tHtml('hello {{name}}' as I18nKey, {
        name: '<script>alert("xss")</script>',
      });
      expect(result).not.toContain('<script>');
      expect(result).toContain('&lt;script&gt;');
    });

    it('escapes ampersands', async () => {
      Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true });
      const { tHtml } = await import('../index.ts');
      const result = tHtml('{{val}}' as I18nKey, { val: 'A & B' });
      expect(result).toBe('A &amp; B');
    });

    it('escapes quotes', async () => {
      Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true });
      const { tHtml } = await import('../index.ts');
      const result = tHtml('{{val}}' as I18nKey, { val: 'say "hello"' });
      expect(result).toContain('&quot;');
    });

    it('escapes single quotes', async () => {
      Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true });
      const { tHtml } = await import('../index.ts');
      const result = tHtml('{{val}}' as I18nKey, { val: "it's" });
      expect(result).toContain('&#39;');
    });
  });

  describe('getResolvedLanguage()', () => {
    it('returns "ko" when system language is Korean', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['ko-KR', 'en-US'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('ko');
    });

    it('returns "en" when system language is English', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('en');
    });

    it('returns a supported non-English language when available', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['ja-JP'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('ja');
    });

    it('returns "en" for unsupported languages (fallback)', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['sw-KE'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('en');
    });

    it('returns "ru" when system language is Russian', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['ru-RU'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('ru');
    });

    it('maps traditional Chinese system locales', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['zh-TW'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('zh-hant');
    });
  });

  describe('setLanguageMode()', () => {
    it('persists language choice to localStorage', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { setLanguageMode, initI18n } = await import('../index.ts');
      await initI18n();
      setLanguageMode('ko');
      expect(localStorage.getItem('musixquare-lang')).toBe('ko');
    });

    it('sets lang attribute on html element', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { setLanguageMode, initI18n } = await import('../index.ts');
      await initI18n();
      setLanguageMode('ko');
      expect(document.documentElement.getAttribute('lang')).toBe('ko');
    });

    it('keeps the accessible app identity aligned when a locale changes in place', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      localStorage.setItem('musixquare-lang', 'en');
      document.body.innerHTML = `
        <h1 class="sr-only" data-i18n="app.search_title">MUSIXQUARE</h1>
        <p class="sr-only" data-i18n="app.search_description"></p>
      `;

      const { initI18n, setLanguageMode } = await import('../index.ts');
      const { default: ko } = await import('../ko.ts');
      await initI18n();
      setLanguageMode('ko');

      await vi.waitFor(() => {
        expect(document.querySelector('h1')?.textContent).toBe(ko['app.search_title']);
        expect(document.querySelector('p')?.textContent).toBe(ko['app.search_description']);
      });
      expect(document.querySelector('h1')?.hasAttribute('aria-hidden')).toBe(false);
      expect(document.querySelector('p')?.hasAttribute('aria-hidden')).toBe(false);
    });

    it('replaces a localized URL in place while preserving app history, query, and hash', async () => {
      const historyState = { guard: 'active-session' };
      window.history.replaceState(historyState, '', '/ko/?campaign=launch#player');
      document.head.innerHTML = localizedHeadMarkup({
        lang: 'ko',
        canonical: 'https://musixquare.com/ko/',
        title: 'MUSIXQUARE',
        ogLocale: 'ko_KR',
      });
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
      localStorage.setItem('musixquare-lang', 'en');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { setLanguageMode, initI18n, getResolvedLanguage } = await import('../index.ts');
      await initI18n();
      expect(localStorage.getItem('musixquare-lang')).toBe('en');

      const fetchHead = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          localizedDocument({
            lang: 'ja',
            canonical: 'https://musixquare.com/ja/',
            title: 'MUSIXQUARE',
            ogLocale: 'ja_JP',
          }),
          { status: 200, headers: { 'Content-Type': 'text/html' } },
        ),
      );
      const replaceState = vi.spyOn(window.history, 'replaceState');
      const historyLength = window.history.length;

      setLanguageMode('ja');

      expect(localStorage.getItem('musixquare-lang')).toBe('ja');
      await vi.waitFor(() => expect(window.location.pathname).toBe('/ja/'));
      expect(window.location.search).toBe('?campaign=launch');
      expect(window.location.hash).toBe('#player');
      expect(window.history.state).toEqual(historyState);
      expect(window.history.length).toBe(historyLength);
      expect(replaceState).toHaveBeenCalledWith(historyState, '', '/ja/?campaign=launch#player');

      const { default: ja } = await import('../ja.ts');
      await vi.waitFor(() => {
        expect(getResolvedLanguage()).toBe('ja');
        expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
        expect(document.title).toBe('MUSIXQUARE');
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
          'ja_JP',
        );
      });
      expect(fetchHead).toHaveBeenCalledWith(
        '/ja/',
        expect.objectContaining({ credentials: 'same-origin' }),
      );
      expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
        'https://musixquare.com/ja/',
      );
      expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
        'ja_JP',
      );
    });

    it('uses the explicit English entry while retaining the root English canonical and schema', async () => {
      window.history.replaceState(null, '', '/ko/?campaign=launch#player');
      document.head.innerHTML = localizedHeadMarkup({
        lang: 'ko',
        canonical: 'https://musixquare.com/ko/',
        title: 'MUSIXQUARE',
        ogLocale: 'ko_KR',
      });
      localStorage.setItem('musixquare-lang', 'ko');
      const fetchHead = vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
        Promise.resolve(
          String(input) === '/'
            ? new Response(
                localizedDocument({
                  lang: 'en',
                  canonical: 'https://musixquare.com/',
                  title: 'MUSIXQUARE',
                  websiteSchema: true,
                }),
                { status: 200 },
              )
            : new Response('Not Found', { status: 404 }),
        ),
      );

      const { initI18n, setLanguageMode } = await import('../index.ts');
      await initI18n();
      setLanguageMode('en');

      expect(localStorage.getItem('musixquare-lang')).toBe('en');
      await vi.waitFor(() => expect(window.location.pathname).toBe('/en/'));
      await vi.waitFor(() => {
        expect(document.title).toBe('MUSIXQUARE');
        expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
          'MUSIXQUARE description',
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content).toBe(
          'MUSIXQUARE',
        );
        expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
          'https://musixquare.com/',
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe(
          'https://musixquare.com/',
        );
        expect(document.querySelectorAll('[data-mxqr-website-schema]')).toHaveLength(1);
      });
      expect(fetchHead).toHaveBeenCalledWith(
        '/',
        expect.objectContaining({ credentials: 'same-origin' }),
      );
    });

    it.each(['throw', 'noop'] as const)(
      'falls back to a full-document request when history replacement %s',
      async (behavior) => {
        window.history.replaceState(null, '', '/ko/?campaign=launch#player');
        localStorage.setItem('musixquare-lang', 'ko');
        const { getResolvedLanguage, initI18n, setLanguageMode } = await import('../index.ts');
        await initI18n();

        const navigationRequests: string[] = [];
        window.addEventListener(
          'mxqr:locale-navigation-request',
          (event) => {
            navigationRequests.push((event as CustomEvent<{ href: string }>).detail.href);
            event.preventDefault();
          },
          { once: true },
        );
        vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
          if (behavior === 'throw') throw new DOMException('History unavailable', 'SecurityError');
        });
        const fetchHead = vi.spyOn(globalThis, 'fetch');

        setLanguageMode('ja');

        await vi.waitFor(() => {
          expect(navigationRequests).toEqual(['/ja/?campaign=launch#player']);
        });
        expect(window.location.pathname).toBe('/ko/');
        expect(getResolvedLanguage()).toBe('ko');
        expect(fetchHead).not.toHaveBeenCalled();
      },
    );

    it.each(['/', '/index.html'])(
      'keeps %s and its English head while changing the visible language',
      async (rootPath) => {
        const historyState = { guard: 'root-app-session' };
        window.history.replaceState(historyState, '', `${rootPath}?source=homepage#player`);
        Object.defineProperty(navigator, 'languages', {
          value: ['en-US'],
          configurable: true,
        });
        const navigationRequest = vi.fn((event: Event) => event.preventDefault());
        window.addEventListener('mxqr:locale-navigation-request', navigationRequest);
        const rootI18n = await import('../index.ts');
        await rootI18n.initI18n();
        document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
        const button = document.querySelector('button');
        const headMarkup = document.head.innerHTML;
        const fetchHead = vi.spyOn(globalThis, 'fetch');
        const replaceState = vi.spyOn(window.history, 'replaceState');
        const historyLength = window.history.length;

        rootI18n.setLanguageMode('ko');

        expect(window.location.pathname).toBe(rootPath);
        expect(window.location.search).toBe('?source=homepage');
        expect(window.location.hash).toBe('#player');
        expect(window.history.state).toEqual(historyState);
        expect(window.history.length).toBe(historyLength);
        expect(replaceState).not.toHaveBeenCalled();
        const { default: ko } = await import('../ko.ts');
        await vi.waitFor(() => {
          expect(rootI18n.getResolvedLanguage()).toBe('ko');
          expect(document.querySelector('button')?.textContent).toBe(ko['setup.host_button']);
          expect(document.documentElement.lang).toBe('ko');
        });
        expect(document.querySelector('button')).toBe(button);
        expect(localStorage.getItem('musixquare-lang')).toBe('ko');
        expect(document.head.innerHTML).toBe(headMarkup);
        expect(document.querySelector('[data-mxqr-website-schema]')).not.toBeNull();
        expect(fetchHead).not.toHaveBeenCalled();
        expect(navigationRequest).not.toHaveBeenCalled();
        window.removeEventListener('mxqr:locale-navigation-request', navigationRequest);
      },
    );

    it.each(['throw', 'noop'] as const)(
      'changes root UI language without navigation when history replacement would %s',
      async (behavior) => {
        window.history.replaceState(null, '', '/?campaign=launch#player');
        Object.defineProperty(navigator, 'languages', {
          value: ['en-US'],
          configurable: true,
        });
        const { getResolvedLanguage, initI18n, setLanguageMode } = await import('../index.ts');
        await initI18n();

        const navigationRequest = vi.fn((event: Event) => event.preventDefault());
        window.addEventListener('mxqr:locale-navigation-request', navigationRequest);
        const replaceState = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
          if (behavior === 'throw') throw new DOMException('History unavailable', 'SecurityError');
        });
        const fetchHead = vi.spyOn(globalThis, 'fetch');

        setLanguageMode('ko');

        await vi.waitFor(() => {
          expect(getResolvedLanguage()).toBe('ko');
          expect(document.documentElement.lang).toBe('ko');
        });
        expect(window.location.pathname).toBe('/');
        expect(window.location.search).toBe('?campaign=launch');
        expect(window.location.hash).toBe('#player');
        expect(replaceState).not.toHaveBeenCalled();
        expect(navigationRequest).not.toHaveBeenCalled();
        expect(fetchHead).not.toHaveBeenCalled();
        window.removeEventListener('mxqr:locale-navigation-request', navigationRequest);
      },
    );

    it('keeps a six-digit room URL outside locale ownership', async () => {
      window.history.replaceState(null, '', '/123456?source=invite#queue');
      localStorage.setItem('musixquare-lang', 'en');
      const navigationRequest = vi.fn((event: Event) => event.preventDefault());
      window.addEventListener('mxqr:locale-navigation-request', navigationRequest);
      const roomI18n = await import('../index.ts');
      await roomI18n.initI18n();
      roomI18n.setLanguageMode('ko');

      expect(window.location.pathname).toBe('/123456');
      expect(window.location.search).toBe('?source=invite');
      expect(window.location.hash).toBe('#queue');
      expect(roomI18n.getResolvedLanguage()).toBe('ko');
      expect(navigationRequest).not.toHaveBeenCalled();
      window.removeEventListener('mxqr:locale-navigation-request', navigationRequest);
    });

    it.each([
      {
        code: 'en' as const,
        targetPath: '/',
        fetchPath: '/',
        canonical: 'https://musixquare.com/',
        title: 'MUSIXQUARE',
        lang: 'en',
        websiteSchema: true,
      },
      ...['/', '/index.html'].map((targetPath) => ({
        code: 'ko' as const,
        targetPath,
        fetchPath: '/',
        canonical: 'https://musixquare.com/',
        title: 'MUSIXQUARE',
        lang: 'en',
        websiteSchema: true,
      })),
      {
        code: 'ko' as const,
        targetPath: '/ko/',
        fetchPath: '/ko/',
        canonical: 'https://musixquare.com/ko/',
        title: 'MUSIXQUARE',
        lang: 'ko',
        websiteSchema: false,
      },
    ])(
      'restores $targetPath metadata with $code UI after a joined room URL is cleaned in place',
      async ({ code, targetPath, fetchPath, canonical, title, lang, websiteSchema }) => {
        window.history.replaceState(null, '', '/123456?source=invite#queue');
        document.head.innerHTML = localizedHeadMarkup({
          lang: 'en',
          canonical: 'https://musixquare.com/123456',
          title: 'MUSIXQUARE',
        });
        document.querySelector<HTMLMetaElement>('meta[property="og:title"]')!.content =
          'Session 123456 · MUSIXQUARE';
        document.querySelector<HTMLMetaElement>('meta[name="description"]')!.content =
          'Join session 123456 on MUSIXQUARE.';
        document.querySelector<HTMLMetaElement>('meta[property="og:description"]')!.content =
          'Join session 123456 on MUSIXQUARE.';
        document.querySelector<HTMLMetaElement>('meta[property="og:image"]')!.content =
          'https://musixquare.com/og-invite.png';
        document.querySelector<HTMLMetaElement>('meta[property="og:image:alt"]')!.content =
          'MUSIXQUARE · Session 123456';
        document.querySelector<HTMLMetaElement>('meta[name="twitter:title"]')!.content =
          'Session 123456 · MUSIXQUARE';
        document.querySelector<HTMLMetaElement>('meta[name="twitter:description"]')!.content =
          'Join session 123456 on MUSIXQUARE.';
        document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]')!.content =
          'https://musixquare.com/og-invite.png';
        localStorage.setItem('musixquare-lang', code);
        document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
        Object.defineProperty(navigator, 'languages', {
          value: ['en-US'],
          configurable: true,
        });
        const { getResolvedLanguage, initI18n, synchronizeCurrentLocalizedAppHead } =
          await import('../index.ts');
        await initI18n();
        expect(getResolvedLanguage()).toBe(code);
        const visibleContent = document.body.innerHTML;
        const historyState = { guard: 'joined-session', roomId: '123456' };

        vi.mocked(fetch).mockResolvedValue(
          new Response(
            localizedDocument({
              lang,
              canonical,
              title,
              websiteSchema,
              ogLocale: lang === 'ko' ? 'ko_KR' : 'en_US',
            }),
            { status: 200, headers: { 'Content-Type': 'text/html' } },
          ),
        );
        window.history.replaceState(historyState, '', `${targetPath}?source=invite#queue`);
        const historyLength = window.history.length;

        synchronizeCurrentLocalizedAppHead();

        expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
          canonical,
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe(
          canonical,
        );
        await vi.waitFor(() => {
          expect(document.title).toBe(title);
          expect(
            document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content,
          ).toBe(title);
          expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
            `${title} description`,
          );
          expect(
            document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content,
          ).toBe('https://musixquare.com/og-image.png');
          expect(
            document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]')?.content,
          ).toBe('https://musixquare.com/og-image.png');
          expect(
            document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content,
          ).toBe(lang === 'ko' ? 'ko_KR' : 'en_US');
          expect(document.querySelector('[data-mxqr-website-schema]') !== null).toBe(websiteSchema);
        });
        expect(getResolvedLanguage()).toBe(code);
        expect(document.documentElement.lang).toBe(code);
        expect(document.body.innerHTML).toBe(visibleContent);
        expect(window.location.pathname).toBe(targetPath);
        expect(window.location.search).toBe('?source=invite');
        expect(window.location.hash).toBe('#queue');
        expect(window.history.state).toEqual(historyState);
        expect(window.history.length).toBe(historyLength);
        expect(fetch).toHaveBeenCalledWith(
          fetchPath,
          expect.objectContaining({ credentials: 'same-origin' }),
        );
      },
    );

    it('treats the English app alias as URL-owned when selecting another locale', async () => {
      window.history.replaceState(null, '', '/en/?campaign=launch#player');
      localStorage.setItem('musixquare-lang', 'ja');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          localizedDocument({
            lang: 'ko',
            canonical: 'https://musixquare.com/ko/',
            title: 'MUSIXQUARE',
            ogLocale: 'ko_KR',
          }),
          { status: 200 },
        ),
      );

      const { getResolvedLanguage, initI18n, setLanguageMode } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('en');
      expect(localStorage.getItem('musixquare-lang')).toBe('ja');

      setLanguageMode('ko');

      expect(localStorage.getItem('musixquare-lang')).toBe('ko');
      await vi.waitFor(() => expect(window.location.pathname).toBe('/ko/'));
      await vi.waitFor(() => {
        expect(getResolvedLanguage()).toBe('ko');
        expect(document.title).toBe('MUSIXQUARE');
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
          'ko_KR',
        );
      });
    });

    it.each([
      { laterPath: '/', expectedCanonical: 'https://musixquare.com/', expectedOgLocale: 'en_US' },
      {
        laterPath: '/en/',
        expectedCanonical: 'https://musixquare.com/ja/',
        expectedOgLocale: 'ja_JP',
      },
    ])(
      'keeps delayed root recovery consistent after a Japanese selection on $laterPath',
      async ({ laterPath, expectedCanonical, expectedOgLocale }) => {
        window.history.replaceState(null, '', '/123456?source=invite#queue');
        document.head.innerHTML = localizedHeadMarkup({
          lang: 'en',
          canonical: 'https://musixquare.com/123456',
          title: 'MUSIXQUARE',
          description: 'Join session 123456 on MUSIXQUARE.',
        });
        document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
        localStorage.setItem('musixquare-lang', 'ko');
        const englishRequest: { resolve?: (response: Response) => void } = {};
        vi.mocked(fetch).mockImplementation((input) => {
          if (String(input) === '/') {
            return new Promise<Response>((resolve) => {
              englishRequest.resolve = resolve;
            });
          }
          return Promise.resolve(
            new Response(
              localizedDocument({
                lang: 'ja',
                canonical: 'https://musixquare.com/ja/',
                title: 'MUSIXQUARE',
                description: 'Japanese app description',
                ogLocale: 'ja_JP',
              }),
              { status: 200 },
            ),
          );
        });
        const {
          getResolvedLanguage,
          initI18n,
          setLanguageMode,
          synchronizeCurrentLocalizedAppHead,
        } = await import('../index.ts');
        await initI18n();
        const historyState = { guard: 'joined-session', roomId: '123456' };
        window.history.replaceState(historyState, '', '/?source=invite#queue');
        synchronizeCurrentLocalizedAppHead();
        await vi.waitFor(() => expect(englishRequest.resolve).toBeTypeOf('function'));

        if (laterPath !== '/') {
          window.history.replaceState(historyState, '', `${laterPath}?source=invite#queue`);
        }
        const historyLength = window.history.length;
        setLanguageMode('ja');
        const { default: ja } = await import('../ja.ts');
        await vi.waitFor(() => {
          expect(getResolvedLanguage()).toBe('ja');
          expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
          if (laterPath !== '/') {
            expect(
              document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content,
            ).toBe('ja_JP');
          }
        });

        const releaseEnglish = englishRequest.resolve;
        if (typeof releaseEnglish !== 'function')
          throw new Error('Root head request was not captured');
        releaseEnglish(
          new Response(
            localizedDocument({
              lang: 'en',
              canonical: 'https://musixquare.com/',
              title: 'MUSIXQUARE',
              description: 'English app description',
              websiteSchema: true,
            }),
            { status: 200 },
          ),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));

        await vi.waitFor(() => {
          expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
            laterPath === '/' ? 'English app description' : 'Japanese app description',
          );
        });
        expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
          expectedCanonical,
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe(
          expectedCanonical,
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
          expectedOgLocale,
        );
        expect(document.querySelector('[data-mxqr-website-schema]') !== null).toBe(
          laterPath === '/',
        );
        expect(getResolvedLanguage()).toBe('ja');
        expect(document.documentElement.lang).toBe('ja');
        expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
        expect(localStorage.getItem('musixquare-lang')).toBe('ja');
        expect(window.location.pathname).toBe(laterPath === '/' ? '/' : '/ja/');
        expect(window.location.search).toBe('?source=invite');
        expect(window.location.hash).toBe('#queue');
        expect(window.history.state).toEqual(historyState);
        expect(window.history.length).toBe(historyLength);
        expect(fetch).toHaveBeenCalledTimes(laterPath === '/' ? 1 : 2);
      },
    );

    it('keeps the translated app and target URL when background head synchronization fails', async () => {
      window.history.replaceState(null, '', '/ko/?campaign=offline#player');
      document.head.innerHTML = localizedHeadMarkup({
        lang: 'ko',
        canonical: 'https://musixquare.com/ko/',
        title: 'MUSIXQUARE',
        ogLocale: 'ko_KR',
      });
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
      localStorage.setItem('musixquare-lang', 'ko');
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));

      const { getResolvedLanguage, initI18n, setLanguageMode } = await import('../index.ts');
      const { default: ja } = await import('../ja.ts');
      await initI18n();
      setLanguageMode('ja');

      await vi.waitFor(() => {
        expect(getResolvedLanguage()).toBe('ja');
        expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
      });
      expect(window.location.href).toContain('/ja/?campaign=offline#player');
      expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
        'https://musixquare.com/ja/',
      );
      expect(document.title).toBe('MUSIXQUARE');
    });

    it('ignores a stale localized head response after a faster later selection', async () => {
      window.history.replaceState(null, '', '/ko/');
      document.head.innerHTML = localizedHeadMarkup({
        lang: 'ko',
        canonical: 'https://musixquare.com/ko/',
        title: 'MUSIXQUARE',
        ogLocale: 'ko_KR',
      });
      localStorage.setItem('musixquare-lang', 'ko');

      const arabicRequest: { resolve?: (response: Response) => void } = {};
      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        if (String(input) === '/ar/') {
          return new Promise<Response>((resolve) => {
            arabicRequest.resolve = resolve;
          });
        }
        return Promise.resolve(
          new Response(
            localizedDocument({
              lang: 'ja',
              canonical: 'https://musixquare.com/ja/',
              title: 'MUSIXQUARE',
              ogLocale: 'ja_JP',
            }),
            { status: 200 },
          ),
        );
      });

      const { getResolvedLanguage, initI18n, setLanguageMode } = await import('../index.ts');
      await initI18n();
      setLanguageMode('ar');
      await vi.waitFor(() => expect(arabicRequest.resolve).toBeTypeOf('function'));

      setLanguageMode('ja');
      await vi.waitFor(() => {
        expect(getResolvedLanguage()).toBe('ja');
        expect(document.title).toBe('MUSIXQUARE');
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
          'ja_JP',
        );
      });

      const releaseArabic = arabicRequest.resolve;
      if (typeof releaseArabic !== 'function') {
        throw new Error('Arabic head request was not captured');
      }
      releaseArabic(
        new Response(
          localizedDocument({
            lang: 'ar',
            dir: 'rtl',
            canonical: 'https://musixquare.com/ar/',
            title: 'MUSIXQUARE',
            ogLocale: 'ar_AR',
          }),
          { status: 200 },
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(window.location.pathname).toBe('/ja/');
      expect(document.title).toBe('MUSIXQUARE');
      expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
        'ja_JP',
      );
    });

    it('re-projects a live YouTube iframe accessibility title without component listeners', async () => {
      localStorage.setItem('musixquare-lang', 'en');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      document.body.innerHTML =
        '<iframe id="youtube-frame" data-i18n-title="common.youtube_video"></iframe>';

      const { setLanguageMode, initI18n } = await import('../index.ts');
      const { default: en } = await vi.importActual<typeof import('../en.ts')>('../en.ts');
      const { default: ko } = await vi.importActual<typeof import('../ko.ts')>('../ko.ts');
      await initI18n();

      const iframe = document.querySelector<HTMLIFrameElement>('#youtube-frame');
      expect(iframe?.title).toBe(en['common.youtube_video']);

      setLanguageMode('ko');
      await vi.waitFor(() => {
        expect(iframe?.title).toBe(ko['common.youtube_video']);
      });
    });

    it('falls back to system mode for invalid mode', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { setLanguageMode, initI18n } = await import('../index.ts');
      await initI18n();
      setLanguageMode('invalid');
      expect(localStorage.getItem('musixquare-lang')).toBe('system');
    });

    it('persists system mode while resolving to the browser language', async () => {
      Object.defineProperty(navigator, 'languages', {
        value: ['ja-JP'],
        configurable: true,
      });
      const { getLanguageMode, getResolvedLanguage, setLanguageMode, initI18n } =
        await import('../index.ts');
      await initI18n();
      setLanguageMode('system');
      expect(localStorage.getItem('musixquare-lang')).toBe('system');
      expect(getLanguageMode()).toBe('system');
      expect(getResolvedLanguage()).toBe('ja');
    });

    it('keeps the language mode buttons visually and semantically aligned', async () => {
      localStorage.setItem('musixquare-lang', 'en');
      document.body.innerHTML = `
        <div id="grid-lang">
          <button class="ch-opt" data-lang-action="select" aria-pressed="false"></button>
          <button class="ch-opt" data-lang-action="system" aria-pressed="false"></button>
        </div>
      `;
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { setLanguageMode, initI18n } = await import('../index.ts');
      await initI18n();

      const select = document.querySelector<HTMLElement>('[data-lang-action="select"]');
      const system = document.querySelector<HTMLElement>('[data-lang-action="system"]');
      expect(select?.classList.contains('active')).toBe(true);
      expect(select?.getAttribute('aria-pressed')).toBe('true');
      expect(system?.classList.contains('active')).toBe(false);
      expect(system?.getAttribute('aria-pressed')).toBe('false');

      setLanguageMode('system');

      expect(select?.classList.contains('active')).toBe(false);
      expect(select?.getAttribute('aria-pressed')).toBe('false');
      expect(system?.classList.contains('active')).toBe(true);
      expect(system?.getAttribute('aria-pressed')).toBe('true');
    });
  });

  describe('initI18n()', () => {
    it.each(['/', '/index.html'])(
      'keeps %s and its English head when starting with a saved non-English preference',
      async (rootPath) => {
        const historyState = { guard: 'startup-session' };
        window.history.replaceState(historyState, '', `${rootPath}?campaign=returning#player`);
        localStorage.setItem('musixquare-lang', 'ja');
        document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
        Object.defineProperty(navigator, 'languages', {
          value: ['en-US'],
          configurable: true,
        });
        const historyLength = window.history.length;
        const replaceState = vi.spyOn(window.history, 'replaceState');
        const { getResolvedLanguage, initI18n } = await import('../index.ts');

        await initI18n();

        expect(getResolvedLanguage()).toBe('ja');
        const { default: ja } = await import('../ja.ts');
        expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
        expect(document.documentElement.lang).toBe('ja');
        expect(localStorage.getItem('musixquare-lang')).toBe('ja');
        expect(window.location.pathname).toBe(rootPath);
        expect(window.location.search).toBe('?campaign=returning');
        expect(window.location.hash).toBe('#player');
        expect(window.history.state).toEqual(historyState);
        expect(window.history.length).toBe(historyLength);
        expect(replaceState).not.toHaveBeenCalled();
        expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
          'https://musixquare.com/',
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe(
          'https://musixquare.com/',
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
          'en_US',
        );
        expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
          'MUSIXQUARE description',
        );
        expect(document.querySelector('[data-mxqr-website-schema]')).not.toBeNull();
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it('keeps the English root canonical and skips localized head loading', async () => {
      window.history.replaceState(null, '', '/?campaign=english#player');
      localStorage.setItem('musixquare-lang', 'en');
      Object.defineProperty(navigator, 'languages', {
        value: ['ko-KR'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');

      await initI18n();

      expect(getResolvedLanguage()).toBe('en');
      expect(window.location.pathname).toBe('/');
      expect(window.location.search).toBe('?campaign=english');
      expect(window.location.hash).toBe('#player');
      expect(fetch).not.toHaveBeenCalled();
    });

    it('reads saved language from localStorage', async () => {
      localStorage.setItem('musixquare-lang', 'en');
      Object.defineProperty(navigator, 'languages', {
        value: ['ko-KR'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');
      await initI18n();
      expect(getResolvedLanguage()).toBe('en');
    });

    it.each([
      { rootPath: '/', savedPreference: null },
      { rootPath: '/index.html', savedPreference: null },
      { rootPath: '/', savedPreference: 'system' },
      { rootPath: '/index.html', savedPreference: 'system' },
    ])(
      'keeps $rootPath while resolving the $savedPreference system preference',
      async ({ rootPath, savedPreference }) => {
        window.history.replaceState(null, '', rootPath);
        if (savedPreference !== null) localStorage.setItem('musixquare-lang', savedPreference);
        Object.defineProperty(navigator, 'languages', {
          value: ['ko-KR'],
          configurable: true,
        });
        const { getLanguageMode, getResolvedLanguage, initI18n } = await import('../index.ts');
        await initI18n();
        expect(getLanguageMode()).toBe('system');
        expect(getResolvedLanguage()).toBe('ko');
        expect(document.documentElement.lang).toBe('ko');
        expect(window.location.pathname).toBe(rootPath);
        expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
          'https://musixquare.com/',
        );
        expect(document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content).toBe(
          'en_US',
        );
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it.each(['system', 'ko', 'en'])(
      'lets a non-English pathname control this document without replacing the saved %s preference',
      async (savedPreference) => {
        window.history.replaceState(null, '', '/ja/');
        localStorage.setItem('musixquare-lang', savedPreference);
        Object.defineProperty(navigator, 'languages', {
          value: ['en-US'],
          configurable: true,
        });
        const { getLanguageMode, getResolvedLanguage, initI18n } = await import('../index.ts');

        await initI18n();

        expect(getLanguageMode()).toBe('ja');
        expect(getResolvedLanguage()).toBe('ja');
        expect(localStorage.getItem('musixquare-lang')).toBe(savedPreference);
      },
    );

    it('keeps System selected when the address and the device agree on the language', async () => {
      window.history.replaceState(null, '', '/ja/');
      localStorage.setItem('musixquare-lang', 'system');
      Object.defineProperty(navigator, 'languages', { value: ['ja-JP'], configurable: true });
      const { getLanguageMode, getResolvedLanguage, initI18n } = await import('../index.ts');

      await initI18n();

      expect(getLanguageMode()).toBe('system');
      expect(getResolvedLanguage()).toBe('ja');
    });

    it('shows the language carried from a localized visit once and never saves it', async () => {
      localStorage.setItem('musixquare-lang', 'ko');
      sessionStorage.setItem('mxqr-visit-language', 'ja');
      const { getLanguageMode, getResolvedLanguage, initI18n } = await import('../index.ts');

      await initI18n();

      expect(getResolvedLanguage()).toBe('ja');
      expect(getLanguageMode()).toBe('ja');
      expect(localStorage.getItem('musixquare-lang')).toBe('ko');
      expect(sessionStorage.getItem('mxqr-visit-language')).toBeNull();
    });

    it('gives an older history entry the chosen language when Back returns to it', async () => {
      window.history.replaceState(null, '', '/ja/');
      const { initI18n, setLanguageMode } = await import('../index.ts');
      await initI18n();
      setLanguageMode('ko');
      expect(window.location.pathname).toBe('/ko/');

      window.history.replaceState({ guard: 1 }, '', '/ja/');
      window.dispatchEvent(new PopStateEvent('popstate', { state: { guard: 1 } }));

      expect(window.location.pathname).toBe('/ko/');
      expect(window.history.state).toEqual({ guard: 1 });
    });

    it.each(['system', 'ja'])(
      'lets the English alias control this document without replacing the saved %s preference',
      async (savedPreference) => {
        window.history.replaceState(null, '', '/en/');
        localStorage.setItem('musixquare-lang', savedPreference);
        Object.defineProperty(navigator, 'languages', {
          value: ['ko-KR'],
          configurable: true,
        });
        const { getLanguageMode, getResolvedLanguage, initI18n } = await import('../index.ts');

        await initI18n();

        expect(getLanguageMode()).toBe('en');
        expect(getResolvedLanguage()).toBe('en');
        expect(localStorage.getItem('musixquare-lang')).toBe(savedPreference);
      },
    );

    it('keeps a six-digit room pathname outside locale ownership', async () => {
      window.history.replaceState(null, '', '/123456');
      localStorage.setItem('musixquare-lang', 'ko');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      const { getResolvedLanguage, initI18n } = await import('../index.ts');

      await initI18n();

      expect(getResolvedLanguage()).toBe('ko');
      expect(window.location.pathname).toBe('/123456');
    });

    it('loads a saved lazy language before resolving initial DOM translation', async () => {
      localStorage.setItem('musixquare-lang', 'ja');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';

      const { initI18n, t } = await import('../index.ts');
      await initI18n();
      const { default: ja } = await import('../ja.ts');

      expect(t('setup.host_button')).toBe(ja['setup.host_button']);
      expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
    });
  });

  describe('optional font runtime failure', () => {
    afterEach(() => {
      vi.doUnmock('../locale-fonts.ts');
    });

    it.each(['runtime', 'stylesheet'] as const)(
      'does not wait for a stalled optional font %s during startup or later language selection',
      async (boundary) => {
        localStorage.setItem('musixquare-lang', 'ja');
        document.body.innerHTML = '<button data-i18n="setup.host_button">Previous copy</button>';
        let release!: () => void;
        const pendingFont = new Promise<void>((resolve) => {
          release = resolve;
        });
        const loadLanguageFonts = vi.fn(() =>
          boundary === 'stylesheet' ? pendingFont : Promise.resolve(),
        );
        vi.doMock('../locale-fonts.ts', async () => {
          if (boundary === 'runtime') await pendingFont;
          return { default: { loadLanguageFonts } };
        });
        const { initI18n, setLanguageMode } = await import('../index.ts');
        const { default: ja } = await vi.importActual<typeof import('../ja.ts')>('../ja.ts');
        const { default: ko } = await vi.importActual<typeof import('../ko.ts')>('../ko.ts');
        let initialized = false;
        const initialization = initI18n().then(() => {
          initialized = true;
        });
        try {
          await vi.waitFor(() => {
            expect(initialized).toBe(true);
            expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
          });
          setLanguageMode('ko');
          await vi.waitFor(() =>
            expect(document.querySelector('button')?.textContent).toBe(ko['setup.host_button']),
          );
          setLanguageMode('ja');
          await vi.waitFor(() =>
            expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']),
          );
          setLanguageMode('ko');
          release();
          await vi.waitFor(() => {
            expect(loadLanguageFonts).toHaveBeenCalled();
            expect(document.querySelector('button')?.textContent).toBe(ko['setup.host_button']);
            expect(document.documentElement.lang).toBe('ko');
          });
        } finally {
          release();
          await initialization;
        }
      },
    );

    it('runs font phase A for every language, the Korean and English UIs included', async () => {
      localStorage.setItem('musixquare-lang', 'en');
      const loadLanguageFonts = vi.fn((_code: string) => Promise.resolve());
      vi.doMock('../locale-fonts.ts', () => ({ default: { loadLanguageFonts } }));
      const { initI18n, setLanguageMode } = await import('../index.ts');

      await initI18n();
      await vi.waitFor(() => expect(loadLanguageFonts).toHaveBeenLastCalledWith('en'));
      for (const code of ['ko', 'fr', 'ru', 'ja', 'ar'] as const) {
        setLanguageMode(code);
        await vi.waitFor(() => expect(loadLanguageFonts).toHaveBeenLastCalledWith(code));
      }

      expect(loadLanguageFonts.mock.calls.map(([code]) => code)).toEqual([
        'en',
        'ko',
        'fr',
        'ru',
        'ja',
        'ar',
      ]);
    });

    // The font runtime is a lazy chunk. A failed import (a changed chunk name
    // after an update, offline or a half-open radio) would otherwise leave the
    // page in device fonts for the rest of the session: its own 'online' and
    // retry listeners live in the module that failed to load.
    it.each(['online', 'visible'] as const)(
      'imports the font runtime again on %s after its chunk failed, without reloading the dictionary',
      async (trigger) => {
        localStorage.setItem('musixquare-lang', 'ko');
        let failImport = true;
        const loadLanguageFonts = vi.fn((_code: string) => Promise.resolve());
        vi.doMock('../locale-fonts.ts', () => {
          if (failImport) throw new Error('simulated font runtime chunk failure');
          return { default: { loadLanguageFonts } };
        });
        const { initI18n } = await import('../index.ts');
        const { bus } = await import('../../core/events.ts');
        const changed = vi.fn();
        const off = bus.on('i18n:changed', changed);
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible',
        });
        try {
          await initI18n();
          await vi.waitFor(() => expect(changed).toHaveBeenCalledWith('ko'));
          await new Promise((resolve) => setTimeout(resolve, 0));
          changed.mockClear();
          expect(loadLanguageFonts).not.toHaveBeenCalled();

          failImport = false;
          if (trigger === 'online') window.dispatchEvent(new Event('online'));
          else document.dispatchEvent(new Event('visibilitychange'));

          await vi.waitFor(() => expect(loadLanguageFonts).toHaveBeenCalledExactlyOnceWith('ko'));
          expect(changed).not.toHaveBeenCalled();

          // Once loaded, later events leave the runtime to its own retries.
          window.dispatchEvent(new Event('online'));
          document.dispatchEvent(new Event('visibilitychange'));
          await new Promise((resolve) => setTimeout(resolve, 0));
          expect(loadLanguageFonts).toHaveBeenCalledOnce();
        } finally {
          off();
          Reflect.deleteProperty(document, 'visibilityState');
        }
      },
    );

    it.each(['startup', 'selection'] as const)(
      'still translates the DOM and publishes the locale after a font runtime chunk failure at %s',
      async (boundary) => {
        localStorage.setItem('musixquare-lang', boundary === 'startup' ? 'ja' : 'en');
        document.body.innerHTML = '<button data-i18n="setup.host_button">Previous copy</button>';
        vi.doMock('../locale-fonts.ts', () => {
          throw new Error('simulated font runtime chunk 404');
        });

        const { initI18n, setLanguageMode, getResolvedLanguage, t } = await import('../index.ts');
        const { bus } = await import('../../core/events.ts');
        const { default: ja } = await vi.importActual<typeof import('../ja.ts')>('../ja.ts');
        const changed = vi.fn();
        const off = bus.on('i18n:changed', changed);
        try {
          await initI18n();
          if (boundary === 'selection') setLanguageMode('ja');
          await vi.waitFor(() => {
            expect(changed).toHaveBeenCalledWith('ja');
            expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
          });
          expect(getResolvedLanguage()).toBe('ja');
          expect(t('setup.host_button')).toBe(ja['setup.host_button']);
          expect(document.documentElement.lang).toBe('ja');
        } finally {
          off();
        }
      },
    );
  });

  describe('lazy locale chunk failure (no negative cache)', () => {
    afterEach(() => {
      vi.doUnmock('../ja.ts');
      vi.doUnmock('../ru.ts');
    });

    it.each([
      ['ja', 1, '1 Connected Device', '1台の接続中デバイス'],
      ['ru', 21, '21 Connected Devices', 'Подключено 21 устройство'],
    ] as const)(
      'uses English plural rules in the live device titles while %s is unavailable',
      async (language, count, fallbackTitle, restoredTitle) => {
        localStorage.setItem('musixquare-lang', language);
        let failLocale = true;
        const loadLocale = async (importOriginal: () => Promise<unknown>) => {
          if (failLocale) throw new Error('simulated lazy chunk 404');
          return importOriginal();
        };
        if (language === 'ja') vi.doMock('../ja.ts', loadLocale);
        else vi.doMock('../ru.ts', loadLocale);
        document.body.innerHTML =
          '<div id="connect-device-title"></div><div id="desktop-device-title"></div>';

        const { initI18n, setLanguageMode, getResolvedLanguage } = await import('../index.ts');
        const { initConnect } = await import('../../ui/connect.ts');
        const { bus } = await import('../../core/events.ts');
        await initI18n();
        initConnect();
        // The public projection consumed by both Connect panels, including
        // the host at index zero, comes from the normal device-list event.
        bus.emit(
          'network:device-list-update',
          Array.from({ length: count }, (_, index) => ({
            id: `device-${index}`,
            label: `Device ${index}`,
            isOp: index === 0,
            isHost: index === 0,
            status: 'connected',
          })),
        );

        expect(getResolvedLanguage()).toBe(language);
        expect(document.documentElement.lang).toBe('en');
        for (const id of ['connect-device-title', 'desktop-device-title']) {
          expect(document.getElementById(id)?.textContent).toBe(fallbackTitle);
        }

        failLocale = false;
        setLanguageMode(language);
        await vi.waitFor(() => {
          for (const id of ['connect-device-title', 'desktop-device-title']) {
            expect(document.getElementById(id)?.textContent).toBe(restoredTitle);
          }
        });
        expect(document.documentElement.lang).toBe(language);
      },
    );

    it('falls back to English on a failed lazy chunk and genuinely retries on re-select', async () => {
      localStorage.setItem('musixquare-lang', 'ja');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';

      let failJaImport = true;
      vi.doMock('../ja.ts', async (importOriginal) => {
        if (failJaImport) throw new Error('simulated lazy chunk 404');
        return await importOriginal();
      });

      const { initI18n, setLanguageMode, getResolvedLanguage, t } = await import('../index.ts');
      const { default: en } = await vi.importActual<typeof import('../en.ts')>('../en.ts');
      const { default: ja } = await vi.importActual<typeof import('../ja.ts')>('../ja.ts');

      await initI18n();

      // Failure frame: read-time fallback renders English while the resolved
      // language remains the requested one (graceful, non-throwing startup).
      expect(t('setup.host_button')).toBe(en['setup.host_button']);
      expect(document.querySelector('button')?.textContent).toBe(en['setup.host_button']);
      expect(getResolvedLanguage()).toBe('ja');
      expect(document.documentElement.getAttribute('lang')).toBe('en');

      // A failed locale must remain absent from the dictionary cache so a
      // later selection retries the chunk instead of pinning the fallback.
      failJaImport = false;
      setLanguageMode('ja');
      await vi.waitFor(() => {
        expect(t('setup.host_button')).toBe(ja['setup.host_button']);
      });
      expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
      expect(document.documentElement.getAttribute('lang')).toBe('ja');
    });

    it('keeps the language on screen and says so when a picked language cannot load', async () => {
      localStorage.setItem('musixquare-lang', 'ko');
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
      vi.doMock('../ja.ts', () => {
        throw new Error('simulated lazy chunk 404');
      });
      const { initI18n, setLanguageMode, getSelectedLanguage, t } = await import('../index.ts');
      const { bus } = await import('../../core/events.ts');
      const { default: ko } = await vi.importActual<typeof import('../ko.ts')>('../ko.ts');
      await initI18n();
      const toasts: unknown[] = [];
      const off = bus.on('ui:show-toast', (message) => {
        toasts.push(message);
      });

      setLanguageMode('ja');
      // While it loads, the picker already marks the pick; the page stays Korean.
      expect(getSelectedLanguage()).toBe('ja');
      expect(document.documentElement.lang).toBe('ko');
      await vi.waitFor(() => expect(toasts).toEqual([ko['toast.language_load_failed']]));
      off();

      expect(getSelectedLanguage()).toBe('ko');
      expect(t('setup.host_button')).toBe(ko['setup.host_button']);
      expect(document.querySelector('button')?.textContent).toBe(ko['setup.host_button']);
      expect(document.documentElement.lang).toBe('ko');
    });

    it('keeps the picker on the shown language while a silent retry fails', async () => {
      localStorage.setItem('musixquare-lang', 'ko');
      let failRetry: (() => void) | undefined;
      let stall = false;
      vi.doMock('../ja.ts', async () => {
        if (stall) {
          await new Promise<void>((resolve) => {
            failRetry = resolve;
          });
        }
        throw new Error('simulated lazy chunk 404');
      });
      const { initI18n, setLanguageMode, getSelectedLanguage } = await import('../index.ts');
      const { bus } = await import('../../core/events.ts');
      await initI18n();
      const toast = vi.fn();
      const offToast = bus.on('ui:show-toast', toast);
      setLanguageMode('ja');
      await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
      const changed = vi.fn();
      const offChanged = bus.on('i18n:changed', changed);

      // A failed retry announces nothing, so a list opened meanwhile would keep its check.
      stall = true;
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(failRetry).toBeTypeOf('function'));
      expect(getSelectedLanguage()).toBe('ko');

      // Picking it again is the user's own wait, even when it joins that retry.
      setLanguageMode('ja');
      expect(getSelectedLanguage()).toBe('ja');
      failRetry?.();
      await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
      expect(getSelectedLanguage()).toBe('ko');
      expect(changed).toHaveBeenCalledExactlyOnceWith('ko');
      offToast();
      offChanged();
    });

    it('opens in English without a toast on a stalled load and switches when it arrives', async () => {
      localStorage.setItem('musixquare-lang', 'ja');
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';
      const { default: ja } = await vi.importActual<typeof import('../ja.ts')>('../ja.ts');
      const { default: en } = await vi.importActual<typeof import('../en.ts')>('../en.ts');
      let deliver!: () => void;
      vi.doMock('../ja.ts', async () => {
        await new Promise<void>((resolve) => {
          deliver = resolve;
        });
        return { default: ja };
      });
      const { initI18n } = await import('../index.ts');
      const { bus } = await import('../../core/events.ts');
      const toast = vi.fn();
      const off = bus.on('ui:show-toast', toast);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        let ready = false;
        void initI18n().then(
          () => {
            ready = true;
          },
          () => undefined,
        );
        await vi.advanceTimersByTimeAsync(4_000);
        expect(ready).toBe(true);
        expect(document.querySelector('button')?.textContent).toBe(en['setup.host_button']);
        expect(document.documentElement.lang).toBe('en');
      } finally {
        vi.useRealTimers();
      }
      deliver();
      await vi.waitFor(() =>
        expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']),
      );
      expect(document.documentElement.lang).toBe('ja');
      expect(toast).not.toHaveBeenCalled();
      off();
    });

    it('retries for a localized address without replacing the saved preference', async () => {
      window.history.replaceState(null, '', '/ja/');
      localStorage.setItem('musixquare-lang', 'ko');
      let failJaImport = true;
      vi.doMock('../ja.ts', async (importOriginal) => {
        if (failJaImport) throw new Error('simulated lazy chunk 404');
        return await importOriginal();
      });
      const { initI18n } = await import('../index.ts');
      await initI18n();
      expect(document.documentElement.lang).toBe('en');

      failJaImport = false;
      window.dispatchEvent(new Event('online'));

      await vi.waitFor(() => expect(document.documentElement.lang).toBe('ja'));
      expect(localStorage.getItem('musixquare-lang')).toBe('ko');
    });

    it('does not let a late lazy-locale retry stomp a newer language selection', async () => {
      localStorage.setItem('musixquare-lang', 'ja');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';

      let jaBehavior: 'fail' | 'slow' = 'fail';
      const slowJaRequest = { release: null as (() => void) | null };
      let lateJaModuleLoaded = false;
      vi.doMock('../ja.ts', async (importOriginal) => {
        if (jaBehavior === 'fail') throw new Error('simulated lazy chunk 404');
        await new Promise<void>((resolve) => {
          slowJaRequest.release = () => resolve();
        });
        const mod = await importOriginal();
        // The test must sample after the delayed module is delivered; sampling
        // earlier would miss a stale completion overwriting the newer locale.
        lateJaModuleLoaded = true;
        return mod;
      });

      const { initI18n, setLanguageMode, getResolvedLanguage, t } = await import('../index.ts');
      const { bus } = await import('../../core/events.ts');
      const { default: ko } = await vi.importActual<typeof import('../ko.ts')>('../ko.ts');

      await initI18n();

      jaBehavior = 'slow';
      setLanguageMode('ja');
      await vi.waitFor(() => {
        expect(slowJaRequest.release).toBeTypeOf('function');
      });

      // Switch to a preloaded locale while the retry is still unresolved.
      setLanguageMode('ko');
      expect(t('setup.host_button')).toBe(ko['setup.host_button']);
      expect(document.querySelector('button')?.textContent).toBe(ko['setup.host_button']);

      // A stale completion can leave the DOM looking correct yet still emit a
      // spurious change event, so the event stream is part of the contract.
      const emissions: string[] = [];
      const off = bus.on('i18n:changed', (lang) => {
        emissions.push(lang);
      });
      try {
        // Releasing the stale request must not replace or re-announce Korean.
        const releaseSlowJa = slowJaRequest.release;
        if (!releaseSlowJa) throw new Error('slow Japanese locale request was not captured');
        releaseSlowJa();
        await vi.waitFor(() => {
          expect(lateJaModuleLoaded).toBe(true);
        });
        // Cross a macrotask boundary so all promise continuations settle before
        // sampling the final language and event stream.
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(getResolvedLanguage()).toBe('ko');
        expect(t('setup.host_button')).toBe(ko['setup.host_button']);
        expect(document.querySelector('button')?.textContent).toBe(ko['setup.host_button']);
        expect(document.documentElement.getAttribute('lang')).toBe('ko');
        expect(emissions).toEqual([]);
      } finally {
        off();
      }
    });

    it("retries the failed saved locale when connectivity returns ('online')", async () => {
      localStorage.setItem('musixquare-lang', 'ja');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });
      document.body.innerHTML = '<button data-i18n="setup.host_button"></button>';

      let failJaImport = true;
      vi.doMock('../ja.ts', async (importOriginal) => {
        if (failJaImport) throw new Error('simulated lazy chunk 404');
        return await importOriginal();
      });

      const { initI18n, getResolvedLanguage, t } = await import('../index.ts');
      const { default: en } = await vi.importActual<typeof import('../en.ts')>('../en.ts');
      const { default: ja } = await vi.importActual<typeof import('../ja.ts')>('../ja.ts');

      await initI18n();
      expect(t('setup.host_button')).toBe(en['setup.host_button']);
      expect(getResolvedLanguage()).toBe('ja');

      // The online listener is the only retry trigger for a failed saved
      // locale when the user makes no subsequent selection.
      failJaImport = false;
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => {
        expect(t('setup.host_button')).toBe(ja['setup.host_button']);
      });
      expect(document.querySelector('button')?.textContent).toBe(ja['setup.host_button']);
    });

    it("keeps 'online' a no-op when the active lazy locale is already loaded (no i18n:changed churn)", async () => {
      localStorage.setItem('musixquare-lang', 'ja');
      Object.defineProperty(navigator, 'languages', {
        value: ['en-US'],
        configurable: true,
      });

      const { initI18n } = await import('../index.ts');
      const { bus } = await import('../../core/events.ts');
      await initI18n();

      const emissions: string[] = [];
      const off = bus.on('i18n:changed', (lang) => {
        emissions.push(lang);
      });
      try {
        // Once loaded, connectivity changes must not re-announce the locale
        // and churn every translation subscriber.
        window.dispatchEvent(new Event('online'));
        await new Promise((resolve) => setTimeout(resolve, 0));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(emissions).toEqual([]);
      } finally {
        off();
      }
    });
  });
});
