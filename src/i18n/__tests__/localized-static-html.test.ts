import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BOOT_PREFLIGHT_SCRIPT_SHA256 } from '../../core/boot-preflight.ts';
import { COPYRIGHT_YEAR } from '../../core/copyright-year.ts';
import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import {
  APP_DICTIONARIES,
  assertBootPreflightPinned,
  renderLocalizedAbout,
  renderLocalizedApp,
  SITE_ORIGIN,
  splitLandingDictionaries,
} from '../../../scripts/localized-html-lib.mts';
import { localeSeoMetadata } from '../../../scripts/locale-seo-metadata.mts';
import {
  LANGUAGE_OPTIONS,
  localizedAboutPath,
  localizedAppPath,
  type LanguageCode,
} from '../locales.ts';

const landingI18nAsset = CLASSIC_RUNTIME_ASSETS.find(
  ({ outputPath }) => outputPath === 'landing-i18n.js',
);

if (!landingI18nAsset)
  throw new Error('landing-i18n.js is missing from the classic asset manifest.');

let appHtml = '';
let aboutHtml = '';
let landingI18nJavaScript = '';
let inspectionRealm: JSDOM;
const aboutOutputs = new Map<LanguageCode, ReturnType<typeof renderLocalizedAbout>>();
const appOutputs = new Map<LanguageCode, string>();

beforeAll(async () => {
  [appHtml, aboutHtml] = await Promise.all([
    readFile('index.html', 'utf8'),
    readFile('.workshop/landing/landing.html', 'utf8'),
  ]);
  landingI18nJavaScript = (await compileClassicRuntimeAsset(process.cwd(), landingI18nAsset)).code;
  inspectionRealm = new JSDOM();
});

afterAll(() => {
  inspectionRealm?.window.close();
  aboutOutputs.clear();
  appOutputs.clear();
});

function documentFor(html: string): Document {
  // Each inspection gets a distinct inert document without retaining another
  // live window. Hydration tests below still use dedicated executable realms.
  return new inspectionRealm.window.DOMParser().parseFromString(html, 'text/html');
}

function materializedAbout(code: LanguageCode): ReturnType<typeof renderLocalizedAbout> {
  let output = aboutOutputs.get(code);
  if (!output) {
    output = renderLocalizedAbout(aboutHtml, landingI18nJavaScript, code);
    aboutOutputs.set(code, output);
  }
  return output;
}

function materializedApp(code: LanguageCode): string {
  let output = appOutputs.get(code);
  if (!output) {
    output = renderLocalizedApp(appHtml, code);
    appOutputs.set(code, output);
  }
  return output;
}

function alternateMap(document: Document): Map<string, string> {
  return new Map(
    Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]'),
      (link) => [link.hreflang, link.href] as const,
    ),
  );
}

describe('localized static HTML materialization', () => {
  it('keeps the authored app shell alternate cluster in sync with every supported locale', () => {
    const expectedAlternates = new Map(
      LANGUAGE_OPTIONS.map(
        ({ code }) =>
          [localeSeoMetadata(code).hrefLang, `${SITE_ORIGIN}${localizedAppPath(code)}`] as const,
      ),
    );
    expectedAlternates.set('x-default', `${SITE_ORIGIN}/`);
    const document = documentFor(appHtml);

    expect(alternateMap(document)).toEqual(expectedAlternates);
    expect(document.querySelectorAll('link[rel="alternate"][hreflang]')).toHaveLength(
      LANGUAGE_OPTIONS.length + 1,
    );
  });

  it('serves the start failure and the JavaScript notice in the page language', () => {
    for (const code of ['en', 'ko', 'ar'] as const) {
      const page = documentFor(materializedApp(code));
      const text = (selector: string) => page.querySelector(selector)?.textContent?.trim();
      const words = APP_DICTIONARIES[code];
      expect(text('#bootstrap-failure-title'), code).toBe(words['app.start_failed']);
      expect(text('#bootstrap-failure p'), code).toBe(words['app.start_failed_hint']);
      expect(text('#bootstrap-retry'), code).toBe(words['common.retry']);
      expect(text('.noscript-fallback .dialog-title'), code).toBe(words['app.javascript_title']);
      expect(text('.noscript-fallback p'), code).toBe(words['app.javascript_required']);
      expect(text('.noscript-fallback button'), code).toBe(words['common.retry']);
    }
  });

  it('keeps one complete locale-native app search description per supported language', () => {
    const descriptions = LANGUAGE_OPTIONS.map(
      ({ code }) => APP_DICTIONARIES[code]['app.search_description'],
    );

    expect(new Set(descriptions).size).toBe(LANGUAGE_OPTIONS.length);
    for (const [index, description] of descriptions.entries()) {
      const code = LANGUAGE_OPTIONS[index]?.code;
      expect(description.trim(), `${code} trimmed description`).toBe(description);
      expect(description.length, `${code} meaningful description`).toBeGreaterThan(40);
      expect(description, `${code} plain-text description`).not.toMatch(/<[^>]+>/u);
    }
  });

  const expectedAppAlternates = new Map(
    LANGUAGE_OPTIONS.map(
      ({ code }) =>
        [localeSeoMetadata(code).hrefLang, `${SITE_ORIGIN}${localizedAppPath(code)}`] as const,
    ),
  );
  expectedAppAlternates.set('x-default', `${SITE_ORIGIN}/`);
  const expectedAboutAlternates = new Map(
    LANGUAGE_OPTIONS.map(
      ({ code }) =>
        [localeSeoMetadata(code).hrefLang, `${SITE_ORIGIN}${localizedAboutPath(code)}`] as const,
    ),
  );
  expectedAboutAlternates.set('x-default', `${SITE_ORIGIN}/about`);

  // Report each locale independently under the normal per-test timeout while
  // still validating its complete cross-locale canonical/alternate cluster.
  it.each(LANGUAGE_OPTIONS)(
    'renders complete, self-canonical app and About documents for $code',
    (option) => {
      const about = materializedAbout(option.code);
      const app = materializedApp(option.code);
      const appDocument = documentFor(app);
      const aboutDocument = documentFor(about.html);
      const dictionary = APP_DICTIONARIES[option.code];
      const expectedTitle = dictionary['app.search_title'];
      const expectedDescription = dictionary['app.search_description'];

      expect(appDocument.documentElement.lang, `${option.code} app lang`).toBe(option.htmlLang);
      expect(aboutDocument.documentElement.lang, `${option.code} About lang`).toBe(option.htmlLang);
      // The app's card is one English picture, so its text is what the picture says.
      expect(
        appDocument.querySelector<HTMLMetaElement>('meta[property="og:image:alt"]')?.content,
      ).toBe('MUSIXQUARE: Play Together, Watch Together');
      for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
        expect(appDocument.querySelector<HTMLMetaElement>(selector)?.content).toBe(
          `${SITE_ORIGIN}/og-image.png`,
        );
        expect(aboutDocument.querySelector<HTMLMetaElement>(selector)?.content).toBe(
          `${SITE_ORIGIN}/og-about.png`,
        );
      }
      expect(
        appDocument.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
        `${option.code} app canonical`,
      ).toBe(`${SITE_ORIGIN}${localizedAppPath(option.code)}`);
      expect(
        aboutDocument.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
        `${option.code} About canonical`,
      ).toBe(`${SITE_ORIGIN}${localizedAboutPath(option.code)}`);
      expect(alternateMap(appDocument), `${option.code} app alternate cluster`).toEqual(
        expectedAppAlternates,
      );
      expect(alternateMap(aboutDocument), `${option.code} About alternate cluster`).toEqual(
        expectedAboutAlternates,
      );
      expect(
        appDocument.querySelectorAll(`a[href="/${option.code}/about"]`).length,
        `${option.code} explicit About language links`,
      ).toBeGreaterThan(0);

      for (const document of [appDocument, aboutDocument]) {
        expect(document.querySelectorAll('link[rel="alternate"][hreflang]').length).toBe(
          LANGUAGE_OPTIONS.length + 1,
        );
        expect(document.querySelector('link[hreflang="x-default"]')).not.toBeNull();
        expect(document.querySelectorAll('meta[property="og:locale:alternate"]').length).toBe(
          LANGUAGE_OPTIONS.length - 1,
        );
      }

      const legal = appDocument.querySelectorAll('[data-i18n-html="legal.content_html"]');
      expect(legal, `${option.code} legal texts`).toHaveLength(2);
      for (const text of legal) {
        expect(text.textContent, `${option.code} copyright line`).toContain(
          `© ${COPYRIGHT_YEAR} MUSIXQUARE`,
        );
      }

      expect(appDocument.querySelectorAll('[data-i18n]').length).toBeGreaterThan(150);
      expect(aboutDocument.querySelectorAll('[data-i18n]').length).toBeGreaterThan(50);
      expect(appDocument.querySelectorAll('h1')).toHaveLength(1);
      expect(appDocument.title, `${option.code} app title`).toBe(expectedTitle);
      const appHeading = appDocument.querySelector<HTMLElement>('h1[data-i18n="app.search_title"]');
      const appSummary = appDocument.querySelector<HTMLElement>(
        '[data-i18n="app.search_description"]',
      );
      expect(appHeading?.textContent, `${option.code} app heading`).toBe(expectedTitle);
      expect(appHeading?.classList.contains('sr-only'), `${option.code} hidden heading`).toBe(true);
      expect(appHeading?.hasAttribute('aria-hidden'), `${option.code} accessible heading`).toBe(
        false,
      );
      expect(appSummary?.textContent, `${option.code} app summary`).toBe(expectedDescription);
      expect(appSummary?.classList.contains('sr-only'), `${option.code} hidden summary`).toBe(true);
      expect(appSummary?.hasAttribute('aria-hidden'), `${option.code} accessible summary`).toBe(
        false,
      );
      expect(appDocument.querySelector<HTMLMetaElement>('meta[name="twitter:site"]')?.content).toBe(
        '@musixquare',
      );
      expect(
        aboutDocument.querySelector<HTMLMetaElement>('meta[name="twitter:site"]')?.content,
      ).toBe('@musixquare');
      expect(
        appDocument
          .querySelector<HTMLLinkElement>('#app-manifest[rel~="manifest"]')
          ?.getAttribute('href'),
        `${option.code} app manifest`,
      ).toBe(option.code === 'en' ? null : `/manifests/${option.code}.webmanifest`);

      const appDescription = appDocument.querySelector<HTMLMetaElement>(
        'meta[name="description"]',
      )?.content;
      expect(appDescription, `${option.code} app description`).toBe(expectedDescription);
      expect(
        appDocument.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content,
        `${option.code} app Open Graph description`,
      ).toBe(appDescription);
      expect(
        appDocument.querySelector<HTMLMetaElement>('meta[name="twitter:description"]')?.content,
        `${option.code} app Twitter description`,
      ).toBe(appDescription);
      expect(
        appDocument.querySelectorAll('[data-nosnippet]'),
        `${option.code} snippet exclusions`,
      ).toHaveLength(0);
    },
  );

  it('preserves every materialized Open Graph locale alternate during About hydration', () => {
    for (const option of LANGUAGE_OPTIONS) {
      const about = materializedAbout(option.code);
      const dom = new JSDOM(about.html, {
        runScripts: 'outside-only',
        url: `${SITE_ORIGIN}${localizedAboutPath(option.code)}`,
      });
      const landingWindow = dom.window as typeof dom.window & { __landingLang?: string };
      const alternateContents = (): string[] =>
        Array.from(
          landingWindow.document.querySelectorAll<HTMLMetaElement>(
            'meta[property="og:locale:alternate"]',
          ),
          (element) => element.content,
        );
      const beforeHydration = alternateContents();

      try {
        landingWindow.__landingLang = option.code;
        landingWindow.eval(landingI18nJavaScript);

        expect(alternateContents(), option.code).toEqual(beforeHydration);
        expect(new Set(alternateContents()).size, option.code).toBe(LANGUAGE_OPTIONS.length - 1);
      } finally {
        landingWindow.close();
      }
    }
  });

  it('keeps the authored-license marker while omitting implementation comments from app output', () => {
    const englishApp = materializedApp('en');

    expect(englishApp).toContain('<!-- MUSIXQUARE-authored file:');
    expect(englishApp).not.toContain('Runtime insertion point');
    expect(englishApp).not.toContain('<!-- Slide 1: Invite -->');
    expect(englishApp).not.toMatch(/^[\t ]+/mu);
    expect(englishApp).not.toMatch(/\n{2,}/u);
    for (const svg of englishApp.matchAll(/<svg\b[\s\S]*?<\/svg>/gu)) {
      expect(svg[0]).not.toMatch(/>\s+</u);
    }
  });

  it("keeps the boot preflight's bytes in every locale's app shell, so its CSP hash still allows it", () => {
    // The app documents' CSP allows this one inline script by the sha256 of
    // its body (src/core/boot-preflight.ts): any byte the materialization
    // changes (it strips leading indentation and blank lines) blocks it.
    for (const option of LANGUAGE_OPTIONS) {
      const bodies = [
        ...materializedApp(option.code).matchAll(
          /<script data-boot-preflight(?:="")?>([\s\S]*?)<\/script>/gu,
        ),
      ].map(([, body]) =>
        createHash('sha256')
          .update(body ?? '')
          .digest('base64'),
      );
      expect(bodies, option.code).toEqual([BOOT_PREFLIGHT_SCRIPT_SHA256]);
    }
  });

  it('refuses to write an app shell whose boot preflight the CSP would block', () => {
    const shell = materializedApp('en');
    expect(() => assertBootPreflightPinned(shell, '/')).not.toThrow();
    const preflight = /<script data-boot-preflight(?:="")?>[\s\S]*?<\/script>/u;
    const [block] = shell.match(preflight) ?? [''];
    for (const [label, html] of [
      ['an edited body', shell.replace(preflight, block.replace('15000', '16000'))],
      ['no preflight', shell.replace(preflight, '')],
      ['two preflights', shell.replace(preflight, `${block}${block}`)],
    ] as const) {
      expect(() => assertBootPreflightPinned(html, '/'), label).toThrow(/boot preflight/u);
    }
  });

  it('uses approved Korean and Japanese bilingual titles while keeping the shared site brand', () => {
    const koreanApp = documentFor(materializedApp('ko'));
    const japaneseApp = documentFor(materializedApp('ja'));
    const bilingualTitles: Partial<Record<LanguageCode, string>> = {
      ko: 'MUSIXQUARE 뮤직스퀘어',
      ja: 'MUSIXQUARE ミュージックスクエア',
    };

    for (const option of LANGUAGE_OPTIONS) {
      expect(APP_DICTIONARIES[option.code]['app.search_title'], option.code).toBe(
        bilingualTitles[option.code] ?? 'MUSIXQUARE',
      );
    }
    expect(koreanApp.title).toBe(bilingualTitles.ko);
    expect(japaneseApp.title).toBe(bilingualTitles.ja);
    expect(koreanApp.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      '스마트폰, 태블릿, PC를 연결해 하나의 동기화된 무선 오디오 시스템을 만들어 보세요. 음악·YouTube·시스템 오디오를 설치 없이 브라우저에서 함께 재생할 수 있습니다.',
    );
    expect(
      koreanApp.querySelector('meta[property="og:description"]')?.getAttribute('content'),
    ).toBe(
      '스마트폰, 태블릿, PC를 연결해 하나의 동기화된 무선 오디오 시스템을 만들어 보세요. 음악·YouTube·시스템 오디오를 설치 없이 브라우저에서 함께 재생할 수 있습니다.',
    );
    expect(
      koreanApp.querySelector('meta[name="twitter:description"]')?.getAttribute('content'),
    ).toBe(
      '스마트폰, 태블릿, PC를 연결해 하나의 동기화된 무선 오디오 시스템을 만들어 보세요. 음악·YouTube·시스템 오디오를 설치 없이 브라우저에서 함께 재생할 수 있습니다.',
    );
    expect(koreanApp.querySelector('meta[name="application-name"]')?.getAttribute('content')).toBe(
      'MUSIXQUARE',
    );
    expect(
      japaneseApp.querySelector('meta[property="og:site_name"]')?.getAttribute('content'),
    ).toBe('MUSIXQUARE');
  });

  it('keeps English as x-default and emits one canonical brand in root WebSite data', () => {
    const englishApp = documentFor(materializedApp('en'));
    const koreanApp = documentFor(materializedApp('ko'));

    expect(englishApp.title).toBe('MUSIXQUARE');
    expect(englishApp.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      'Turn phones, tablets, and computers into one synchronized wireless audio system. Play music, YouTube, and system audio together in your browser, with no installation required.',
    );
    expect(
      englishApp.querySelector('meta[property="og:description"]')?.getAttribute('content'),
    ).toBe(
      'Turn phones, tablets, and computers into one synchronized wireless audio system. Play music, YouTube, and system audio together in your browser, with no installation required.',
    );
    expect(
      englishApp.querySelector('meta[name="twitter:description"]')?.getAttribute('content'),
    ).toBe(
      'Turn phones, tablets, and computers into one synchronized wireless audio system. Play music, YouTube, and system audio together in your browser, with no installation required.',
    );
    expect(englishApp.querySelectorAll('[data-mxqr-website-schema]')).toHaveLength(1);
    const websiteSchema = JSON.parse(
      englishApp.querySelector('[data-mxqr-website-schema]')?.textContent || '{}',
    ) as Record<string, unknown>;
    expect(websiteSchema.name).toBe('MUSIXQUARE');
    expect(websiteSchema).not.toHaveProperty('alternateName');
    expect(englishApp.querySelector('[data-mxqr-website-schema]')?.textContent).toContain(
      'https://x.com/musixquare',
    );
    expect(koreanApp.querySelectorAll('[data-mxqr-website-schema]')).toHaveLength(0);
  });

  it('sends each localized About copy its own dictionary and shows its first section at once', () => {
    const { runtime, dictionaries } = splitLandingDictionaries(landingI18nJavaScript);
    expect(() => new Function(runtime)).not.toThrow();
    expect([...dictionaries.keys()].sort()).toEqual(
      LANGUAGE_OPTIONS.map(({ code }) => code)
        .filter((code) => code !== 'en')
        .sort(),
    );
    expect(runtime.length).toBeLessThan(landingI18nJavaScript.length / 8);
    // The split runs after the ES2018 compile step, so the code it adds must be old syntax.
    for (const [code, dictionary] of dictionaries) {
      expect(dictionary.slice(0, dictionary.indexOf('] = ')), code).not.toContain('??');
    }

    for (const { code } of LANGUAGE_OPTIONS) {
      const html = materializedAbout(code).html;
      const document = documentFor(html);
      const scripts = Array.from(document.body.querySelectorAll('script[src]'), (script) =>
        script.getAttribute('src'),
      ).filter((src) => src?.startsWith('/landing-i18n'));
      const first = document.querySelector('[data-animate]');
      if (code === 'en') {
        // This copy also serves /about, which follows the visitor's language.
        expect(scripts).toEqual(['/landing-i18n.js']);
        expect(first?.classList.contains('is-visible')).toBe(false);
        expect(document.documentElement.hasAttribute('data-landing-split')).toBe(true);
        continue;
      }
      expect(scripts, code).toEqual([`/landing-i18n/${code}.js`, '/landing-i18n.js']);
      expect(first?.classList.contains('is-visible'), code).toBe(true);
      const dom = new JSDOM(html, {
        runScripts: 'outside-only',
        url: `${SITE_ORIGIN}${localizedAboutPath(code)}`,
      });
      try {
        const before = dom.window.document.querySelector('main')?.innerHTML;
        (dom.window as unknown as { __landingLang?: string }).__landingLang = code;
        dom.window.eval(dictionaries.get(code) ?? '');
        dom.window.eval(runtime);
        expect(dom.window.document.querySelector('main')?.innerHTML, code).toBe(before);
      } finally {
        dom.window.close();
      }
    }
  });

  it.each(['load', 'error'] as const)(
    "keeps the shared About's first section hidden until the visitor's language settles by %s",
    async (outcome) => {
      const { runtime, dictionaries } = splitLandingDictionaries(landingI18nJavaScript);
      const bootstrapAsset = CLASSIC_RUNTIME_ASSETS.find(
        ({ outputPath }) => outputPath === 'landing-bootstrap.js',
      );
      const bootstrap = await compileClassicRuntimeAsset(process.cwd(), bootstrapAsset!);
      const pageModule = await compileClassicRuntimeAsset(process.cwd(), {
        sourcePath: '.workshop/landing/main.ts',
        outputPath: 'landing-main.js',
        target: 'es2018',
      });
      const dom = new JSDOM(materializedAbout('en').html, {
        runScripts: 'outside-only',
        url: `${SITE_ORIGIN}/about`,
      });
      try {
        const { document } = dom.window;
        Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' });
        dom.window.matchMedia = (() => ({ matches: true })) as never;
        dom.window.localStorage.setItem('musixquare-lang', 'ja');
        dom.window.eval(bootstrap.code);
        expect(
          document.querySelector('link[rel="preload"][as="script"]')?.getAttribute('href'),
        ).toBe('/landing-i18n/ja.js');

        dom.window.eval(runtime);
        dom.window.eval(pageModule.code);
        const first = document.querySelector('[data-animate]')!;
        const heading = document.querySelector('[data-i18n="hero.h1"]')!;
        const english = heading.innerHTML;
        expect(first.classList.contains('is-visible')).toBe(false);

        const request = document.querySelector<HTMLScriptElement>(
          'script[src="/landing-i18n/ja.js"]',
        )!;
        if (outcome === 'load') dom.window.eval(dictionaries.get('ja') ?? '');
        request.dispatchEvent(new dom.window.Event(outcome));

        expect(first.classList.contains('is-visible')).toBe(true);
        expect(document.documentElement.lang).toBe(outcome === 'load' ? 'ja' : 'en');
        if (outcome === 'load') expect(heading.innerHTML).toBe('すべての端末を<br>ひとつの音へ');
        else expect(heading.innerHTML).toBe(english);
      } finally {
        dom.window.close();
      }
    },
  );

  it.each(['load', 'error'] as const)(
    'keeps a localized About page in its language when its dictionary is missing and the next request ends with %s',
    (outcome) => {
      const { runtime, dictionaries } = splitLandingDictionaries(landingI18nJavaScript);
      const dom = new JSDOM(materializedAbout('ja').html, {
        runScripts: 'outside-only',
        url: `${SITE_ORIGIN}${localizedAboutPath('ja')}`,
      });
      try {
        const { document } = dom.window;
        const linked = document.querySelector('script[src="/landing-i18n/ja.js"]');
        const page = (): unknown => ({
          lang: document.documentElement.lang,
          title: document.title,
          description: document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content,
          ogLocale: document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content,
          main: document.querySelector('main')?.innerHTML,
          pending: document.documentElement.hasAttribute('data-landing-copy-pending'),
        });
        const before = page();
        expect(before).toMatchObject({ lang: 'ja', pending: false });

        (dom.window as unknown as { __landingLang?: string }).__landingLang = 'ja';
        dom.window.eval(runtime);
        // The page is complete already, so nothing waits for the second request.
        expect(page()).toEqual(before);

        const request = [...document.querySelectorAll('script[src="/landing-i18n/ja.js"]')].find(
          (script) => script !== linked,
        );
        if (outcome === 'load') dom.window.eval(dictionaries.get('ja') ?? '');
        request!.dispatchEvent(new dom.window.Event(outcome));
        expect(page()).toEqual(before);
        const translate = (dom.window as unknown as { __landingT: (key: string) => string })
          .__landingT;
        expect(translate('code.toast_success')).toBe(
          outcome === 'load' ? 'リンクをコピーしました' : 'Link copied',
        );
      } finally {
        dom.window.close();
      }
    },
  );

  it('links each About locale to its explicit app-language entry without changing SEO paths', () => {
    for (const option of LANGUAGE_OPTIONS) {
      const about = documentFor(materializedAbout(option.code).html);
      const appLinks = about.querySelectorAll<HTMLAnchorElement>(`a[href="/${option.code}/"]`);

      expect(appLinks.length, option.code).toBeGreaterThan(0);
      expect(
        about.querySelector<HTMLLinkElement>('link[hreflang="en"]')?.href,
        `${option.code} English hreflang`,
      ).toBe(`${SITE_ORIGIN}${localizedAboutPath('en')}`);

      for (const path of ['/blog', '/history', '/designsystem']) {
        const link = Array.from(about.querySelectorAll<HTMLAnchorElement>('a[href]')).find(
          (candidate) =>
            new URL(candidate.getAttribute('href') || '/', SITE_ORIGIN).pathname === path,
        );
        const target = link ? new URL(link.getAttribute('href') || '/', SITE_ORIGIN) : null;
        expect(target, `${option.code} ${path} link`).not.toBeNull();
        expect(target?.searchParams.get('lang'), `${option.code} ${path} locale intent`).toBe(
          option.code,
        );
      }
    }
  });
});
