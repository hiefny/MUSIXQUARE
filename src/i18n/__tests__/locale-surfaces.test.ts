import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import { readFontStacks } from '../../../scripts/fonts/font-stacks.mts';
import { APP_FONT_SHEETS, SCRIPT_FONT_SHEET_BY_LANGUAGE } from '../app-font-contract.ts';
import { LANGUAGE_OPTIONS } from '../index.ts';
import { matchLanguage } from '../language-match.ts';
import { languageDirection } from '../locales.ts';

async function classicRuntime(outputPath: string): Promise<string> {
  const asset = CLASSIC_RUNTIME_ASSETS.find((candidate) => candidate.outputPath === outputPath);
  if (!asset) throw new Error(`Classic runtime is missing from the manifest: ${outputPath}`);
  return (await compileClassicRuntimeAsset(process.cwd(), asset)).code;
}

function sourceFile(source: string, fileName: string): ts.SourceFile {
  return ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function variableInitializer(source: string, fileName: string, name: string): ts.Expression {
  const root = sourceFile(source, fileName);
  let initializer: ts.Expression | undefined;

  function visit(node: ts.Node): void {
    if (
      !initializer &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer
    ) {
      initializer = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(root);
  if (!initializer) throw new Error(`Missing ${name} in ${fileName}`);
  return initializer;
}

function unwrapObject(initializer: ts.Expression, name: string): ts.ObjectLiteralExpression {
  let expression = initializer;
  if (
    ts.isCallExpression(expression) &&
    ts.isPropertyAccessExpression(expression.expression) &&
    expression.expression.expression.getText() === 'Object' &&
    expression.expression.name.text === 'freeze'
  ) {
    expression = expression.arguments[0];
  }
  if (!expression || !ts.isObjectLiteralExpression(expression)) {
    throw new Error(`${name} must be an object literal`);
  }
  return expression;
}

function propertyName(property: ts.ObjectLiteralElementLike): string {
  if (!property.name) throw new Error('Object entry is missing a property name');
  if (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
    return property.name.text;
  throw new Error(`Unsupported property name: ${property.name.getText()}`);
}

function objectKeys(initializer: ts.Expression, name: string): string[] {
  return unwrapObject(initializer, name).properties.map(propertyName);
}

function stringProperty(object: ts.ObjectLiteralExpression, name: string): string {
  const property = object.properties.find((entry) => propertyName(entry) === name);
  if (
    !property ||
    !ts.isPropertyAssignment(property) ||
    !ts.isStringLiteral(property.initializer)
  ) {
    throw new Error(`Missing string property ${name}`);
  }
  return property.initializer.text;
}

describe('locale surface parity', () => {
  it('keeps every public locale registry aligned with the app registry', async () => {
    const [
      appSource,
      bootstrapSource,
      landingBootstrapSource,
      landingI18nSource,
      staticSource,
      accountSource,
      noticeSource,
      maintenanceSource,
    ] = await Promise.all([
      readFile('src/i18n/index.ts', 'utf8'),
      readFile('browser/classic-runtime/bootstrap.ts', 'utf8'),
      classicRuntime('landing-bootstrap.js'),
      classicRuntime('landing-i18n.js'),
      classicRuntime('static-language.js'),
      // Compiled minified, like bootstrap.js, so its registry is read from its source
      // (src/ui/__tests__/account-complete.test.ts renders every copy from the compiled script).
      readFile('browser/classic-runtime/account-complete.ts', 'utf8'),
      readFile('browser/classic-runtime/notice-page.ts', 'utf8'),
      readFile('cloudflare/service-maintenance.ts', 'utf8'),
    ]);
    const expectedCodes = LANGUAGE_OPTIONS.map(({ code }) => code).sort();

    const lazyLocaleCodes = objectKeys(
      variableInitializer(appSource, 'src/i18n/index.ts', '_localeLoaders'),
      '_localeLoaders',
    );
    expect([...lazyLocaleCodes, 'en'].sort()).toEqual(expectedCodes);

    const bootstrapCodes = objectKeys(
      variableInitializer(
        bootstrapSource,
        'browser/classic-runtime/bootstrap.ts',
        'htmlLangByCode',
      ),
      'htmlLangByCode',
    );
    expect(bootstrapCodes.sort()).toEqual(expectedCodes);

    const landingBootstrapCodes = objectKeys(
      variableInitializer(landingBootstrapSource, 'landing-bootstrap.js', 'fallbackHtmlLang'),
      'fallbackHtmlLang',
    );
    expect(landingBootstrapCodes.sort()).toEqual(expectedCodes);

    const landingOgLocaleCodes = objectKeys(
      variableInitializer(landingI18nSource, 'landing-i18n.js', 'fallbackOgLocales'),
      'fallbackOgLocales',
    );
    const landingHtmlLanguageCodes = objectKeys(
      variableInitializer(landingI18nSource, 'landing-i18n.js', 'htmlLangs'),
      'htmlLangs',
    );
    expect(landingOgLocaleCodes.sort()).toEqual(expectedCodes);
    expect(landingHtmlLanguageCodes.sort()).toEqual(expectedCodes);

    // The lone windows: the sign-in window, the missing page and the page
    // without internet (src/ui/__tests__/notice-window.test.ts reads them).
    for (const [source, file, name, texts] of [
      [accountSource, 'browser/classic-runtime/account-complete.ts', 'translations', 8],
      [noticeSource, 'browser/classic-runtime/notice-page.ts', 'notFound', 3],
      [noticeSource, 'browser/classic-runtime/notice-page.ts', 'offline', 3],
    ] as const) {
      const table = unwrapObject(variableInitializer(source, file, name), name);
      expect(table.properties.map(propertyName).sort(), name).toEqual(expectedCodes);
      for (const property of table.properties) {
        const row = `${name} ${propertyName(property)}`;
        if (
          !ts.isPropertyAssignment(property) ||
          !ts.isArrayLiteralExpression(property.initializer)
        ) {
          throw new Error(`${row} must be an array literal`);
        }
        expect(property.initializer.elements, row).toHaveLength(texts);
        for (const entry of property.initializer.elements) {
          expect(ts.isStringLiteral(entry) && entry.text.trim().length > 0, row).toBe(true);
        }
      }
    }

    for (const name of ['localizedDescriptions', 'localizedTitles', 'localizedRetryLabels']) {
      const maintenanceCodes = objectKeys(
        variableInitializer(maintenanceSource, 'cloudflare/service-maintenance.ts', name),
        name,
      );
      expect(maintenanceCodes.sort(), name).toEqual(expectedCodes);
    }

    const staticOptions = variableInitializer(staticSource, 'static-language.js', 'OPTIONS');
    if (!ts.isArrayLiteralExpression(staticOptions)) throw new Error('OPTIONS must be an array');
    const optionRows = staticOptions.elements.map((entry) => {
      if (!ts.isObjectLiteralExpression(entry)) throw new Error('OPTIONS entry must be an object');
      return {
        code: stringProperty(entry, 'code'),
        htmlLang: stringProperty(entry, 'htmlLang'),
        locale: stringProperty(entry, 'locale'),
      };
    });
    expect(optionRows.map(({ code }) => code).sort()).toEqual(expectedCodes);
    expect(optionRows.map(({ code, htmlLang }) => ({ code, htmlLang }))).toEqual(
      LANGUAGE_OPTIONS.map(({ code, htmlLang }) => ({ code, htmlLang })),
    );
    for (const { locale } of optionRows) expect(locale).toMatch(/^[a-z]{2,3}_[A-Z]{2}$/);
    expect(new Set(optionRows.map(({ locale }) => locale)).size).toBe(optionRows.length);
  });

  // These scripts set the language before the first paint or without the app's
  // modules, so each carries its own copy of the app's matching rules.
  it.each([
    ['bootstrap.ts', 'matchLanguage'],
    ['static-language.ts', 'normalize'],
    ['landing-bootstrap.ts', 'normalizeFallback'],
    ['landing-i18n.ts', 'normalizeLocale'],
    ['editorial-pages.ts', 'normalizeEditorialLanguage'],
    ['../notice-window.ts', 'matchLanguage'],
  ])('matches a language tag in %s as the app does', async (file, name) => {
    const source = await readFile(`browser/classic-runtime/${file}`, 'utf8');
    const copy = new RegExp(
      `^( *)(?:function ${name}\\(|const ${name} = )[\\s\\S]*?\\n\\1\\};?$`,
      'mu',
    ).exec(source)?.[0];
    expect(copy).toBeDefined();
    const codes = new Set<unknown>(LANGUAGE_OPTIONS.map(({ code }) => code));
    const byCode = Object.fromEntries(LANGUAGE_OPTIONS.map(({ code }) => [code, code]));
    // What the copies read around them: the page's list of languages.
    const surroundings = {
      isAppLanguageCode: (code: unknown) => codes.has(code),
      optionByCode: byCode,
      fallbackHtmlLang: byCode,
      landingWindow: {},
      isLocaleCode: (code: unknown) => codes.has(code),
      EDITORIAL_LANGUAGE_CODES: codes,
      hasLanguage: (code: unknown) => codes.has(code),
    };
    const { outputText } = ts.transpileModule(copy!, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    });
    const match = Function(
      ...Object.keys(surroundings),
      `${outputText}\nreturn ${name};`,
    )(...Object.values(surroundings)) as (value: unknown) => string | null;
    for (const tag of [
      ...LANGUAGE_OPTIONS.flatMap(({ code, htmlLang }) => [code, htmlLang, `${code}-XX`]),
      ...['zh', 'zh-CN', 'zh-TW', 'zh_HK', 'zh-MO', 'zh-Hans-TW', 'zh-Hant-CN', 'zh-Latn'],
      ...['pt', 'pt-PT', 'pt_BR', 'ptx', 'in', 'in-ID', 'iw', 'iw-IL', 'no', 'no-NO', 'tl-PH'],
      ...[' KO-kr ', 'tlh', 'xx', 'xx-KR', 'system', '', null, undefined],
    ]) {
      expect(match(tag), String(tag)).toBe(matchLanguage(tag));
    }
  });

  it('applies every locale through the actual compiled bootstrap public DOM contract', async () => {
    const code = await classicRuntime('bootstrap.js');
    for (const { code: locale, htmlLang } of LANGUAGE_OPTIONS) {
      const dom = new JSDOM(
        '<!doctype html><html><head><link id="app-manifest" rel="manifest"></head><body></body></html>',
        {
          url: `https://musixquare.com/${locale}/`,
          runScripts: 'outside-only',
        },
      );
      try {
        dom.window.eval(code);
        expect(dom.window.document.documentElement.lang, locale).toBe(htmlLang);
        expect(dom.window.document.documentElement.dir, locale).toBe(
          ['ar', 'fa', 'he', 'ur'].includes(locale) ? 'rtl' : 'ltr',
        );
        expect(
          dom.window.document.querySelector('#app-manifest')?.getAttribute('href'),
          locale,
        ).toBe(`/manifests/${locale}.webmanifest`);
      } finally {
        dom.window.close();
      }
    }
  });

  it('keeps every app html language on a first-paint font stack with the app fonts', () => {
    // The stack each html lang and dir resolves to before any script runs;
    // font-stack-identity.test.ts pins the stacks themselves.
    const stacks = readFontStacks(process.cwd());
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      const stack = stacks.fontSans({ htmlLang, dir: languageDirection(code) });
      expect(stack, code).toEqual(
        expect.arrayContaining([
          'Inter',
          'MUSIXQUARE Hangul',
          'Noto Sans KR',
          'Noto Sans JP',
          'Noto Sans SC',
          'Noto Sans TC',
        ]),
      );
      expect(stack.at(-1), code).toBe('sans-serif');
    }
  });

  it('gives each UI language whose script Inter lacks its own app font sheet', async () => {
    expect(Object.keys(SCRIPT_FONT_SHEET_BY_LANGUAGE).sort()).toEqual([
      'ar',
      'bn',
      'fa',
      'gu',
      'he',
      'hi',
      'ja',
      'kn',
      'ko',
      'ml',
      'mr',
      'pa',
      'ta',
      'te',
      'th',
      'ur',
      'zh-hans',
      'zh-hant',
    ]);
    const sheetIds = new Set<string>(APP_FONT_SHEETS.map(({ id }) => id));
    for (const [code, sheet] of Object.entries(SCRIPT_FONT_SHEET_BY_LANGUAGE)) {
      expect(sheetIds.has(sheet), code).toBe(true);
    }
    // Inter draws the Latin, Cyrillic and Greek UIs alone.
    for (const code of ['en', 'ru', 'uk', 'bg', 'el', 'vi'] as const) {
      expect(SCRIPT_FONT_SHEET_BY_LANGUAGE[code], code).toBeUndefined();
    }

    // The app loads each of its sheets through one retryable loader.
    const source = await readFile('src/i18n/locale-fonts.ts', 'utf8');
    expect(source.match(/createRetryableStylesheet\(/gu)).toHaveLength(APP_FONT_SHEETS.length);
    expect(source.match(/import\('\.\.\/\.\.\/css\/fonts\//gu)).toHaveLength(
      APP_FONT_SHEETS.length,
    );
  });
});
