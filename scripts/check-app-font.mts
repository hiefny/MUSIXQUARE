#!/usr/bin/env node
/**
 * The app font guard (npm run guard:font-assets, and guard:font-build with
 * --dist after a build).
 *
 * The app draws text with Inter, MUSIXQUARE Hangul (its own subsets of
 * Pretendard, owner decision 2026-11-02) and Noto only, from one font stack
 * shared by the Korean and English UIs, and its font owner
 * src/i18n/locale-fonts.ts is the only code that loads the font sheets.
 * Source checks:
 * - the Inter and Noto Sans KR files kept from Google match
 *   fonts/font-sources.json (Noto Sans KR without its Korean locl lookup),
 *   and so does the full Inter (fonts/inter-full.ttf), which must be the
 *   build of the Inter subsets (the same outlines and advances of every code
 *   point they map, at the default and every corner of the opsz and wght
 *   axes);
 *   the app faces in fonts/app/ match fonts/app-faces.json, each a copy of
 *   its input with the line box of src/i18n/font-metrics.ts in hhea and the
 *   OS/2 typo metrics (USE_TYPO_METRICS set), the input's win metrics, valid
 *   checksums and no other change but, in Inter's latin face, the digits
 *   0-9 mapped to Inter's tabular glyphs; Inter's symbol faces in
 *   fonts/app/inter-symbols/ match fonts/inter-symbol-faces.json, each a
 *   subset of the full Inter holding the symbols the Google subsets lack
 *   (owner decisions 2026-11-17 and 2026-11-18), with the Inter line box
 *   baked in, a glyf table that holds bytes and Inter's own name; the Hangul
 *   faces in fonts/app/hangul/ match fonts/hangul-faces.json, each a subset
 *   of Pretendard with its own name, its source's line box and Hangul only;
 *   and css/fonts/app/ is exactly the output of its generator;
 * - every face is self-hosted: one sheet-relative url() of a committed WOFF2
 *   file under fonts/, never local(), a remote URL or a second source;
 * - every Inter, Hangul and CJK face carries the metric descriptors of
 *   src/i18n/font-metrics.ts (the Hangul faces their files' own box), and
 *   the script faces carry none;
 * - the stacks: text takes its family from the app's stacks (a literal list
 *   only in the recorded LITERAL_FONT_FAMILY_RULES); every stack (the body's
 *   and each declaration that reads one) is the same in the Korean and
 *   English UIs under every Han order, and names every app family, Inter
 *   ahead of MUSIXQUARE Hangul ahead of the CJK families;
 * - no app rule applies in only one of the Korean and English UIs, whatever
 *   it sets, but the recorded KOREAN_ENGLISH_COPY_RULES for translated copy;
 *   no rule turns Inter's contextual alternates off; css/app.css and its
 *   imports declare no @font-face;
 * - one source per script: Latin, Cyrillic and Greek that Inter draws come
 *   only from Inter, Hangul MUSIXQUARE Hangul draws only from it, the Hangul
 *   it lacks that Noto Sans KR draws only from KR, kana Noto Sans JP draws
 *   only from JP (by block or by Unicode Script), in every stack of every UI;
 * - coverage: every non-PUA character Pretendard drew, every character of
 *   the catalogs and index.html, the KS X 1001 repertoire and the visible
 *   text-presentation symbols of the punctuation, letterlike, arrow, math,
 *   technical, geometric, symbol, dingbat and CJK punctuation blocks resolves
 *   by cmap to a self-hosted face in every stack, except the recorded list in
 *   scripts/fonts/uncovered-code-points.txt, which must name exactly the gaps
 *   (a device font picked by page language draws those, so a new gap is a
 *   new difference between the Korean and English UIs);
 * - no Pretendard by name in the app (the Hangul faces carry their own
 *   name), no Pretendard runtime, no service worker font group, and no font
 *   preload in any HTML;
 * - the pages outside the app: public/web-fonts/stacks.css resolves
 *   --font-sans like the app in every UI language and Han order, and
 *   declares no face; every switched page (scripts/lib/public-font-pages.mts
 *   PUBLIC_FONT_PAGES) links the shared sheets and no other font, its sheets
 *   and inline styles declare no face, set no stack and name families only
 *   for code and the recorded brand labels, it reads the app's
 *   --font-sans in each of its languages, and it tells Korean and English
 *   apart only in the recorded copy rules, never by tracking; the sheets of
 *   the pages the App Worker renders (PUBLIC_WORKER_FONT_PAGES) are held to
 *   the same rules; every page source (the app document, public/ and the
 *   workshop pages) is a switched page or a recorded exception
 *   (PUBLIC_FONT_PAGE_EXCLUSIONS, each with its reason) that
 *   links none of the shared sheets, and the sheet of the exception whose
 *   script adds them (the sign-in completion page) is held to the same
 *   sheet rules and stacks;
 * - what the public-page font train retired stays retired
 *   (scripts/lib/font-retirement.mts): nothing a page, the app or a Worker
 *   ships loads or names Pretendard as a font but the recorded places (text
 *   that credits it may stay), the only Pretendard files are the Hangul
 *   source, the share-image files and the licence, and the deployed copy,
 *   the Pretendard sheets, the Noto Sans Cyrillic and Greek files and the
 *   unshipped faces of the generator inputs are gone.
 * The initial transfer budget (scripts/check-initial-transfer-budget.mts)
 * holds the eager font bytes at 0, fonts of eager stylesheets included.
 * --dist adds the built output: no font in the initial graph of the app
 * document or its localized copies, each of the 17 app sheets its own lazy
 * CSS asset with the expected descriptors and root-relative WOFF2 files, the built
 * Inter and CJK faces equal to their baked copies, the built Inter symbol faces
 * to fonts/app/inter-symbols/ and the built Hangul faces to
 * fonts/app/hangul/, no font sheet or file in
 * the service worker's install manifests (which do install the font owner
 * chunk itself), every About copy linking the shared sheets (rest.css in
 * the head where its language needs it) and every other switched page
 * linking them as its source does, every built page coming from a switched
 * page or a recorded exception, nothing retired in the build (no
 * Pretendard file but the share-image subset, no retired folder, no built
 * copy of a retired or generator-input sheet, and no built text that loads
 * or names Pretendard as a font), and the public pages' sheets:
 * dist/web-fonts/ holds exactly first.css and rest.css, the concatenations
 * of the built app sheets of their group (src/i18n/public-font-contract.ts)
 * whose every font file is built, and stacks.css, the authored file, none of
 * which the app documents link.
 */

import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss, { type Rule } from 'postcss';
import { CLASSIC_RUNTIME_ASSETS, compileClassicRuntimeAsset } from './classic-runtime-assets.ts';
import { findStaleFontSheets } from './fonts/build-font-sheets.mts';
import {
  APP_FACE_FAMILIES,
  HANGUL_FACES_DIRECTORY,
  HANGUL_FAMILY,
  fontCodePoints,
  openFontFile,
  verifyAppFaces,
  verifyHangulFaces,
  verifyShippedFontFiles,
} from './fonts/font-files.mts';
import {
  INTER_SYMBOL_FACES_DIRECTORY,
  verifyInterSymbolFaces,
} from './fonts/inter-symbol-faces.mts';
import { readFaceResolver, readFontStacks, type FaceResolver } from './fonts/font-stacks.mts';
import {
  appFaceMetrics,
  declaresFontFace,
  disablesContextualAlternates,
  faceDescriptorMismatches,
  faceSourceProblems,
  fontFaceSheets,
  fontPreloadHrefs,
  initialAssetUrls,
  KOREAN_ENGLISH_COPY_RULES,
  ksX1001CodePoints,
  languageSplitTests,
  localDistAssetPath,
  parseCodePointList,
  stackCoverageGaps,
  stackOrderProblems,
  textSymbolCodePoints,
  woff2Urls,
} from './lib/app-font-guard.mts';
import { builtAssetStem } from './public-font-sheets.mts';
import {
  GENERATOR_INPUT_SHEETS,
  PRETENDARD_ALLOWLIST,
  PRETENDARD_FILE_ALLOWLIST,
  RETIRED_FONT_PATHS,
  pretendardFontReferences,
  pretendardMentions,
  retiredBuildFiles,
  unshippedFaceFiles,
} from './lib/font-retirement.mts';
import {
  inlineStyles,
  listPageSources,
  PUBLIC_FONT_PAGE_EXCLUSIONS,
  PUBLIC_FONT_PAGES,
  PUBLIC_KOREAN_ENGLISH_COPY_RULES,
  PUBLIC_LITERAL_FONT_FAMILIES,
  PUBLIC_WORKER_FONT_PAGES,
  publicFontCssProblems,
  publicFontLinkProblems,
  type PublicFontPage,
  unlistedBuiltPages,
  unlistedPageSources,
} from './lib/public-font-pages.mts';
import { APP_FONT_SHEETS } from '../src/i18n/app-font-contract.ts';
import { LANGUAGE_OPTIONS, languageDirection } from '../src/i18n/locales.ts';
import { PUBLIC_FONT_SHEET_GROUPS, restFontSheetInHead } from '../src/i18n/public-font-contract.ts';
import { PUBLIC_FONT_SHEET_URLS } from '../src/i18n/public-font-urls.ts';
import { SERVICE_WORKER_SOURCE_PATH } from './service-worker-asset.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distMode = process.argv.includes('--dist');
const failures: string[] = [];

function check(condition: boolean, message: string): void {
  if (!condition) failures.push(message);
}

function hex(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

async function collectFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await collectFiles(target)));
    else files.push(target);
  }
  return files;
}

// The source the Hangul faces are cut from, and what Pretendard drew for the
// coverage requirement. No page loads it.
const PRETENDARD_SOURCE = path.join(repoRoot, 'fonts', 'PretendardVariable.woff2');
const UNCOVERED_LIST = 'scripts/fonts/uncovered-code-points.txt';
const SYSTEM_FAMILIES = new Set([
  '-apple-system',
  'BlinkMacSystemFont',
  'Segoe UI',
  'Roboto',
  'sans-serif',
]);
const APP_FAMILIES: readonly string[] = APP_FONT_SHEETS.map(({ family }) => family);
// Inter, the Hangul and the CJK faces carry the descriptors of font-metrics.ts;
// the script faces carry none.
const FACE_METRICS = appFaceMetrics();
// Google's original sheets in css/fonts/: the script sheets the app imports
// and the generator inputs. No page loads the generator inputs, and none
// installs.
const GOOGLE_SHEETS = [
  { family: 'Noto Sans Arabic', source: 'noto-arabic' },
  { family: 'Noto Sans Bengali', source: 'noto-bengali' },
  { family: 'Noto Sans Devanagari', source: 'noto-devanagari' },
  { family: 'Noto Sans Gujarati', source: 'noto-gujarati' },
  { family: 'Noto Sans Gurmukhi', source: 'noto-gurmukhi' },
  { family: 'Noto Sans Hebrew', source: 'noto-hebrew' },
  { family: 'Noto Sans JP', source: 'noto-jp' },
  { family: 'Noto Sans Kannada', source: 'noto-kannada' },
  { family: 'Noto Sans Malayalam', source: 'noto-malayalam' },
  { family: 'Noto Sans SC', source: 'noto-sc' },
  { family: 'Noto Sans Tamil', source: 'noto-tamil' },
  { family: 'Noto Sans TC', source: 'noto-tc' },
  { family: 'Noto Sans Telugu', source: 'noto-telugu' },
  { family: 'Noto Sans Thai', source: 'noto-thai' },
] as const;

// ── Source: files, sheets and descriptors ──────────────────────────

failures.push(...(await verifyShippedFontFiles(repoRoot)));
failures.push(...(await verifyAppFaces(repoRoot)));
failures.push(...(await verifyHangulFaces(repoRoot)));
failures.push(...(await verifyInterSymbolFaces(repoRoot)));
for (const sheet of await findStaleFontSheets(repoRoot)) {
  failures.push(
    `${sheet} is not the output of scripts/fonts/build-font-sheets.mts; run npm run generate:font-sheets`,
  );
}
// Every face is self-hosted: one sheet-relative url() of a committed WOFF2
// file under fonts/, with format('woff2'), and the descriptors of its family.
const fontsDirectory = `${path.join(repoRoot, 'fonts')}${path.sep}`;
for (const sheet of APP_FONT_SHEETS) {
  const css = await readFile(path.join(repoRoot, sheet.path), 'utf8');
  for (const mismatch of faceDescriptorMismatches(css, FACE_METRICS)) {
    failures.push(`${sheet.path}: ${mismatch}`);
  }
  for (const problem of faceSourceProblems(css, 'relative')) {
    failures.push(`${sheet.path}: ${problem}`);
  }
  for (const url of woff2Urls(css)) {
    if (/^[a-z][a-z\d+.-]*:/iu.test(url) || url.startsWith('/')) continue;
    const file = path.resolve(repoRoot, path.dirname(sheet.path), url);
    check(
      file.startsWith(fontsDirectory),
      `${sheet.path}: ${url} points outside the committed fonts/ directory`,
    );
    const exists = await readFile(file).then(
      (bytes) => bytes.subarray(0, 4).toString('latin1') === 'wOF2',
      () => false,
    );
    check(exists, `${sheet.path}: ${url} is not a committed WOFF2 file`);
  }
}

// ── Source: stacks ─────────────────────────────────────────────────
// src/i18n/__tests__/font-stack-identity.test.ts holds the per-language orders.

const fontStacks = readFontStacks(repoRoot);
const appStyleText = (
  await Promise.all(fontStacks.sheets.map((sheet) => readFile(path.join(repoRoot, sheet), 'utf8')))
).join('\n');
check(!/pretendard/iu.test(appStyleText), 'the app stylesheets still name Pretendard');
check(
  !appStyleText.includes('data-mxqr-font-recovery'),
  'the app stylesheets still switch to a recovery font family',
);

// Text takes its family from the app's stacks (--font-sans and the stacks
// it is built from) or inherits it. A literal family list is allowed only
// where text is not the app's own or user content, or still waits for its
// font, as recorded here.
const LITERAL_FONT_FAMILY_RULES: Readonly<Record<string, string>> = {
  '.account-google-button': "Google's sign-in button follows Google's branding rules",
  '.language-dialog [lang].is-font-waiting':
    'a language name or word before its font is asked for, as it shows until that font arrives',
  '.debug-memory-content': 'diagnostic overlay, device monospace',
  '.debug-memory-graph-label': 'diagnostic overlay, device monospace',
  '.debug-memory-hint': 'diagnostic overlay',
  '.onboarding-diagnostics-status': 'diagnostic overlay, device monospace',
  '.onboarding-diagnostics-action': 'diagnostic overlay, device monospace',
};
const stackDeclarations: { selector: string; value: string }[] = [];
const literalSelectors = new Set<string>();
for (const { sheet, selector, rule } of fontStacks.rules) {
  for (const node of rule.nodes) {
    if (node.type !== 'decl') continue;
    const value = node.value.replace(/\s+/gu, ' ').trim();
    if (node.prop === 'font') {
      check(
        value === 'inherit',
        `${sheet} ${selector} sets a font family through 'font: ${value}'`,
      );
      continue;
    }
    if (node.prop !== 'font-family' || value === 'inherit') continue;
    if (/var\(--font-sans/u.test(value)) {
      stackDeclarations.push({ selector, value });
      continue;
    }
    literalSelectors.add(selector);
    check(
      selector in LITERAL_FONT_FAMILY_RULES,
      `${sheet} ${selector} sets its own font family (${value}) instead of an app stack`,
    );
  }
}
for (const selector of Object.keys(LITERAL_FONT_FAMILY_RULES)) {
  check(
    literalSelectors.has(selector),
    `${selector} no longer sets its own font family; drop it from LITERAL_FONT_FAMILY_RULES`,
  );
}

// The Korean and English UIs draw the same content the same way, so no app
// rule may apply in only one of them, whatever it sets (a lang test that
// answers differently for ko and en), except the recorded rules for the UI's
// own translated copy. Inter's contextual alternates stay on (decision 4), and
// faces live only in the generated sheets, never in css/app.css or its imports.
const koreanLang = LANGUAGE_OPTIONS.find(({ code }) => code === 'ko')?.htmlLang ?? 'ko';
const englishLang = LANGUAGE_OPTIONS.find(({ code }) => code === 'en')?.htmlLang ?? 'en';
const splitSelectors = new Set<string>();
for (const { sheet, selector, selectors, rule } of fontStacks.rules) {
  for (const single of selectors) {
    const tests = languageSplitTests(single, koreanLang, englishLang);
    if (tests.length === 0) continue;
    splitSelectors.add(single);
    check(
      single in KOREAN_ENGLISH_COPY_RULES,
      `${sheet} ${single} applies in only one of the Korean and English UIs (${tests.join(', ')})`,
    );
  }
  for (const node of rule.nodes) {
    if (node.type !== 'decl') continue;
    check(
      !disablesContextualAlternates(node.prop, node.value),
      `${sheet} ${selector} turns Inter's contextual alternates off (${node.prop}: ${node.value})`,
    );
  }
}
for (const selector of Object.keys(KOREAN_ENGLISH_COPY_RULES)) {
  check(
    splitSelectors.has(selector),
    `${selector} no longer tells the Korean and English UIs apart; drop it from KOREAN_ENGLISH_COPY_RULES`,
  );
}
const appStylesheets = await Promise.all(
  ['css/app.css', ...fontStacks.sheets].map(async (sheetPath) => ({
    path: sheetPath,
    css: await readFile(path.join(repoRoot, sheetPath), 'utf8'),
  })),
);
for (const sheetPath of fontFaceSheets(appStylesheets)) {
  failures.push(
    `${sheetPath} declares @font-face; the app's faces live only in the generated font sheets (APP_FONT_SHEETS)`,
  );
}

// Every text stack in every document state: the body's --font-sans and each
// declaration that reads a stack (detected Japanese and Chinese text, the
// language picker's native names), in every UI language under every Han order.
const HAN_ORDERS = [null, 'ja', 'zh-hans', 'zh-hant'] as const;
const hanAttributes = (hanOrder: (typeof HAN_ORDERS)[number]): Record<string, string> =>
  hanOrder === null ? {} : { 'data-mxqr-han-order': hanOrder };
const textStacks = new Map<string, readonly string[]>();
const stackKeys = new Set<string>();
for (const hanOrder of HAN_ORDERS) {
  const attributes = hanAttributes(hanOrder);
  const orderLabel = `Han order ${hanOrder ?? 'ko'}`;
  const stackIn = (htmlLang: string, value: string | null, dir: 'ltr' | 'rtl' = 'ltr'): string[] =>
    value === null
      ? fontStacks.fontSans({ htmlLang, dir, attributes })
      : fontStacks.families({ htmlLang, dir, attributes }, value);
  for (const { selector, value } of [
    { selector: '--font-sans', value: null },
    ...stackDeclarations,
  ]) {
    check(
      JSON.stringify(stackIn('ko', value)) === JSON.stringify(stackIn('en', value)),
      `the Korean and English UIs read different font stacks for ${selector} (${orderLabel})`,
    );
    for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
      const stack = stackIn(htmlLang, value, languageDirection(code));
      const key = stack.join('|');
      if (stackKeys.has(key)) continue;
      stackKeys.add(key);
      const where = `${selector} in the ${code} UI (${orderLabel})`;
      textStacks.set(where, stack);
      const strays = stack.filter(
        (family) => !APP_FAMILIES.includes(family) && !SYSTEM_FAMILIES.has(family),
      );
      check(strays.length === 0, `${where} names ${strays.join(', ')}`);
      const missing = APP_FAMILIES.filter((family) => !stack.includes(family));
      check(missing.length === 0, `${where} omits ${missing.join(', ')}`);
      for (const problem of stackOrderProblems(stack)) failures.push(`${where}: ${problem}`);
    }
  }
}

// ── Source: the pages outside the app ──────────────────────────────
// They read the app's stacks from public/web-fonts/stacks.css, which mirrors
// the app's --font-sans in every UI language and Han order and declares no
// face (src/i18n/__tests__/public-font-stacks.test.ts holds the named stacks
// and both directions too).

const PUBLIC_STACKS = 'public/web-fonts/stacks.css';
const publicStacksCss = await readFile(path.join(repoRoot, PUBLIC_STACKS), 'utf8');
check(!declaresFontFace(publicStacksCss), `${PUBLIC_STACKS} declares @font-face`);
const publicStacks = readFontStacks(repoRoot, { sheets: [PUBLIC_STACKS] });
for (const hanOrder of HAN_ORDERS) {
  const attributes = hanAttributes(hanOrder);
  for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
    const state = { htmlLang, dir: languageDirection(code), attributes };
    check(
      JSON.stringify(publicStacks.fontSans(state)) === JSON.stringify(fontStacks.fontSans(state)),
      `${PUBLIC_STACKS} resolves --font-sans in the ${code} UI (Han order ${hanOrder ?? 'ko'}) unlike the app`,
    );
  }
}
// Every page source is a registered public page or a recorded exception
// (PUBLIC_FONT_PAGE_EXCLUSIONS), so no new page skips the shared sheets.
for (const source of unlistedPageSources(await listPageSources(repoRoot))) {
  failures.push(
    `${source} is neither a registered public page (PUBLIC_FONT_PAGES) nor a recorded exception (PUBLIC_FONT_PAGE_EXCLUSIONS)`,
  );
}
// An exception links none of the public pages' delivery. The sign-in
// completion page's script adds the shared sheets itself once its completion
// message is out (a linked sheet would hold that deferred script back), so
// its own sheet is held to the public sheets' rules and must read the app's
// --font-sans in every UI language the window shows.
for (const { html, sheet } of PUBLIC_FONT_PAGE_EXCLUSIONS) {
  check(
    !/\/web-fonts\/|\/han-order\.js/u.test(await readFile(path.join(repoRoot, html), 'utf8')),
    `${html} is a recorded exception but links /web-fonts/ or /han-order.js`,
  );
  if (sheet === undefined) continue;
  const css = await readFile(path.join(repoRoot, sheet), 'utf8');
  for (const problem of publicFontCssProblems(css, PUBLIC_LITERAL_FONT_FAMILIES)) {
    failures.push(`${sheet} ${problem}`);
  }
  const chain = readFontStacks(repoRoot, { sheets: [PUBLIC_STACKS, sheet] });
  for (const { code, htmlLang } of LANGUAGE_OPTIONS) {
    const state = { htmlLang, dir: languageDirection(code) };
    check(
      JSON.stringify(chain.fontSans(state)) === JSON.stringify(fontStacks.fontSans(state)),
      `${sheet} reads another --font-sans than the app in ${htmlLang}`,
    );
  }
}
const publicSheets = new Set<string>();
const publicSplitSelectors = new Set<string>();
// The pages with source HTML, then the pages the App Worker renders from its
// own markup, whose links its tests check (app-worker-cors.test.ts).
type CheckedPage = Pick<PublicFontPage, 'rest' | 'sheets' | 'htmlLangs'> & {
  readonly label: string;
  readonly html: string | null;
};
const publicPages: readonly CheckedPage[] = [
  ...PUBLIC_FONT_PAGES.map(({ html, rest, sheets, htmlLangs }) => ({
    label: html,
    html,
    rest,
    sheets,
    htmlLangs,
  })),
  ...PUBLIC_WORKER_FONT_PAGES.map(({ name, sheets, htmlLangs }) => ({
    label: name,
    html: null,
    rest: 'body' as const,
    sheets,
    htmlLangs,
  })),
];
for (const page of publicPages) {
  const html = page.html === null ? '' : await readFile(path.join(repoRoot, page.html), 'utf8');
  if (page.html !== null) {
    for (const problem of publicFontLinkProblems(html, { rest: page.rest })) {
      failures.push(`${page.label} ${problem}`);
    }
  }
  const inlineRules: { sheet: string; selectors: string[]; rule: Rule }[] = [];
  for (const style of inlineStyles(html)) {
    for (const problem of publicFontCssProblems(style)) {
      failures.push(`${page.label} <style> ${problem}`);
    }
    postcss.parse(style).walkRules((rule) => {
      inlineRules.push({
        sheet: `${page.label} <style>`,
        selectors: rule.selectors.map((selector) => selector.replace(/\s+/gu, ' ').trim()),
        rule,
      });
    });
  }
  const chain = readFontStacks(repoRoot, { sheets: [PUBLIC_STACKS, ...page.sheets] });
  for (const htmlLang of page.htmlLangs) {
    const code = LANGUAGE_OPTIONS.find((option) => option.htmlLang === htmlLang)?.code;
    check(code !== undefined, `${page.label} is shown in ${htmlLang}, which is no UI language`);
    if (code === undefined) continue;
    const state = { htmlLang, dir: languageDirection(code) };
    check(
      JSON.stringify(chain.fontSans(state)) === JSON.stringify(fontStacks.fontSans(state)),
      `${page.label} reads another --font-sans than the app in ${htmlLang}`,
    );
  }
  // The pages draw Korean and English alike, as the app does: a rule may
  // tell them apart only to set the page's own translated copy, and its
  // tracking only to draw Korean copy at 0 (the app never tightens Korean).
  for (const { sheet, selectors, rule } of [...chain.rules, ...inlineRules]) {
    for (const single of selectors) {
      const tests = languageSplitTests(single, koreanLang, englishLang);
      if (tests.length === 0) continue;
      publicSplitSelectors.add(single);
      check(
        single in PUBLIC_KOREAN_ENGLISH_COPY_RULES,
        `${sheet} ${single} applies in only one of the Korean and English pages (${tests.join(', ')})`,
      );
      const koreanCopy =
        single.startsWith(`:lang(${koreanLang}) `) &&
        tests.every((test) => test === `:lang(${koreanLang})`);
      check(
        !rule.nodes.some(
          (node) =>
            node.type === 'decl' &&
            node.prop === 'letter-spacing' &&
            !(koreanCopy && node.value.trim() === '0'),
        ),
        `${sheet} ${single} sets Korean or English tracking alone, other than Korean copy at 0`,
      );
    }
  }
  for (const sheet of page.sheets) publicSheets.add(sheet);
}
for (const sheet of publicSheets) {
  const css = await readFile(path.join(repoRoot, sheet), 'utf8');
  for (const problem of publicFontCssProblems(css, PUBLIC_LITERAL_FONT_FAMILIES)) {
    failures.push(`${sheet} ${problem}`);
  }
}
for (const selector of Object.keys(PUBLIC_KOREAN_ENGLISH_COPY_RULES)) {
  check(
    publicSplitSelectors.has(selector),
    `${selector} no longer tells the Korean and English pages apart; drop it from PUBLIC_KOREAN_ENGLISH_COPY_RULES`,
  );
}

// ── Source: one source per script, and coverage ────────────────────

// The faces are read from their files; a sheet that points at no readable
// file is reported above, and these checks then wait for it to be fixed.
const resolver = await readFaceResolver(repoRoot, APP_FONT_SHEETS).catch((error: unknown) => {
  failures.push(
    `the app font faces cannot be read, so the script and coverage checks did not run: ${error instanceof Error ? error.message : String(error)}`,
  );
  return null;
});
const recordedGapCount = resolver ? await checkScriptsAndCoverage(resolver) : 0;

/** One source per script and coverage in every text stack; returns the recorded gap count. */
async function checkScriptsAndCoverage(resolver: FaceResolver): Promise<number> {
  const hasFace = (families: readonly string[], codePoint: number): boolean =>
    resolver.faceFor(families, codePoint) !== null;
  const interCodePoints = new Set<number>();
  for (const sheet of APP_FONT_SHEETS.filter(({ family }) => family === 'Inter')) {
    const css = await readFile(path.join(repoRoot, sheet.path), 'utf8');
    for (const url of woff2Urls(css)) {
      const file = path.join(repoRoot, path.dirname(sheet.path), url);
      for (const codePoint of fontCodePoints(await openFontFile(file)))
        interCodePoints.add(codePoint);
    }
  }
  // Hangul and kana by block or by Unicode Script, as the sheet generator
  // cuts them: ㈜ and ㉠ are Hangul, ㋖ and ㌔ kana, outside the blocks.
  const isHangul = (codePoint: number) =>
    (codePoint >= 0x1100 && codePoint <= 0x11ff) ||
    (codePoint >= 0x3130 && codePoint <= 0x318f) ||
    (codePoint >= 0xa960 && codePoint <= 0xa97f) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xd7b0 && codePoint <= 0xd7ff) ||
    /\p{Script=Hangul}/u.test(String.fromCodePoint(codePoint));
  const isKana = (codePoint: number) =>
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0x31f0 && codePoint <= 0x31ff) ||
    (codePoint >= 0xff66 && codePoint <= 0xff9f) ||
    /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(String.fromCodePoint(codePoint));
  // Every non-surrogate code point of the first two planes; a script's owner
  // check holds the characters that owner draws (one it lacks, such as the
  // halfwidth jamo only JP draws, stays where it is drawn).
  const planeCodePoints = Array.from({ length: 0x20000 }, (_, index) => index).filter(
    (codePoint) => codePoint < 0xd800 || codePoint > 0xdfff,
  );
  const ownedBy = (family: string, test: (codePoint: number) => boolean): number[] =>
    planeCodePoints.filter(
      (codePoint) => test(codePoint) && resolver.faceFor([family], codePoint) !== null,
    );
  // The Latin, Cyrillic and Greek letters and the digits Inter draws (its cmap
  // inside its own unicode-ranges). Script-first stacks (Arabic, Hebrew, Indic)
  // may take shared marks such as dashes, joiners or the rupee sign from their
  // script face, as designed, so the check holds letters and digits only.
  const interLetters = [...interCodePoints].filter(
    (codePoint) =>
      /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}]/u.test(
        String.fromCodePoint(codePoint),
      ) && resolver.faceFor(['Inter'], codePoint) !== null,
  );
  const hangulSyllables = Array.from({ length: 11_172 }, (_, index) => 0xac00 + index);
  // Hangul comes from MUSIXQUARE Hangul wherever it has the character, and
  // from Noto Sans KR only for the Hangul it lacks (owner decision 2026-11-02).
  const hangulFamily = ownedBy(HANGUL_FAMILY, isHangul);
  const hangulFamilySet = new Set(hangulFamily);
  check(
    hangulSyllables.every((codePoint) => hangulFamilySet.has(codePoint)),
    `${HANGUL_FAMILY} does not draw every Hangul syllable`,
  );
  const ownerChecks: [string, number[], string][] = [
    ['Latin, Cyrillic and Greek letters and digits', interLetters, 'Inter'],
    ['Hangul', hangulFamily, HANGUL_FAMILY],
    [
      `Hangul ${HANGUL_FAMILY} lacks`,
      ownedBy('Noto Sans KR', isHangul).filter((codePoint) => !hangulFamilySet.has(codePoint)),
      'Noto Sans KR',
    ],
    ['kana', ownedBy('Noto Sans JP', isKana), 'Noto Sans JP'],
  ];
  for (const [where, stack] of textStacks) {
    for (const [label, codePoints, owner] of ownerChecks) {
      const strays = codePoints.filter((codePoint) => {
        const face = resolver.faceFor(stack, codePoint);
        return face !== null && face.family !== owner;
      });
      check(
        strays.length === 0,
        `${label} in ${where} come from a family other than ${owner}: ${strays
          .slice(0, 8)
          .map(hex)
          .join(', ')}`,
      );
    }
    const missingHangul = hangulSyllables.filter((codePoint) => !hasFace(stack, codePoint));
    check(
      missingHangul.length === 0,
      `${where}: ${missingHangul.length} Hangul syllables have no face`,
    );
  }

  // Coverage: every non-PUA character Pretendard drew (what the app could show
  // before the switch), every character of the catalogs and index.html, the
  // KS X 1001 repertoire (Korean text and input methods) and the text symbols
  // of the blocks the review swept has a self-hosted face in every text stack,
  // except the recorded gaps.
  const isPrivateUse = (codePoint: number) =>
    (codePoint >= 0xe000 && codePoint <= 0xf8ff) || codePoint >= 0xf0000;
  const isControlOrSpace = (codePoint: number) =>
    codePoint <= 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f);
  const required = new Set<number>();
  for (const codePoint of fontCodePoints(await openFontFile(PRETENDARD_SOURCE))) {
    if (!isPrivateUse(codePoint) && !isControlOrSpace(codePoint)) required.add(codePoint);
  }
  for (const source of [
    ...LANGUAGE_OPTIONS.map(({ code }) => `src/i18n/${code}.ts`),
    'index.html',
  ]) {
    for (const character of await readFile(path.join(repoRoot, source), 'utf8')) {
      const codePoint = character.codePointAt(0) ?? 0;
      if (!isControlOrSpace(codePoint)) required.add(codePoint);
    }
  }
  for (const codePoint of [...ksX1001CodePoints(), ...textSymbolCodePoints()]) {
    if (!isPrivateUse(codePoint) && !isControlOrSpace(codePoint)) required.add(codePoint);
  }
  const recordedList = parseCodePointList(
    await readFile(path.join(repoRoot, UNCOVERED_LIST), 'utf8'),
  );
  for (const problem of recordedList.problems) failures.push(`${UNCOVERED_LIST} ${problem}`);
  const recordedUncovered: ReadonlySet<number> = new Set(recordedList.codePoints);
  const coverage = stackCoverageGaps(textStacks, required, hasFace, recordedUncovered);
  for (const [where, missing] of [...coverage.unlisted].slice(0, 8)) {
    failures.push(
      `${missing.length} characters the app may show have no self-hosted face in ${where} and are not in ${UNCOVERED_LIST}: ${missing
        .slice(0, 12)
        .map(hex)
        .join(', ')}`,
    );
  }
  check(
    coverage.unlisted.size <= 8,
    `${coverage.unlisted.size - 8} more stacks miss characters that ${UNCOVERED_LIST} does not list`,
  );
  check(
    coverage.stale.length === 0,
    `${UNCOVERED_LIST} lists ${coverage.stale.length} characters that every stack now draws or that nothing requires: ${coverage.stale
      .slice(0, 12)
      .map(hex)
      .join(', ')}`,
  );
  return recordedUncovered.size;
}

// ── Source: no Pretendard and no second font machine in the app ────

const bootstrapAsset = CLASSIC_RUNTIME_ASSETS.find(
  ({ outputPath }) => outputPath === 'bootstrap.js',
);
if (!bootstrapAsset) throw new Error('Classic-runtime manifest omits bootstrap.js');
check(
  !CLASSIC_RUNTIME_ASSETS.some(({ outputPath }) => /font/iu.test(outputPath)),
  'a classic runtime still loads fonts',
);
const [appHtml, serviceWorkerSource, bootstrapSource, sourceFont, packageJson] = await Promise.all([
  readFile(path.join(repoRoot, 'index.html'), 'utf8'),
  readFile(path.join(repoRoot, SERVICE_WORKER_SOURCE_PATH), 'utf8'),
  readFile(path.join(repoRoot, bootstrapAsset.sourcePath), 'utf8'),
  readFile(PRETENDARD_SOURCE),
  readFile(path.join(repoRoot, 'package.json'), 'utf8'),
]);
// font-metrics.ts derives the descriptors from Pretendard's metrics and says so.
const productionSources = (await collectFiles(path.join(repoRoot, 'src'))).filter(
  (file) =>
    /\.(?:ts|css)$/u.test(file) &&
    !/[\\/]__tests__[\\/]/u.test(file) &&
    path.basename(file) !== 'font-metrics.ts',
);
for (const [label, text] of [
  ['index.html', appHtml],
  [SERVICE_WORKER_SOURCE_PATH, serviceWorkerSource],
  [bootstrapAsset.sourcePath, bootstrapSource],
  ...(await Promise.all(
    productionSources.map(
      async (file) =>
        [path.relative(repoRoot, file).replace(/\\/gu, '/'), await readFile(file, 'utf8')] as const,
    ),
  )),
] as const) {
  check(!/pretendard/iu.test(text), `${label} names Pretendard`);
}
check(
  !/primary-font|OPTIONAL_PRIMARY_FONT_ASSETS|mxqr-optional-ready/u.test(
    `${serviceWorkerSource}\n${bootstrapSource}`,
  ),
  'the service worker or the bootstrap still carries the Pretendard runtime or its font group',
);
for (const retired of [
  'browser/classic-runtime/primary-font-loader.ts',
  'public/primary-font.css',
  'public/primary-font-loader.js',
]) {
  const exists = await readFile(path.join(repoRoot, retired)).then(
    () => true,
    () => false,
  );
  check(!exists, `${retired} is back`);
}
check(sourceFont.subarray(0, 4).toString('ascii') === 'wOF2', 'the Pretendard source is not WOFF2');

// What the public-page font train retired stays retired: Pretendard loads
// and is named as a font nowhere a page, the app or a Worker ships but the
// recorded places, its only files are the Hangul source, the share-image
// files and the licence, and the deleted files stay deleted
// (scripts/lib/font-retirement.mts).
for (const mention of pretendardMentions(repoRoot)) {
  failures.push(`Pretendard outside the recorded places: ${mention}`);
}
for (const file of Object.keys(PRETENDARD_ALLOWLIST)) {
  const text = await readFile(path.join(repoRoot, file), 'utf8').catch(() => '');
  check(
    pretendardFontReferences(file, text).length > 0,
    `${file} no longer names Pretendard as a font; drop it from PRETENDARD_ALLOWLIST`,
  );
}
for (const file of Object.keys(PRETENDARD_FILE_ALLOWLIST)) {
  check(
    existsSync(path.join(repoRoot, file)),
    `${file} is gone, but PRETENDARD_FILE_ALLOWLIST keeps it`,
  );
}
for (const retired of RETIRED_FONT_PATHS) {
  check(!existsSync(path.join(repoRoot, retired)), `${retired} is back`);
}
for (const sheet of GENERATOR_INPUT_SHEETS) {
  const css = await readFile(path.join(repoRoot, sheet), 'utf8');
  for (const file of unshippedFaceFiles(sheet, css)) {
    check(
      !existsSync(path.join(repoRoot, file)),
      `${file}, a face ${sheet} lists but the app does not ship, is back`,
    );
  }
}
for (const [label, file] of [
  ['app', 'index.html'],
  ['About', '.workshop/landing/landing.html'],
  ['blog', 'public/blog/index.html'],
  ['history', 'public/history/index.html'],
  ['design system', 'public/designsystem/index.html'],
] as const) {
  const preloads = fontPreloadHrefs(await readFile(path.join(repoRoot, file), 'utf8'));
  check(preloads.length === 0, `the ${label} HTML preloads fonts: ${preloads.join(', ')}`);
}
check(
  !/font:subset|guard:font-subsets|subset-app-font/u.test(packageJson),
  'package scripts still expose app font subsetting',
);

// ── Built output ───────────────────────────────────────────────────

if (distMode) {
  const distDirectory = path.join(repoRoot, 'dist');
  const distFiles = await collectFiles(distDirectory);
  const distFileSet = new Set(distFiles.map((file) => path.resolve(file)));
  const builtCss = await Promise.all(
    distFiles
      .filter((file) => file.endsWith('.css'))
      .map(async (file) => ({ file, css: await readFile(file, 'utf8') })),
  );
  const builtHtml = await Promise.all(
    distFiles
      .filter((file) => file.endsWith('.html'))
      .map(async (file) => ({ file, html: await readFile(file, 'utf8') })),
  );
  const relative = (file: string) => path.relative(distDirectory, file).replace(/\\/gu, '/');

  // Every built page comes from a registered public page or a recorded
  // exception (PUBLIC_FONT_PAGE_EXCLUSIONS).
  for (const file of unlistedBuiltPages(builtHtml.map(({ file }) => relative(file)))) {
    failures.push(
      `built ${file} comes from no registered public page (PUBLIC_FONT_PAGES) or recorded exception (PUBLIC_FONT_PAGE_EXCLUSIONS)`,
    );
  }

  for (const { file, html } of builtHtml) {
    const preloads = fontPreloadHrefs(html);
    check(preloads.length === 0, `built ${relative(file)} preloads fonts: ${preloads.join(', ')}`);
  }

  // Each app sheet is its own lazy CSS asset, with its descriptors and files.
  const appSheetFiles = new Map<string, string>();
  for (const { id, family } of APP_FONT_SHEETS) {
    const matches = builtCss.filter(
      ({ file, css }) => builtAssetStem(file) === id && declaresFontFace(css, family),
    );
    check(
      matches.length === 1,
      `the app font sheet ${id} should be exactly one built CSS asset (found ${matches.length})`,
    );
    const [match] = matches;
    if (!match) continue;
    appSheetFiles.set(id, match.file);
    for (const mismatch of faceDescriptorMismatches(match.css, FACE_METRICS)) {
      failures.push(`built ${relative(match.file)}: ${mismatch}`);
    }
    for (const problem of faceSourceProblems(match.css, 'root')) {
      failures.push(`built ${relative(match.file)}: ${problem}`);
    }
    for (const url of woff2Urls(match.css)) {
      const fontFile = localDistAssetPath(distDirectory, url);
      check(
        fontFile !== null && distFileSet.has(path.resolve(fontFile)),
        `built ${relative(match.file)} points at a missing font file: ${url}`,
      );
    }
  }

  // The built Inter and CJK faces are the baked copies in fonts/app/, the
  // built Inter symbol faces the files in fonts/app/inter-symbols/, and the
  // built Hangul faces the files in fonts/app/hangul/.
  const builtFaceFolders = new Map<string, string[]>();
  for (const { sheet: id, output } of [
    ...APP_FACE_FAMILIES,
    { sheet: 'font-inter', output: INTER_SYMBOL_FACES_DIRECTORY },
    { sheet: 'font-hangul', output: HANGUL_FACES_DIRECTORY },
  ]) {
    builtFaceFolders.set(id, [...(builtFaceFolders.get(id) ?? []), output]);
  }
  for (const [id, outputs] of builtFaceFolders) {
    const sheetFile = appSheetFiles.get(id);
    if (!sheetFile) continue;
    const urls = woff2Urls(await readFile(sheetFile, 'utf8'));
    check(urls.length > 0, `built ${id} references no font files`);
    for (const url of urls) {
      const fontFile = localDistAssetPath(distDirectory, url);
      if (!fontFile || !distFileSet.has(path.resolve(fontFile))) continue;
      const file = `${builtAssetStem(fontFile)}.woff2`;
      const sources = outputs.map((output) => path.join(repoRoot, output, file));
      const source = sources.find((candidate) => existsSync(candidate)) ?? sources[0] ?? file;
      const [built, original] = await Promise.all([
        readFile(fontFile),
        readFile(source).catch(() => null),
      ]);
      check(
        original !== null && built.equals(original),
        `built ${relative(fontFile)} differs from ${path.relative(repoRoot, source)}`,
      );
    }
  }

  // The public pages' sheets (scripts/public-font-sheets.mts): first.css and
  // rest.css are the built app sheets of their group, concatenated in
  // contract order, so they name the app's very files; stacks.css is the
  // authored file. dist/web-fonts/ holds nothing else.
  const webFontFiles = distFiles
    .map((file) => relative(file))
    .filter((file) => file.startsWith('web-fonts/'))
    .sort();
  const expectedWebFontFiles = Object.values(PUBLIC_FONT_SHEET_URLS)
    .map((url) => url.slice(1))
    .sort();
  check(
    JSON.stringify(webFontFiles) === JSON.stringify(expectedWebFontFiles),
    `dist/web-fonts/ holds ${webFontFiles.join(', ') || 'nothing'}, not ${expectedWebFontFiles.join(', ')}`,
  );
  for (const [group, ids] of Object.entries(PUBLIC_FONT_SHEET_GROUPS)) {
    const url = PUBLIC_FONT_SHEET_URLS[group as keyof typeof PUBLIC_FONT_SHEET_GROUPS];
    const built = await readFile(path.join(distDirectory, url.slice(1)), 'utf8').catch(() => null);
    check(built !== null, `dist${url} was not built`);
    if (built === null) continue;
    const parts = await Promise.all(
      ids.map(async (id) => {
        const sheetFile = appSheetFiles.get(id);
        return sheetFile ? await readFile(sheetFile, 'utf8') : `(missing ${id})`;
      }),
    );
    check(
      built === parts.map((css) => `${css.replace(/\n+$/u, '')}\n`).join(''),
      `dist${url} is not the concatenation of the built ${ids.join(', ')} sheets`,
    );
    const urls = woff2Urls(built);
    check(urls.length > 0, `dist${url} names no font file`);
    for (const fontUrl of urls) {
      const fontFile = localDistAssetPath(distDirectory, fontUrl);
      check(
        fontFile !== null && distFileSet.has(path.resolve(fontFile)),
        `dist${url} points at a missing font file: ${fontUrl}`,
      );
    }
  }
  const builtStacks = await readFile(
    path.join(distDirectory, PUBLIC_FONT_SHEET_URLS.stacks.slice(1)),
    'utf8',
  ).catch(() => null);
  check(
    builtStacks === publicStacksCss,
    `dist${PUBLIC_FONT_SHEET_URLS.stacks} is not ${PUBLIC_STACKS}`,
  );

  // Nothing font-related in the initial graph of the app document and its
  // localized copies.
  const builtFontNames = distFiles
    .filter((file) => file.endsWith('.woff2'))
    .map((file) => path.basename(file));
  const appSheetSet = new Set([...appSheetFiles.values()].map((file) => path.resolve(file)));
  const appDocuments = builtHtml.filter(({ file }) =>
    /^(?:[a-z]{2,3}(?:-[a-z]+)?\/)?index\.html$/u.test(relative(file)),
  );
  check(appDocuments.length > 1, 'the built app document and its localized copies are missing');
  for (const { file, html } of appDocuments) {
    check(
      !html.includes('/web-fonts/'),
      `built ${relative(file)} names the public pages' font sheets (/web-fonts/)`,
    );
    const initialFiles = initialAssetUrls(html)
      .filter((url) => /\.(?:css|m?js)(?:[?#]|$)/iu.test(url))
      .map((url) => localDistAssetPath(distDirectory, url))
      .filter((asset): asset is string => asset !== null);
    for (const asset of initialFiles) {
      check(
        !appSheetSet.has(path.resolve(asset)),
        `built ${relative(file)} links the font sheet ${relative(asset)} in its initial graph`,
      );
      const content = await readFile(asset, 'utf8').catch(() => '');
      check(
        !declaresFontFace(content),
        `built ${relative(asset)} in the initial graph of ${relative(file)} declares @font-face`,
      );
      const absorbed = builtFontNames.filter((name) => content.includes(name));
      check(
        absorbed.length === 0,
        `built ${relative(asset)} in the initial graph of ${relative(file)} names font files: ${absorbed
          .slice(0, 4)
          .join(', ')}`,
      );
    }
  }

  // The service worker installs no font: its manifests hold no sheet or file.
  const distServiceWorker = await readFile(path.join(distDirectory, 'service-worker.js'), 'utf8');
  const fontSheetStems = new Set<string>([
    ...APP_FONT_SHEETS.map(({ id }) => id),
    ...GOOGLE_SHEETS.map(({ source }) => source),
  ]);
  for (const manifest of ['APP_SHELL', 'BUILD_ENTRY_ASSETS']) {
    const entries = [
      ...(new RegExp(`\\bconst\\s+${manifest}\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*;`, 'u')
        .exec(distServiceWorker)?.[1]
        ?.matchAll(/["']([^"']+)["']/gu) ?? []),
    ].map((match) => match[1] ?? '');
    check(entries.length > 0, `built service worker ${manifest} was not found`);
    const fonts = entries.filter(
      (entry) => entry.endsWith('.woff2') || fontSheetStems.has(builtAssetStem(entry)),
    );
    check(
      fonts.length === 0,
      `built service worker ${manifest} installs fonts: ${fonts.join(', ')}`,
    );
    // The font owner itself installs with the app shell, so a failed import
    // can be retried offline (vite.config.ts REVIEWED_DEFERRED_APP_SHELL_ROOTS).
    if (manifest === 'BUILD_ENTRY_ASSETS') {
      check(
        entries.some((entry) => builtAssetStem(entry) === 'locale-fonts' && entry.endsWith('.js')),
        `built service worker ${manifest} does not install the font owner chunk (locale-fonts)`,
      );
    }
  }
  check(
    !/primary-font|OPTIONAL_PRIMARY_FONT_ASSETS|mxqr-optional-ready/u.test(distServiceWorker),
    'the built service worker still carries the Pretendard font group',
  );
  for (const retired of ['primary-font.css', 'primary-font-loader.js']) {
    check(!distFileSet.has(path.resolve(distDirectory, retired)), `dist/${retired} is still built`);
  }
  const distBootstrap = await readFile(path.join(distDirectory, 'bootstrap.js'), 'utf8');
  check(
    distBootstrap === (await compileClassicRuntimeAsset(repoRoot, bootstrapAsset)).code,
    'built early bootstrap runtime differs from the classic-runtime compiler output',
  );

  // About: every copy links the shared font sheets (public-font-pages.mts),
  // rest.css in the head where its language needs those faces first.
  for (const { code } of LANGUAGE_OPTIONS) {
    const aboutFile = code === 'en' ? 'about.html' : `${code}/about.html`;
    const aboutHtml = builtHtml.find(({ file }) => relative(file) === aboutFile)?.html;
    check(aboutHtml !== undefined, `built ${aboutFile} is missing`);
    if (aboutHtml === undefined) continue;
    for (const problem of publicFontLinkProblems(aboutHtml, {
      rest: restFontSheetInHead(code) ? 'head' : 'body',
    })) {
      failures.push(`built ${aboutFile} ${problem}`);
    }
  }
  // Every other built page that has switched links them as its source does.
  for (const page of PUBLIC_FONT_PAGES) {
    if (page.dist === null) continue;
    const pageHtml = builtHtml.find(({ file }) => relative(file) === page.dist)?.html;
    check(pageHtml !== undefined, `built ${page.dist} is missing`);
    if (pageHtml === undefined) continue;
    for (const problem of publicFontLinkProblems(pageHtml, { rest: page.rest })) {
      failures.push(`built ${page.dist} ${problem}`);
    }
  }

  // Nothing retired in the build: no Pretendard file but the share-image
  // subset, nothing under a retired folder, no built copy of a retired or
  // generator-input sheet, and no built text that loads or names Pretendard
  // as a font (scripts/lib/font-retirement.mts).
  for (const problem of retiredBuildFiles(distFiles.map(relative))) {
    failures.push(`built ${problem}`);
  }
  for (const file of distFiles) {
    if (!/\.(?:html|css|m?js|json|md|txt|svg|webmanifest|xml)$/iu.test(file)) continue;
    for (const reference of pretendardFontReferences(
      relative(file),
      await readFile(file, 'utf8'),
    )) {
      failures.push(`built ${relative(file)} loads or names Pretendard as a font: ${reference}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`App font guard failed:\n${failures.map((line) => `  - ${line}`).join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(
    `App font guard passed (Inter and Noto files, the full Inter, Hangul faces, Inter symbol faces, baked app faces and self-hosted sheets, ${textStacks.size} distinct text stacks, one source per script, coverage with ${recordedGapCount} recorded gaps, the public pages and the retired fonts${distMode ? ', built sheets, initial graph, install manifests and nothing retired in the build' : ''}).`,
  );
}
