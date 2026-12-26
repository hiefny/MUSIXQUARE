/**
 * The lone windows outside the app: the start failure and the script-off
 * notice in index.html, the sign-in window, the missing page, the page without
 * internet and the maintenance page. Each is one notice in the look of the
 * app's own dialog, in the visitor's language (owner decision 2026-12-27).
 *
 * index.html draws its two with css/style.css. The others cannot load that
 * sheet, so public/notice-window.css repeats the dialog and
 * cloudflare/service-maintenance.ts holds that sheet once more, inline: while
 * the service is paused no other file can be asked for. This file holds the
 * copies together.
 */

import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import postcss, {
  type AtRule,
  type ChildNode,
  type Container,
  type Root,
  type Rule,
} from 'postcss';
import { beforeAll, describe, expect, it } from 'vitest';
import { accountSignInProblemPage } from '../../../cloudflare/account-auth.ts';
import { serviceMaintenancePreviewResponse } from '../../../cloudflare/service-maintenance.ts';
import { compileButtonColors } from '../../../scripts/button-colors.mts';
import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import { APP_DICTIONARIES } from '../../i18n/catalogs.ts';
import { LANGUAGE_OPTIONS } from '../../i18n/locales.ts';

type Declarations = Readonly<Record<string, string>>;

const read = (path: string): string => readFileSync(path, 'utf8');
const CODES = LANGUAGE_OPTIONS.map(({ code }) => code);

/** The marks a sentence ends with; a dialog title carries none. */
const FINAL_MARK = /[.。।۔!?！？]$/u;

const app = postcss.parse(read('css/style.css'));
compileButtonColors(app);
const sheet = postcss.parse(read('public/notice-window.css'));

const oneLine = (value: string): string => value.replace(/\s+/gu, ' ').trim();
const selectorOf = (rule: Rule): string => rule.selectors.map(oneLine).join(', ');

/** The at-rules around a rule, but for the cascade layers of css/style.css. */
function conditionsOf(rule: Rule): string {
  const conditions: string[] = [];
  let parent: Container | undefined = rule.parent as Container | undefined;
  while (parent && parent.type !== 'root') {
    const { name, params } = parent as AtRule;
    if (name !== 'layer') conditions.unshift(`@${name} ${oneLine(params)}`);
    parent = parent.parent as Container | undefined;
  }
  return conditions.join(' ');
}

/** What the rules with exactly this selector declare, later ones over earlier. */
function declared(root: Root, selector: string, condition = ''): Declarations {
  const values: Record<string, string> = {};
  let found = false;
  root.walkRules((rule) => {
    if (selectorOf(rule) !== selector || conditionsOf(rule) !== condition) return;
    found = true;
    rule.each((node: ChildNode) => {
      if (node.type === 'decl') values[node.prop] = oneLine(node.value);
    });
  });
  expect(found, `${condition} ${selector}`).toBe(true);
  return values;
}

/** A value of the app with its own tokens read in. */
function plain(value: string | undefined): string {
  const tokens = declared(app, ':root');
  let text = value ?? '';
  while (text.includes('var(')) {
    const next = text.replace(/var\((--[\w-]+)\)/gu, (whole, token: string) => {
      return tokens[token] ?? whole;
    });
    if (next === text) break;
    text = next;
  }
  return text;
}

function pick(values: Declarations, properties: readonly string[]): Record<string, string> {
  return Object.fromEntries(properties.map((property) => [property, values[property] ?? '(none)']));
}

const COLORS = [
  '--bg',
  '--surface-1',
  '--text-main',
  '--text-sub',
  '--primary',
  '--primary-filled',
  '--primary-filled-hover',
] as const;

describe('the shared sheet of the lone windows', () => {
  it("repeats the size and the text of the app's dialog", () => {
    const box = declared(app, '.dialog');
    const notice = declared(sheet, '.notice');
    expect(notice['clip-path']).toBe(box['clip-path']);
    expect(notice['--dialog-squircle-corner']).toBe(box['--dialog-squircle-corner']);
    expect(notice['max-width']).toBe(declared(app, '.dialog:not(.language-dialog)')['max-width']);
    expect(notice['border-radius']).toBe('var(--radius-l)');
    expect(declared(sheet, ':root')['--radius-l']).toBe(plain(box['border-radius']));

    const title = { ...declared(app, '.dialog-header'), ...declared(app, '.dialog-title') };
    expect(pick(declared(sheet, '.notice-title'), TEXT)).toEqual({
      ...Object.fromEntries(TEXT.map((property) => [property, plain(title[property])])),
    });
    const message = declared(app, '.dialog-message');
    expect(pick(declared(sheet, '.notice-message'), [...TEXT, 'color'])).toEqual({
      ...Object.fromEntries(TEXT.map((property) => [property, plain(message[property])])),
      'font-weight': plain('var(--font-weight-body)'),
      color: message.color,
    });
    expect(declared(sheet, '.notice-actions').padding).toBe(
      declared(app, '.dialog-actions').padding,
    );
  });

  it("repeats the app's primary button", () => {
    const button = declared(app, '.dialog-primary');
    const action = declared(sheet, '.notice-action');
    for (const property of [
      'border-radius',
      'min-height',
      'padding',
      'font-size',
      'font-weight',
      'line-height',
      'transition',
      'color',
    ]) {
      expect(action[property], property).toBe(plain(button[property]));
    }
    expect(action.background).toBe(button.background);
    // No tracking of its own: the app's button label has none.
    expect(plain(button['letter-spacing'])).toBe('normal');
    expect(declared(sheet, '.notice-action', '@media (max-width: 360px)').padding).toBe(
      `0 ${declared(app, '.dialog-primary, .dialog-secondary', '@media (max-width: 360px)')['padding-inline']}`,
    );
    const pressed = declared(sheet, '.notice-action:active');
    expect(pressed.transform).toBe(`scale(${plain('var(--press-scale)')})`);
    expect(pressed.background).toBe('var(--primary-filled-hover)');
    expect(plain('var(--primary-filled-press)')).toBe(plain('var(--primary-filled-hover)'));
  });

  it("repeats the app's colours in both themes and in high contrast", () => {
    const appDark = declared(app, ':root');
    const appLight = declared(app, "html[data-theme='light']");
    const dark = declared(sheet, ':root');
    const light = declared(sheet, ":root[data-theme='light']");
    expect(pick(dark, COLORS)).toEqual(pick(appDark, COLORS));
    expect(dark['color-scheme']).toBe('dark');
    expect(pick({ ...dark, ...light }, COLORS)).toEqual(pick({ ...appDark, ...appLight }, COLORS));
    expect(light['color-scheme']).toBe('light');

    // Asked for in the app, and by the device unless the app says "normal".
    const more = '@media (prefers-contrast: more)';
    for (const [selectors, condition] of [
      [["[data-contrast='more']", "[data-theme='light'][data-contrast='more']"], ''],
      [
        [":not([data-contrast='normal'])", "[data-theme='light']:not([data-contrast='normal'])"],
        more,
      ],
    ] as const) {
      const [darkRule, lightRule] = selectors;
      const appHigh = { ...appDark, ...declared(app, `html${darkRule}`, condition) };
      const high = { ...dark, ...declared(sheet, `:root${darkRule}`, condition) };
      expect(pick(high, COLORS), darkRule).toEqual(pick(appHigh, COLORS));
      expect(
        pick({ ...high, ...light, ...declared(sheet, `:root${lightRule}`, condition) }, COLORS),
        lightRule,
      ).toEqual(
        pick({ ...appHigh, ...appLight, ...declared(app, `html${lightRule}`, condition) }, COLORS),
      );
    }
  });

  it("keeps the app's keyboard ring, hover gate and forced colours", () => {
    expect(declared(sheet, '.notice-action:focus-visible')).toEqual({
      outline: '2px solid var(--primary)',
      'outline-offset': '2px',
    });
    expect(declared(sheet, ':where(html[data-hover-pointer]) .notice-action:hover')).toEqual({
      background: 'var(--primary-filled-hover)',
    });
    expect(declared(sheet, '.notice', '@media (forced-colors: active)')).toEqual(
      declared(app, '.dialog', '@media (forced-colors: active)'),
    );
  });
});

const TEXT = ['padding', 'font-size', 'font-weight', 'line-height'] as const;

/** Every rule of a sheet as `conditions | selector | declarations`, in order. */
function flat(root: Root): string[] {
  const rules: string[] = [];
  root.walkRules((rule) => {
    const values: string[] = [];
    rule.each((node: ChildNode) => {
      if (node.type === 'decl') values.push(`${node.prop}: ${oneLine(node.value)}`);
    });
    const text = values.join('; ').replace(/\(\s+/gu, '(').replace(/\s+\)/gu, ')');
    rules.push(`${conditionsOf(rule)} | ${selectorOf(rule)} | ${text}`);
  });
  return rules;
}

/** The maintenance page as a browser in this language and country gets it. */
async function maintenancePage(language: string): Promise<Document> {
  const response = serviceMaintenancePreviewResponse(
    new Request('https://musixquare.com/', {
      headers: { Accept: 'text/html', 'Accept-Language': language },
    }),
  );
  return new JSDOM(await response.text()).window.document;
}

describe('the maintenance page', () => {
  it('holds the shared sheet inline, rule by rule', async () => {
    const page = await maintenancePage('en');
    const inline = postcss.parse(page.querySelector('style')?.textContent ?? '');
    // No script runs on the page: the device says which theme and contrast,
    // the device draws the letters, no text waits for a face, and nothing
    // tells a mouse from a finger, so the button has no hover look.
    const light = '@media (prefers-color-scheme: light)';
    const more = '@media (prefers-contrast: more)';
    const expected = flat(sheet)
      .filter(
        (rule) =>
          !/notice-text-wait|data-mxqr-fonts|data-hover-pointer|data-contrast='more'/u.test(rule),
      )
      .map((rule) =>
        rule
          .replace(` | :root[data-theme='light'] | `, `${light} | :root | `)
          .replace(`${more} | :root:not([data-contrast='normal']) | `, `${more} | :root | `)
          .replace(
            `${more} | :root[data-theme='light']:not([data-contrast='normal']) | `,
            `${more} and (prefers-color-scheme: light) | :root | `,
          )
          .replace(' --radius-l: 32px;', '')
          .replace('var(--radius-l)', '32px')
          .replace(/var\(--font-sans, ([^)]+)\)/u, '$1'),
      );
    expect(flat(inline)).toEqual(expected);
    expect(expected.length).toBeGreaterThan(20);
  });

  it.each(CODES)('names itself and offers another try in %s', async (code) => {
    const option = LANGUAGE_OPTIONS.find((candidate) => candidate.code === code);
    const page = await maintenancePage(option?.htmlLang ?? '');
    expect(page.documentElement.lang.toLowerCase()).toBe(code);
    const title = page.querySelector('main.notice > h1.notice-title')?.textContent ?? '';
    expect(title).not.toBe('');
    expect(title).not.toMatch(FINAL_MARK);
    expect(page.querySelector('main.notice > p.notice-message')?.textContent).toBeTruthy();
    const action = page.querySelector('main.notice > .notice-actions > a.notice-action');
    expect(action?.textContent).toBe(APP_DICTIONARIES[code]['common.retry']);
    // The same address once more, without a script.
    expect(action?.getAttribute('href')).toBe('');
    expect(page.querySelector('script, link, img, svg')).toBeNull();
  });
});

describe('the start failure and the script-off notice', () => {
  // Parsed as without scripts, so what <noscript> holds is markup too.
  const index = new JSDOM(read('index.html')).window.document;

  it.each([
    ['the start failure', index.querySelector('#bootstrap-failure')],
    ['the script-off notice', index.querySelector('body > noscript > .noscript-fallback')],
  ] as const)("draws %s with the parts of the app's dialog", (_name, notice) => {
    const dialog = notice?.querySelector(':scope > .dialog');
    const title = dialog?.querySelector(':scope > .dialog-header > .dialog-title');
    expect(title?.textContent).toMatch(/\S/u);
    expect(title?.textContent?.trim()).not.toMatch(FINAL_MARK);
    expect(dialog?.querySelector(':scope > p.dialog-message')?.textContent).toMatch(/\S/u);
    const form = dialog?.querySelector(':scope > form.dialog-actions.adaptive-action-group');
    // Another request for the page, with no script needed.
    expect(form?.getAttribute('method')).toBe('get');
    const button = form?.querySelector(':scope > button.dialog-primary');
    expect(button?.getAttribute('type')).toBe('submit');
    expect(button?.getAttribute('data-i18n')).toBe('common.retry');
  });

  it('places both in the middle of a plain page, without an entrance', () => {
    expect(declared(app, '.bootstrap-failure, .noscript-fallback')).toMatchObject({
      position: 'fixed',
      inset: '0',
      'align-items': 'center',
      'justify-content': 'center',
      background: 'var(--bg)',
    });
    expect(declared(app, '.noscript-fallback')).toEqual({ display: 'flex' });
    expect(declared(app, '.bootstrap-failure .dialog, .noscript-fallback .dialog')).toEqual({
      'max-height': '100%',
      'overflow-y': 'auto',
      animation: 'none',
    });
  });

  it.each([
    ['.dialog-header', 'padding-block-start', '.notice-title', 'padding-top'],
    ['.dialog-message', 'padding-block-end', '.notice-message', 'padding-bottom'],
    ['.dialog-actions', 'padding-block-end', '.notice-actions', 'padding-bottom'],
    ['.dialog-actions > button', 'min-height', '.notice-action', 'min-height'],
  ] as const)(
    'tightens %s on a short screen like every such window',
    (part, property, own, ownProperty) => {
      const short = '@media (max-height: 480px)';
      const values = new Map<string, string>();
      app.walkRules((rule) => {
        if (conditionsOf(rule) !== short) return;
        rule.each((node: ChildNode) => {
          if (node.type !== 'decl' || node.prop !== property) return;
          for (const selector of rule.selectors) values.set(oneLine(selector), oneLine(node.value));
        });
      });
      const value = declared(sheet, own, short)[ownProperty];
      expect(value).toMatch(/^\d+px$/u);
      for (const box of ['#dialog-overlay', '.bootstrap-failure', '.noscript-fallback']) {
        expect(values.get(`${box} ${part}`), box).toBe(value);
      }
    },
  );

  it("reads the device's light theme where no script can read the app's", () => {
    const noscript = postcss.parse(read('public/noscript.css'));
    const light = '@media (prefers-color-scheme: light)';
    const appLight = { ...declared(app, ':root'), ...declared(app, "html[data-theme='light']") };
    const own = declared(noscript, 'html', light);
    expect(pick({ ...declared(app, ':root'), ...own }, COLORS)).toEqual(pick(appLight, COLORS));
    expect(own['color-scheme']).toBe('light');
    const more = '@media (prefers-contrast: more)';
    const appHigh = {
      ...appLight,
      ...declared(app, "html:not([data-contrast='normal'])", more),
      ...declared(app, "html[data-theme='light']", ''),
      ...declared(app, "html[data-theme='light']:not([data-contrast='normal'])", more),
    };
    expect(
      pick(
        {
          ...declared(app, ':root'),
          ...declared(app, "html:not([data-contrast='normal'])", more),
          ...own,
          ...declared(noscript, 'html', `${light} and (prefers-contrast: more)`),
        },
        COLORS,
      ),
    ).toEqual(pick(appHigh, COLORS));
    // The build raises the weight of every selector of css/style.css.
    noscript.walkDecls((declaration) => {
      expect(declaration.important, declaration.toString()).toBe(true);
    });
  });
});

const OFFLINE_PAGE = /const OFFLINE_PAGE = `([\s\S]*?)`;/u.exec(
  read('browser/service-worker.ts'),
)?.[1];
const scripts = new Map<string, string>();

beforeAll(async () => {
  for (const outputPath of ['notice-page.js', 'account-complete.js']) {
    const asset = CLASSIC_RUNTIME_ASSETS.find((candidate) => candidate.outputPath === outputPath);
    if (!asset) throw new Error(`${outputPath} is missing from the manifest.`);
    scripts.set(outputPath, (await compileClassicRuntimeAsset(process.cwd(), asset)).code);
  }
});

interface Visit {
  readonly saved?: string;
  readonly browser?: readonly string[];
  readonly url?: string;
  readonly script?: string;
}

/** One of the lone pages after its script ran for a visitor. */
function open(html: string, visit: Visit = {}): JSDOM {
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    url: visit.url ?? 'https://musixquare.com/zz-missing',
  });
  Object.defineProperty(dom.window.navigator, 'languages', { value: visit.browser ?? ['en'] });
  if (visit.saved) dom.window.localStorage.setItem('musixquare-lang', visit.saved);
  dom.window.eval(scripts.get(visit.script ?? 'notice-page.js') ?? '');
  return dom;
}

const text = (dom: JSDOM, id: string): string =>
  dom.window.document.getElementById(id)?.textContent ?? '';

describe('the missing page and the page without internet', () => {
  const missing = read('public/404.html');
  const offline = OFFLINE_PAGE ?? '';

  it('share one markup', () => {
    const shape = (html: string) => {
      const { document } = new JSDOM(html).window;
      return {
        files: [...document.querySelectorAll('script, link')].map((element) => element.outerHTML),
        robots: document.querySelector('meta[name="robots"]')?.getAttribute('content'),
        body: [...document.body.querySelectorAll('*')].map(
          (element) => `${element.tagName}#${element.id}.${element.className}`,
        ),
      };
    };
    expect(shape(offline)).toEqual(shape(missing));
    expect(shape(missing).files).toEqual([
      '<script src="/events/theme.js"></script>',
      '<link rel="stylesheet" href="/notice-window.css">',
      '<script src="/notice-page.js" defer=""></script>',
    ]);
  });

  it.each(CODES)('speak %s in full', async (code) => {
    const option = LANGUAGE_OPTIONS.find((candidate) => candidate.code === code);
    const lost = open(missing, { saved: code });
    const away = open(offline, { saved: code });
    const signIn = open(await accountSignInProblemPage('error', 400).text(), {
      saved: code,
      script: 'account-complete.js',
    });
    for (const dom of [lost, away]) {
      const { document } = dom.window;
      expect(document.documentElement.lang).toBe(option?.htmlLang);
      expect(document.documentElement.dir).toBe(
        ['ar', 'fa', 'he', 'ur'].includes(code) ? 'rtl' : 'ltr',
      );
      expect(text(dom, 'notice-title')).not.toBe('');
      expect(text(dom, 'notice-title')).not.toMatch(FINAL_MARK);
      expect(text(dom, 'notice-message')).not.toBe('');
      expect(document.title).toBe(`${text(dom, 'notice-title')} · MUSIXQUARE`);
    }
    if (code !== 'en') {
      const english = new JSDOM(missing).window.document;
      expect(text(lost, 'notice-title')).not.toBe(
        english.getElementById('notice-title')?.textContent,
      );
    }
    // The words the app and the sign-in window already use.
    expect(text(away, 'notice-message')).toBe(APP_DICTIONARIES[code]['app.start_failed_hint']);
    expect(text(away, 'notice-action')).toBe(APP_DICTIONARIES[code]['common.retry']);
    expect(text(lost, 'notice-action')).toBe(text(signIn, 'account-complete-close'));
    for (const dom of [lost, away, signIn]) dom.window.close();
  });

  it('hold the English themselves, for a browser without scripts', () => {
    for (const html of [missing, offline]) {
      const before = new JSDOM(html);
      const after = open(html);
      for (const id of ['notice-title', 'notice-message', 'notice-action']) {
        expect(text(before, id)).toBe(text(after, id));
      }
      expect(before.window.document.title).toBe(after.window.document.title);
    }
  });

  it("read the address first, then the app's language, then the browser's", () => {
    const lang = (visit: Visit) => open(missing, visit).window.document.documentElement.lang;
    const address = 'https://musixquare.com/ja/zz-missing';
    expect(lang({ url: address, saved: 'ko', browser: ['fr'] })).toBe('ja');
    expect(lang({ saved: 'ko', browser: ['fr'] })).toBe('ko');
    expect(lang({ saved: 'system', browser: ['xx', 'fr-CA', 'ko'] })).toBe('fr');
    expect(lang({ browser: ['xx'] })).toBe('en');
    // A first part that only looks like a language names none.
    expect(lang({ url: 'https://musixquare.com/toString/x', browser: ['de'] })).toBe('de');
  });

  it('lead back to the app, or load the same address again', () => {
    const lost = open(missing).window;
    const back = lost.document.getElementById('notice-action');
    expect(back?.getAttribute('href')).toBe('/');
    const toApp = new lost.MouseEvent('click', { bubbles: true, cancelable: true });
    // jsdom follows no link: only what the script does with the click matters.
    const heldBack: boolean[] = [];
    back?.addEventListener('click', (event) => {
      heldBack.push(event.defaultPrevented);
      event.preventDefault();
    });
    back?.dispatchEvent(toApp);
    expect(heldBack).toEqual([false]);

    // The address may carry a claim after its "#", which a link to the same
    // address would drop: the script loads the page again instead.
    const away = open(offline, { url: 'https://musixquare.com/#zz-kept' }).window;
    const again = new away.MouseEvent('click', { bubbles: true, cancelable: true });
    away.document.getElementById('notice-action')?.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(true);
    expect(away.location.hash).toBe('#zz-kept');
  });
});
