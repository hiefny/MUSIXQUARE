import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import { LANGUAGE_OPTIONS } from '../locales.ts';

const STATIC_LANGUAGE_ASSET = CLASSIC_RUNTIME_ASSETS.find(
  (candidate) => candidate.outputPath === 'static-language.js',
);
if (!STATIC_LANGUAGE_ASSET) {
  throw new Error('Classic static-language runtime is missing from the manifest.');
}
const STATIC_LANGUAGE_RUNTIME = (
  await compileClassicRuntimeAsset(process.cwd(), STATIC_LANGUAGE_ASSET)
).code;

type PickerHarness = {
  dom: JSDOM;
  scrollTo: ReturnType<typeof vi.fn>;
};

type StaticLanguageApi = {
  htmlLang(code: string): string;
  locale(code: string): string;
  direction(code: string): 'ltr' | 'rtl';
  normalize(code: string): string | null;
  persist(code: string): string;
  resolve(fallback: string): string;
  update(code: string): void;
  options: Array<{ code: string; htmlLang: string }>;
};

function languageApi(dom: JSDOM): StaticLanguageApi {
  return (dom.window as unknown as { MXQRStaticLang: StaticLanguageApi }).MXQRStaticLang;
}

async function createPickerHarness(
  mobile: boolean,
  url = 'https://musixquare.com/about',
  headMarkup = '',
): Promise<PickerHarness> {
  const dom = new JSDOM(
    `<!doctype html><html><head>${headMarkup}</head><body><div data-static-lang-picker></div></body></html>`,
    {
      pretendToBeVisual: true,
      runScripts: 'outside-only',
      url,
    },
  );
  const scrollTo = vi.fn();

  Object.defineProperty(dom.window, 'matchMedia', {
    configurable: true,
    value: () => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      matches: mobile,
    }),
  });
  Object.defineProperty(dom.window, 'scrollY', {
    configurable: true,
    value: 275,
  });
  Object.defineProperty(dom.window, 'scrollTo', {
    configurable: true,
    value: scrollTo,
  });

  dom.window.eval(STATIC_LANGUAGE_RUNTIME);
  dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));

  return { dom, scrollTo };
}

describe('static page language picker', () => {
  it.each(['Escape', 'backdrop', 'trigger', 'outside'] as const)(
    'removes closed options from keyboard and accessibility navigation after %s',
    async (closeMethod) => {
      const { dom } = await createPickerHarness(true);
      try {
        const { document } = dom.window;
        const trigger = document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]')!;
        const menu = document.querySelector<HTMLElement>('[data-static-lang-menu]')!;
        const options = [...menu.querySelectorAll<HTMLAnchorElement>('[data-lang-set]')];
        const hrefs = options.map((option) => option.href);
        expect(options).toHaveLength(LANGUAGE_OPTIONS.length);
        expect(menu.getAttribute('tabindex')).toBe('-1');
        expect(menu.getAttribute('aria-hidden')).toBe('true');
        expect(options.every((option) => option.tabIndex === -1)).toBe(true);

        trigger.click();
        expect(menu.getAttribute('aria-hidden')).toBe('false');
        expect(options.every((option) => option.tabIndex === 0)).toBe(true);

        if (closeMethod === 'Escape') {
          menu.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
          );
        } else if (closeMethod === 'backdrop') {
          document.querySelector<HTMLElement>('[data-static-lang-backdrop]')!.click();
        } else if (closeMethod === 'trigger') {
          trigger.click();
        } else {
          document.body.click();
        }
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        expect(menu.getAttribute('aria-hidden')).toBe('true');
        expect(options.every((option) => option.tabIndex === -1)).toBe(true);
        expect(options.map((option) => option.href)).toEqual(hrefs);

        trigger.click();
        expect(menu.getAttribute('aria-hidden')).toBe('false');
        expect(options.every((option) => option.tabIndex === 0)).toBe(true);
        expect(options.map((option) => option.href)).toEqual(hrefs);
      } finally {
        dom.window.close();
      }
    },
  );

  it.each(['constructor', 'constructor-US'])(
    'rejects inherited language keys: %s',
    async (input) => {
      const { dom } = await createPickerHarness(false);
      try {
        const api = languageApi(dom);
        expect(api.normalize(input)).toBeNull();
        expect(api.htmlLang(input)).toBe('en');
      } finally {
        dom.window.close();
      }
    },
  );

  it('loads no font: the page declares every face through /web-fonts/', async () => {
    const { dom } = await createPickerHarness(false, 'https://musixquare.com/ar/about');
    const { document } = dom.window;
    const api = languageApi(dom) as StaticLanguageApi & Record<string, unknown>;
    const links = () => document.querySelectorAll('link').length;
    const before = links();

    document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]')?.click();
    api.update('ja');

    expect(links()).toBe(before);
    expect(api.ensureFont).toBeUndefined();
    expect(api.ensurePickerFonts).toBeUndefined();

    dom.window.close();
  });

  it('isolates mobile scrolling while the picker is open and restores the page afterward', async () => {
    const { dom, scrollTo } = await createPickerHarness(true);
    const { document } = dom.window;
    const picker = document.querySelector<HTMLElement>('[data-static-lang-picker]');
    const trigger = document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]');
    const backdrop = document.querySelector<HTMLElement>('[data-static-lang-backdrop]');

    expect(picker).not.toBeNull();
    expect(trigger).not.toBeNull();
    expect(backdrop).not.toBeNull();

    trigger?.click();

    expect(picker?.classList.contains('is-open')).toBe(true);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');
    expect(document.documentElement.classList.contains('static-lang-page-locked')).toBe(true);
    expect(document.body.classList.contains('static-lang-page-locked')).toBe(true);
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-275px');

    backdrop?.click();

    expect(picker?.classList.contains('is-open')).toBe(false);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.documentElement.classList.contains('static-lang-page-locked')).toBe(false);
    expect(document.body.classList.contains('static-lang-page-locked')).toBe(false);
    expect(document.body.style.position).toBe('');
    expect(document.body.style.top).toBe('');
    expect(scrollTo).toHaveBeenCalledWith(0, 275);

    dom.window.close();
  });

  it('keeps the desktop picker as a non-modal footer popover', async () => {
    const { dom, scrollTo } = await createPickerHarness(false);
    const { document } = dom.window;
    const trigger = document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]');

    trigger?.click();

    expect(document.documentElement.classList.contains('static-lang-page-locked')).toBe(false);
    expect(document.body.classList.contains('static-lang-page-locked')).toBe(false);
    expect(document.body.style.position).toBe('');
    expect(scrollTo).not.toHaveBeenCalled();

    dom.window.close();
  });

  it('exposes all locales with valid language ownership and picker relationships', async () => {
    const { dom } = await createPickerHarness(false);
    const { document } = dom.window;
    const api = languageApi(dom);
    const trigger = document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]')!;
    const current = document.querySelector<HTMLElement>('[data-static-lang-current]')!;
    const menu = document.querySelector<HTMLElement>('[data-static-lang-menu]')!;
    const options = [...document.querySelectorAll<HTMLElement>('[data-lang-set]')];

    expect(api.options).toHaveLength(LANGUAGE_OPTIONS.length);
    expect(options).toHaveLength(api.options.length);
    expect(trigger.getAttribute('aria-controls')).toBe(menu.id);
    expect(menu.getAttribute('aria-labelledby')).toBe(current.id);
    expect(current.lang).toBe('en');

    const filipino = options.find((option) => option.dataset.langSet === 'fil');
    expect(filipino?.querySelector('.static-lang-option__native')?.textContent).toBe('Filipino');
    expect(filipino?.querySelector('.static-lang-option__english')?.textContent).toBe(
      'Philippines',
    );

    for (const [index, option] of options.entries()) {
      expect(option.dataset.langSet).toBe(api.options[index].code);
      expect(option.querySelector<HTMLElement>('.static-lang-option__native')?.lang).toBe(
        api.options[index].htmlLang,
      );
      expect(option.querySelector<HTMLElement>('.static-lang-option__native')?.dir).toBe(
        api.direction(api.options[index].code),
      );
      expect(option.querySelector<HTMLElement>('.static-lang-option__english')?.lang).toBe('en');
    }

    dom.window.close();
  });

  it('keeps Arabic, Persian, Hebrew, and Urdu RTL without reversing other locales', async () => {
    const { dom } = await createPickerHarness(false);
    const api = languageApi(dom);

    for (const { code } of api.options) {
      expect(api.direction(code), code).toBe(
        ['ar', 'fa', 'he', 'ur'].includes(code) ? 'rtl' : 'ltr',
      );
    }

    dom.window.close();
  });

  it('lets explicit About pathnames own the language ahead of query and storage hints', async () => {
    const english = await createPickerHarness(false, 'https://musixquare.com/en/about?lang=ko');
    english.dom.window.localStorage.setItem('mxqr-landing-lang', 'ja');
    english.dom.window.localStorage.setItem('musixquare-lang', 'ko');
    expect(languageApi(english.dom).resolve('ko')).toBe('en');
    english.dom.window.close();

    const japanese = await createPickerHarness(false, 'https://musixquare.com/ja/about?lang=en');
    japanese.dom.window.localStorage.setItem('mxqr-landing-lang', 'ko');
    expect(languageApi(japanese.dom).resolve('en')).toBe('ja');
    japanese.dom.window.close();
  });

  it.each([
    { path: '/about', appPreference: 'ko', browserLanguage: 'en-US', expected: 'ko' },
    { path: '/about.html', appPreference: 'ko', browserLanguage: 'en-US', expected: 'ko' },
    { path: '/about', appPreference: 'system', browserLanguage: 'ko-KR', expected: 'ko' },
    { path: '/about', appPreference: 'invalid', browserLanguage: 'ko-KR', expected: 'ko' },
    { path: '/about', appPreference: null, browserLanguage: 'ko-KR', expected: 'ko' },
  ])(
    'resolves $path from app preference $appPreference without reviving a stale static choice',
    async ({ path, appPreference, browserLanguage, expected }) => {
      const { dom } = await createPickerHarness(false, `https://musixquare.com${path}`);
      dom.window.localStorage.setItem('mxqr-landing-lang', 'ja');
      if (appPreference !== null) {
        dom.window.localStorage.setItem('musixquare-lang', appPreference);
      }
      Object.defineProperty(dom.window.navigator, 'languages', {
        configurable: true,
        value: [browserLanguage],
      });
      const replaceState = vi.spyOn(dom.window.history, 'replaceState');

      expect(languageApi(dom).resolve('en')).toBe(expected);
      expect(dom.window.localStorage.getItem('mxqr-landing-lang')).toBe('ja');
      expect(dom.window.localStorage.getItem('musixquare-lang')).toBe(appPreference);
      expect(dom.window.location.pathname).toBe(path);
      expect(replaceState).not.toHaveBeenCalled();
      dom.window.close();
    },
  );

  it('follows the app language on every other page', async () => {
    const { dom } = await createPickerHarness(false, 'https://musixquare.com/history');
    dom.window.localStorage.setItem('mxqr-landing-lang', 'ja');
    dom.window.localStorage.setItem('musixquare-lang', 'ko');
    expect(languageApi(dom).resolve('en')).toBe('ko');
    dom.window.close();
  });

  it('honors a valid legacy query on the shared About preview', async () => {
    const { dom } = await createPickerHarness(false, 'https://musixquare.com/about?lang=ko-KR');
    dom.window.localStorage.setItem('musixquare-lang', 'ja');
    expect(languageApi(dom).resolve('en')).toBe('ko');
    dom.window.close();
  });

  it('maps generic Norwegian URLs to the supported Bokmål locale', async () => {
    const norwegian = await createPickerHarness(false, 'https://musixquare.com/no/about');
    expect(languageApi(norwegian.dom).resolve('en')).toBe('nb');
    expect(languageApi(norwegian.dom).htmlLang('nb')).toBe('nb-NO');
    norwegian.dom.window.close();
  });

  it('renders locale counterparts as real links without carrying the legacy lang query', async () => {
    const { dom } = await createPickerHarness(
      false,
      'https://musixquare.com/ja/about?lang=ko&campaign=launch#features',
    );
    const options = [...dom.window.document.querySelectorAll<HTMLAnchorElement>('[data-lang-set]')];
    const english = options.find((option) => option.dataset.langSet === 'en');
    const korean = options.find((option) => option.dataset.langSet === 'ko');

    expect(options.every((option) => option.tagName === 'A')).toBe(true);
    expect(english?.getAttribute('href')).toBe('/en/about?campaign=launch#features');
    expect(korean?.getAttribute('href')).toBe('/ko/about?campaign=launch#features');

    dom.window.close();
  });

  it('persists the choice for the app without performing a soft URL rewrite', async () => {
    const { dom } = await createPickerHarness(false);
    const replaceState = vi.spyOn(dom.window.history, 'replaceState');
    const softChange = vi.fn();
    dom.window.addEventListener('mxqr:static-language-change', softChange);

    languageApi(dom).persist('ko');

    expect(Object.keys(dom.window.localStorage)).toEqual(['musixquare-lang']);
    expect(dom.window.localStorage.getItem('musixquare-lang')).toBe('ko');
    expect(replaceState).not.toHaveBeenCalled();
    expect(softChange).not.toHaveBeenCalled();
    expect(dom.window.location.pathname).toBe('/about');

    dom.window.close();
  });

  it('normalizes script-first Chinese and regional Portuguese and Dutch tags', async () => {
    const { dom } = await createPickerHarness(false);
    const api = languageApi(dom);

    expect(api.normalize('zh-Hans-TW')).toBe('zh-hans');
    expect(api.normalize('zh-Hant-CN')).toBe('zh-hant');
    expect(api.normalize('pt-PT')).toBe('pt-br');
    expect(api.normalize('nl-NL')).toBe('nl');
    expect(api.htmlLang('zh-hans')).toBe('zh-Hans');
    expect(api.locale('zh-hans')).toBe('zh_CN');
    expect(api.locale('zh-hant')).toBe('zh_TW');

    dom.window.close();
  });

  it('supports listbox arrow, Home, and End navigation without changing the selection', async () => {
    const { dom } = await createPickerHarness(false);
    const { document } = dom.window;
    const options = [...document.querySelectorAll<HTMLAnchorElement>('[data-lang-set]')];

    document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]')!.click();
    options[0].focus();
    options[0].dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { bubbles: true, key: 'End' }),
    );
    expect(document.activeElement).toBe(options.at(-1));
    expect(options[0].getAttribute('aria-selected')).toBe('true');

    options
      .at(-1)
      ?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
    expect(document.activeElement).toBe(options[0]);

    options[0].dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp' }),
    );
    expect(document.activeElement).toBe(options.at(-1));

    options
      .at(-1)
      ?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, key: 'Home' }));
    expect(document.activeElement).toBe(options[0]);

    dom.window.close();
  });

  it('scrolls only the menu, just far enough, to keep the option that keys reach in view', async () => {
    const { dom } = await createPickerHarness(false);
    const { document } = dom.window;
    const menu = document.querySelector<HTMLElement>('[data-static-lang-menu]')!;
    const options = [...menu.querySelectorAll<HTMLAnchorElement>('[data-lang-set]')];
    // 42 rows of 40px under 8px of padding, in a menu that shows 440px of them.
    const [padding, row, view] = [8, 40, 440];
    Object.defineProperty(menu, 'clientHeight', { value: view });
    options.forEach((option, index) => {
      Object.defineProperty(option, 'offsetTop', { value: padding + index * row });
      Object.defineProperty(option, 'offsetHeight', { value: row });
    });
    const press = (key: string): number => {
      document.activeElement!.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { bubbles: true, key }),
      );
      return menu.scrollTop;
    };

    document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]')!.click();
    options[0].focus();
    for (let index = 1; index < 10; index += 1) expect(press('ArrowDown')).toBe(0);
    expect(press('ArrowDown')).toBe(padding + 11 * row + padding - view);
    expect(press('End')).toBe(padding + options.length * row + padding - view);
    // A row that is already in view moves nothing.
    expect(press('ArrowUp')).toBe(padding + options.length * row + padding - view);
    expect(press('Home')).toBe(0);
    expect(press('ArrowUp')).toBe(padding + options.length * row + padding - view);

    dom.window.close();
  });

  it('opens as a sheet over a locked page on a phone held either way', async () => {
    const css = await readFile('public/static-language.css', 'utf8');
    const sheet = /@media ([^{]+?) \{\s*html\.static-lang-page-locked/u.exec(css)?.[1];
    expect(sheet).toBe('(max-width: 640px), (max-height: 480px)');

    const { dom } = await createPickerHarness(false);
    try {
      const queries: string[] = [];
      Object.defineProperty(dom.window, 'matchMedia', {
        value: (query: string) => {
          queries.push(query);
          return { matches: query === sheet };
        },
      });
      const { document } = dom.window;
      document.querySelector<HTMLButtonElement>('[data-static-lang-trigger]')!.click();
      expect(queries).toEqual([sheet]);
      expect(document.body.style.position).toBe('fixed');
    } finally {
      dom.window.close();
    }
  });

  it('opens below the fixed header on a low window', async () => {
    const css = await readFile('public/static-language.css', 'utf8');
    const menu = /\n\.static-lang-menu \{([^}]*)\}/u.exec(css)![1]!;
    const reserved = Number(/calc\(100vh - (\d+)px/u.exec(menu)![1]);
    const base = await readFile('public/editorial-base.css', 'utf8');
    // From the end of the page: its bottom space, the footer's, the button, the gap, the header.
    expect(base).toContain('padding-bottom: calc(80px + var(--safe-bottom));');
    expect(base).toContain('padding: 32px var(--pad-right) 32px var(--pad-left);');
    expect(css).toContain('min-height: 34px;');
    expect(css).toContain('bottom: calc(100% + 10px);');
    expect(base).toContain('--header-h: calc(60px + var(--safe-top));');
    expect(reserved).toBeGreaterThanOrEqual(80 + 32 + 34 + 10 + 60);
  });

  it('uses a viewport-fixed, touch-contained scroller on mobile', async () => {
    const css = await readFile('public/static-language.css', 'utf8');

    expect(css).toContain('position: fixed;');
    expect(css).toContain('overscroll-behavior-y: contain;');
    expect(css).toContain('touch-action: pan-y;');
    expect(css).toContain('-webkit-overflow-scrolling: touch;');
    expect(css).toContain('100dvh');
  });
});
