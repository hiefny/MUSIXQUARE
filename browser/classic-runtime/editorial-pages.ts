/** Language-aware links, standalone chrome, and shared page behavior for editorial pages. */

import {
  initEditorialPageLoader,
  initHairlineScale,
  initReveal,
  initScrollProgress,
  initSmoothAnchor,
  refreshScrollProgress,
} from '../public-page-chrome.ts';

(function installEditorialPageRuntime() {
  const EDITORIAL_CHROME_COLOR = '#1a1a1a';
  const APP_LANGUAGE_STORE_KEY = 'musixquare-lang';
  const EDITORIAL_LANGUAGE_CODES = new Set([
    'en',
    'ko',
    'ja',
    'zh-hans',
    'zh-hant',
    'es',
    'pt-br',
    'fr',
    'de',
    'nl',
    'it',
    'pl',
    'ru',
    'tr',
    'id',
    'vi',
    'th',
    'hi',
    'bn',
    'ta',
    'te',
    'ms',
    'fil',
    'ar',
    'ur',
    'he',
    'uk',
    'ro',
    'cs',
    'el',
    'fa',
    'mr',
    'gu',
    'kn',
    'ml',
    'pa',
    'sv',
    'da',
    'nb',
    'fi',
    'hu',
    'bg',
  ]);

  interface EditorialLanguageIntent {
    readonly code: string;
    readonly explicitQuery: boolean;
  }

  function normalizeEditorialLanguage(value: unknown): string | null {
    const normalized = String(value ?? '')
      .trim()
      .replace(/_/gu, '-')
      .toLowerCase();
    if (!normalized || normalized === 'system') return null;
    if (EDITORIAL_LANGUAGE_CODES.has(normalized)) return normalized;
    if (normalized === 'zh-hans' || normalized.startsWith('zh-hans-')) return 'zh-hans';
    if (normalized === 'zh-hant' || normalized.startsWith('zh-hant-')) return 'zh-hant';
    if (normalized.startsWith('zh')) {
      return /(?:tw|hk|mo|hant)/u.test(normalized) ? 'zh-hant' : 'zh-hans';
    }
    if (normalized === 'pt' || normalized.startsWith('pt-')) return 'pt-br';
    if (normalized === 'in' || normalized.startsWith('in-')) return 'id';
    if (normalized === 'iw' || normalized.startsWith('iw-')) return 'he';
    if (normalized === 'no' || normalized.startsWith('no-')) return 'nb';
    if (normalized === 'tl' || normalized.startsWith('tl-')) return 'fil';
    const primary = normalized.split('-')[0];
    return primary && EDITORIAL_LANGUAGE_CODES.has(primary) ? primary : null;
  }

  function readLanguageStore(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function resolveEditorialLanguage(): EditorialLanguageIntent {
    let queryLanguage: string | null = null;
    try {
      queryLanguage = normalizeEditorialLanguage(new URL(location.href).searchParams.get('lang'));
    } catch {
      queryLanguage = null;
    }
    if (queryLanguage) return { code: queryLanguage, explicitQuery: true };

    const appLanguage = normalizeEditorialLanguage(readLanguageStore(APP_LANGUAGE_STORE_KEY));
    if (appLanguage) return { code: appLanguage, explicitQuery: false };

    try {
      const candidates = navigator.languages?.length
        ? navigator.languages
        : [navigator.language || ''];
      for (const candidate of candidates) {
        const language = normalizeEditorialLanguage(candidate);
        if (language) return { code: language, explicitQuery: false };
      }
    } catch {
      /* Restricted browser surfaces fall through to English. */
    }

    return { code: 'en', explicitQuery: false };
  }

  function initLocaleAwareLinks(): void {
    const intent = resolveEditorialLanguage();
    const carryQuery = intent.code !== 'en' || intent.explicitQuery;
    const aboutPath = `/${intent.code}/about`;
    const appPath = intent.code === 'en' && !intent.explicitQuery ? '/' : `/${intent.code}/`;

    document.querySelectorAll<HTMLAnchorElement>('.editorial-site-tab[href]').forEach((link) => {
      const authoredHref = link.getAttribute('href');
      if (!authoredHref) return;
      const target = new URL(authoredHref, window.location.origin);
      if (target.origin !== window.location.origin) return;

      if (/^\/about\/?$/u.test(target.pathname)) {
        target.pathname = aboutPath;
        target.searchParams.delete('lang');
      } else if (/^\/(?:blog|history|designsystem)\/?$/u.test(target.pathname)) {
        if (carryQuery) target.searchParams.set('lang', intent.code);
        else target.searchParams.delete('lang');
      } else {
        return;
      }
      link.setAttribute('href', target.pathname + target.search + target.hash);
    });

    document
      .querySelectorAll<HTMLAnchorElement>(
        '.lp-try[href], footer a[href="https://musixquare.com"], body[data-soro-view="article"] .lp-logo[href="https://musixquare.com"]',
      )
      .forEach((link) => link.setAttribute('href', appPath));
  }

  function syncEditorialThemeChrome(): void {
    document.documentElement.style.colorScheme = 'dark';

    let metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
    if (!metas.length) {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
      metas = document.querySelectorAll('meta[name="theme-color"]');
    }

    metas.forEach(function (meta) {
      meta.setAttribute('content', EDITORIAL_CHROME_COLOR);
    });
  }

  function initStandaloneMode(): void {
    const root = document.documentElement;

    function apply(): void {
      let standalone = false;
      try {
        standalone =
          Boolean(window.matchMedia) && window.matchMedia('(display-mode: standalone)').matches;
      } catch {
        standalone = false;
      }

      try {
        if ((navigator as Navigator & { readonly standalone?: boolean }).standalone) {
          standalone = true;
          root.classList.add('ios-standalone');
        }
      } catch {
        /* Standalone detection is optional on restricted browsers. */
      }

      root.classList.toggle('standalone', !!standalone);
    }

    apply();

    try {
      const media = window.matchMedia('(display-mode: standalone)');
      if (media.addEventListener) media.addEventListener('change', apply);
      else if (media.addListener) media.addListener(apply);
    } catch {
      /* Display-mode change tracking is optional on restricted browsers. */
    }
  }

  function showArticle(): void {
    if (document.body?.getAttribute('data-soro-view') !== 'article') return;
    document.getElementById('articles')?.classList.add('is-visible');
  }

  function initArticleEntryScroll(): void {
    if (!document.body || document.body.getAttribute('data-soro-view') !== 'article') return;
    if (window.location.hash) return;

    const target = document.getElementById('articles');
    if (!target) return;
    const articleTarget = target;

    function scrollToArticle(): void {
      const y = articleTarget.getBoundingClientRect().top + window.pageYOffset;
      window.scrollTo({ top: Math.max(0, y), behavior: 'auto' });
      refreshScrollProgress();
    }

    window.requestAnimationFrame(function () {
      scrollToArticle();
      window.setTimeout(scrollToArticle, 120);
    });
  }

  /** Rests the design page's moving samples while they are off screen. */
  function initMotionSamples(): void {
    const groups = document.querySelectorAll('[data-motion-samples]');
    if (!groups.length || !('IntersectionObserver' in window)) return;

    // The margin moves a group again before it scrolls into view.
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          entry.target.classList.toggle('is-offscreen', !entry.isIntersecting);
        });
      },
      { rootMargin: '50% 0px' },
    );
    groups.forEach((group) => observer.observe(group));
  }

  function boot(): void {
    syncEditorialThemeChrome();
    initStandaloneMode();
    initHairlineScale();
    showArticle();
    initReveal();
    initMotionSamples();
    initScrollProgress();
    initLocaleAwareLinks();
    initEditorialPageLoader();
    initSmoothAnchor();
    initArticleEntryScroll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
