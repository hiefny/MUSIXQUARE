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
import { CARD, DOCKED, windowLengths } from './window-lengths.ts';

type Declarations = Readonly<Record<string, string>>;

const read = (path: string): string => readFileSync(path, 'utf8');
const CODES = LANGUAGE_OPTIONS.map(({ code }) => code);

/** The marks a sentence ends with; a dialog title carries none. */
const FINAL_MARK = /[.。।۔!?！？]$/u;

const app = postcss.parse(read('css/style.css'));
compileButtonColors(app);
const sheet = postcss.parse(read('public/notice-window.css'));

/** The app's window lengths at full size and at the smallest. */
const lengths = windowLengths(app);
const SIZES = [
  ['at full size', CARD],
  ['at its smallest', { squeeze: 100 }],
] as const;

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

/** A value of the app with its own tokens read in, as a window at full size has it. */
function plain(value: string | undefined): string {
  const tokens = declared(app, ':root');
  let text = lengths.at(value ?? '', CARD);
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
    for (const property of ['max-width', 'border-radius']) {
      for (const shape of [CARD, { dockX: 0.5 }, DOCKED]) {
        const wanted = lengths.at(
          box[property]!.replace('var(--radius-l)', plain('var(--radius-l)')),
          shape,
        );
        expect(lengths.at(notice[property]!, shape), property).toBe(wanted);
      }
    }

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
  });

  it.each(SIZES)("keeps the spaces and the button height of the app's dialog %s", (_, shape) => {
    const whole = shape === CARD;
    const padding = (value: string | undefined): Box => box(lengths.at(value ?? '', shape));
    const header = padding(declared(app, '.dialog-header').padding);
    const message = padding(declared(app, '.dialog-message').padding);
    const actions = padding(declared(app, '.dialog-actions').padding);
    const own = {
      title: padding(declared(sheet, '.notice-title').padding),
      message: padding(declared(sheet, '.notice-message').padding),
      actions: padding(declared(sheet, '.notice-actions').padding),
    };
    const rows = noticeRows(declared(sheet, '.notice')['grid-template-rows'], whole);
    // The rows: the space above, the title, the message, the space over the
    // button, the button, the space below.
    expect(rows).toHaveLength(6);
    expect(rows[0]! + own.title.top).toBe(header.top);
    expect([own.title.side, own.title.bottom]).toEqual([header.side, header.bottom]);
    expect([own.message.top, own.message.side]).toEqual([message.top, message.side]);
    expect(own.message.bottom + rows[3]!).toBe(message.bottom);
    expect([own.actions.top, own.actions.side]).toEqual([actions.top, actions.side]);
    // Only a card without a script gives up the space below too: the app's
    // window is at the edges of the screen by then.
    expect(own.actions.bottom + rows[5]!).toBe(whole ? actions.bottom : header.top);
    const pill = lengths.at(declared(app, '.dialog-primary')['min-height'] ?? '', shape);
    const smallest = declared(sheet, '.notice-action')['min-height'];
    expect(whole ? `${rows[4]!}px` : smallest).toBe(pill);
    expect(declared(sheet, '.notice-actions')['grid-row']).toBe('5');
  });

  it('gives up height only where the screen has no room, down to 12px from its edges', () => {
    const body = declared(sheet, 'body');
    expect(body).toMatchObject({
      height: '100dvh',
      display: 'flex',
      'flex-direction': 'column',
      'justify-content': 'center',
    });
    expect(lengths.at(body.padding!, CARD)).toBe('12px 24px');
    // A window the column may shrink, whose rows then share what is left. A
    // max-height would not reach the rows.
    const notice = declared(sheet, '.notice');
    expect(notice).toMatchObject({ display: 'grid', 'overflow-y': 'auto' });
    expect(lengths.at(notice['min-height']!, CARD)).toBe('0px');
    expect(notice).not.toHaveProperty('max-height');
    expect(declared(sheet, '.notice::before')).toEqual({ content: "''" });
  });

  it("goes to the edges of the screen like the app's windows, by its size alone", () => {
    const fit = read('src/ui/dialog-fit.ts');
    const narrow = Number(/const NARROW_SCREEN_PX = (\d+);/u.exec(fit)?.[1]);
    const across = `@media (max-width: ${narrow - 0.02}px)`;
    expect(across).toBe('@media (max-width: 359.98px)');
    expect(declared(sheet, 'body', across)).toEqual({ '--dialog-dock-x': '1' });
    // The shortest window, with one line of text, and 12px at both ends.
    const px = (value: string | undefined) => Number.parseFloat(value ?? '');
    const title = declared(sheet, '.notice-title');
    const message = declared(sheet, '.notice-message');
    const rows = noticeRows(declared(sheet, '.notice')['grid-template-rows'], true);
    const shortest =
      rows.reduce((height, row) => height + row, 0) +
      px(title['font-size']) * Number(title['line-height']) +
      box(title.padding).bottom +
      px(message['font-size']) * Number(message['line-height']) +
      box(message.padding).top +
      box(message.padding).bottom;
    const down = `@media (max-height: ${Math.ceil(shortest + 2 * 12) - 0.02}px)`;
    expect(down).toBe('@media (max-height: 229.98px)');
    expect(declared(sheet, 'body', down)).toEqual({ '--dialog-dock-y': '1' });
    // The space over the button takes what is left of the screen.
    const filled = declared(sheet, '.notice')['grid-template-rows']!.replace(
      / minmax\(0, 12px\)(.*) minmax\(calc.*$/u,
      ' minmax(0, 1fr)$1 0',
    );
    expect(declared(sheet, '.notice', down)).toEqual({ 'grid-template-rows': filled });

    // There it is a rectangle whose button leaves no gap.
    const at = (selector: string, property: string) =>
      lengths.at(declared(sheet, selector)[property]!, DOCKED);
    expect(at('body', 'padding')).toBe('0px 0px');
    expect([at('.notice', 'max-width'), at('.notice', 'min-height')]).toEqual(['100%', '100%']);
    expect(at('.notice-actions', 'padding')).toBe('0 0px');
    expect(at('.notice-action', 'border-radius')).toBe('0px');
    const either = `${across}, ${down.replace('@media ', '')}`;
    expect(declared(sheet, '.notice-action:active', either)).toEqual({ transform: 'none' });
    expect(declared(sheet, '.notice-action:focus-visible', either)).toEqual({
      'outline-color': 'white',
      'outline-offset': '-6px',
    });

    // The way there is a motion where the browser can move a number.
    expect(registered(sheet)).toEqual(registered(app));
    expect(registered(sheet)).toHaveLength(2);
    const duration = Number(/const DOCK_MOTION_MS = (\d+);/u.exec(fit)?.[1]) / 1000;
    const easing = /const DOCK_EASING = '([^']+)';/u.exec(fit)?.[1];
    const motion = `--dialog-dock-x ${duration}s ${easing}, --dialog-dock-y ${duration}s ${easing}`;
    expect(declared(sheet, 'body').transition).toBe(motion);
    expect(
      declared(sheet, 'body, .notice-action', '@media (prefers-reduced-motion: reduce)'),
    ).toEqual({ transition: 'none' });

    // The two notices of index.html follow the same sizes.
    const both = (part: string, condition: string) =>
      declared(app, `.bootstrap-failure${part}, .noscript-fallback${part}`, condition);
    expect(both('', across)).toEqual(declared(sheet, 'body', across));
    expect(both('', down)).toEqual(declared(sheet, 'body', down));
    expect(both(' .dialog', down)).toEqual(declared(sheet, '.notice', down));
    expect(both('', either)).toEqual({ '--press-scale': '1' });
    expect(declared(app, '.bootstrap-failure, .noscript-fallback').transition).toBe(motion);
  });

  it("repeats the app's primary button", () => {
    const button = declared(app, '.dialog-primary');
    const action = declared(sheet, '.notice-action');
    // A pill in the card, whose corners open on the way to the edges.
    const attached =
      '.is-docked .adaptive-action-group > :is(button, a), ' +
      '.is-docked .account-dialog-login-actions > :is(button, a)';
    expect(action['border-radius']).toBe(declared(app, attached)['border-radius']);
    expect(plain(button['border-radius'])).toBe('999px');
    for (const property of ['padding', 'font-size', 'font-weight', 'line-height', 'color']) {
      expect(action[property], property).toBe(plain(button[property]));
    }
    // No button here is ever dimmed or turns into one of another kind.
    expect(action.transition).toBe(
      plain(button.transition).replace(' color 0.2s ease, opacity 0.2s ease,', ''),
    );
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

const TEXT = ['font-size', 'font-weight', 'line-height'] as const;

interface Box {
  readonly top: number;
  readonly side: number;
  readonly bottom: number;
}

/** A padding shorthand of two or three lengths. */
function box(value: string | undefined): Box {
  const [top, side, bottom = top] = (value ?? '').split(' ').map((length) => {
    expect(length).toMatch(/^(?:0|[\d.]+px)$/u);
    return Number.parseFloat(length);
  });
  return { top: top!, side: side!, bottom: bottom! };
}

/** The rows' own heights in a card, at full size or at the smallest; 0 for a text row. */
function noticeRows(value: string | undefined, whole: boolean): number[] {
  const card = (value ?? '').replace(/calc\(([\d.]+px) \* var\(--dialog-card\)\)/gu, '$1');
  return [...card.matchAll(/minmax\(([^,]+),\s*([^)]+)\)|auto/gu)].map(
    ([, least, most]) => Number.parseFloat((whole ? most : least) ?? '0') || 0,
  );
}

/** The custom properties a sheet registers as numbers. */
function registered(root: Root): string[] {
  const found: string[] = [];
  root.walkAtRules('property', (rule) => {
    found.push(`${rule.params} { ${(rule.nodes ?? []).map(String).join('; ')} }`);
  });
  return found;
}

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
          .replace(/var\(--font-sans, ([^)]+)\)/u, '$1'),
      );
    expect(flat(inline)).toEqual(expected);
    expect(registered(inline)).toEqual(registered(sheet));
    expect(expected.length).toBeGreaterThan(15);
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
    expect(declared(app, '.bootstrap-failure .dialog, .noscript-fallback .dialog').animation).toBe(
      'none',
    );
  });

  it('gives up height like the windows outside the app, without a script', () => {
    const both = (part: string) =>
      declared(app, `.bootstrap-failure ${part}, .noscript-fallback ${part}`);
    const overlay = declared(app, '.bootstrap-failure, .noscript-fallback');
    expect(overlay['flex-direction']).toBe('column');
    // Clear of a phone's notch and home bar on every side but the one it fills.
    expect(overlay.padding).toBe(
      ['top', 'physical-right', 'bottom', 'physical-left']
        .map((side, index) => {
          const [room, axis] = index % 2 === 0 ? ['12px', 'y'] : ['24px', 'x'];
          return `calc((${room} + var(--safe-${side})) * (1 - var(--dialog-dock-${axis})))`;
        })
        .join(' '),
    );
    const notice = declared(sheet, '.notice');
    expect(both('.dialog')).toEqual({
      ...pick(notice, ['min-height', 'display', 'grid-template-rows', 'overflow-y']),
      animation: 'none',
    });
    expect(both('.dialog::before')).toEqual(declared(sheet, '.notice::before'));
    // The parts of the app's dialog, with the space the rows give taken out.
    const title = box(declared(sheet, '.notice-title').padding);
    const message = box(declared(sheet, '.notice-message').padding);
    const actions = box(lengths.at(declared(sheet, '.notice-actions').padding!, CARD));
    expect(both('.dialog-header')).toEqual({ 'padding-block-start': `${title.top}` });
    expect(both('.dialog-message')['padding-block-end']).toBe(`${message.bottom}px`);
    expect(both('.dialog-actions')).toEqual({
      'grid-row': declared(sheet, '.notice-actions')['grid-row'],
      'margin-top': '0',
      'padding-block-end': 'var(--dialog-home-bar)',
    });
    expect(lengths.at('var(--dialog-home-bar)', CARD)).toBe(`${actions.bottom}px`);
    expect(both('.dialog-primary')).toEqual(
      pick(declared(sheet, '.notice-action'), ['min-height', 'border-radius']),
    );
  });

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
