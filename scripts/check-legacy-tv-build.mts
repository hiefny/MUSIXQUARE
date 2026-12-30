import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import postcss from 'postcss';

import { CLASSIC_RUNTIME_ASSETS, type ClassicRuntimeAsset } from './classic-runtime-assets.ts';
import { collectActiveStartupAssets } from './service-worker-app-shell-guard-lib.mts';
import { SERVICE_WORKER_OUTPUT_PATH } from './service-worker-asset.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');
const distDirectory = path.join(repoRoot, 'dist');

function localAssetPath(url: string): string {
  const parsed = new URL(url, 'https://musixquare.invalid/');
  if (parsed.origin !== 'https://musixquare.invalid') {
    throw new Error(`Legacy TV build references a cross-origin initial asset: ${url}`);
  }
  const relative = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
  const target = path.resolve(distDirectory, ...relative.split('/'));
  const prefix = `${distDirectory}${path.sep}`;
  if (!target.startsWith(prefix)) throw new Error(`Legacy TV asset escapes dist/: ${url}`);
  return target;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'iu').exec(tag);
  return match?.[2] ?? null;
}

function appAssetUrls(html: string): { cssUrl: string; mainUrl: string } {
  const activeStartupAssets = collectActiveStartupAssets(html);
  if (activeStartupAssets.includes('/noscript.css')) {
    throw new Error('Legacy no-script stylesheet escaped its inert <noscript> owner.');
  }
  const noScriptBlocks = html.match(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/giu) ?? [];
  if (noScriptBlocks.filter((block) => /href=(["'])\/noscript\.css\1/iu.test(block)).length !== 1) {
    throw new Error('Expected exactly one inert /noscript.css reference in the built document.');
  }

  const stylesheetTags = html.match(/<link\b[^>]*\brel=(["'])stylesheet\1[^>]*>/giu) ?? [];
  const localStylesheets = stylesheetTags
    .map((tag) => attribute(tag, 'href'))
    .filter((value): value is string => value !== null && value.startsWith('/assets/main-'));
  if (localStylesheets.length !== 1) {
    throw new Error(`Expected one hashed app stylesheet, found ${localStylesheets.length}.`);
  }

  const moduleTags = html.match(/<script\b[^>]*\btype=(["'])module\1[^>]*>/giu) ?? [];
  const mainScripts = moduleTags
    .map((tag) => attribute(tag, 'src'))
    .filter((value): value is string => value !== null && value.startsWith('/assets/main-'));
  if (mainScripts.length !== 1) {
    throw new Error(`Expected one hashed app module entry, found ${mainScripts.length}.`);
  }
  return { cssUrl: localStylesheets[0]!, mainUrl: mainScripts[0]! };
}

export function assertLegacyCss(css: string): void {
  const root = postcss.parse(css);
  const layers: string[] = [];
  root.walkAtRules('layer', (rule) => {
    layers.push(rule.params);
  });
  if (layers.length > 0) throw new Error(`Built CSS still contains @layer: ${layers.join(', ')}`);
  if (/\brevert-layer\b/u.test(css))
    throw new Error('Built CSS contains unsupported revert-layer.');
  if (/:is\(/u.test(css)) throw new Error('Built CSS contains unsupported :is().');
  if (/:not\([^)]*,/u.test(css)) {
    throw new Error('Built CSS contains a selector-list :not() unsupported by Chromium 79.');
  }

  // Chromium 79 predates :where(), so it drops every rule whose selector list
  // has one. The hover gate (:where(html[data-hover-pointer])) may cost the TV
  // engines their hover looks, never a focus, press or state style that the
  // minifier merged into the same rule.
  const mixedWhereRules: string[] = [];
  root.walkRules((rule) => {
    const parent = rule.parent as { type?: string; name?: string } | undefined;
    if (parent?.type === 'atrule' && /keyframes$/u.test(parent.name ?? '')) return;
    const gated = rule.selectors.map((selector) => selector.includes(':where('));
    if (gated.includes(true) && gated.includes(false)) mixedWhereRules.push(rule.selector);
  });
  if (mixedWhereRules.length > 0) {
    throw new Error(
      `Built CSS mixes :where() and plain selectors in one rule, which Chromium 79 drops whole: ${mixedWhereRules.slice(0, 3).join(' | ')}`,
    );
  }

  // Chromium 86 and 87 know :focus-visible but not :where(), so they drop
  // every focus ring under the keyboard gate (docs/known-accepted.md #20).
  // Some controls turn the browser's own ring off and the PIN choice radios
  // are transparent, so those engines read an ungated copy of the global
  // ring and the choice row ring under @supports not selector(:where(*)).
  const ringsWithoutWhere = new Set<string>();
  root.walkAtRules('supports', (test) => {
    if (test.params.replace(/\s+/gu, '') !== 'notselector(:where(*))') return;
    test.walkRules((rule) => {
      const draws = rule.nodes.some(
        (node) => node.type === 'decl' && node.prop === 'outline' && !/\bnone\b/u.test(node.value),
      );
      if (!draws) return;
      for (const selector of rule.selectors) {
        if (selector.includes(':where(')) continue;
        ringsWithoutWhere.add(selector.replaceAll(':not(#\\#)', '').replace(/\s+/gu, ''));
      }
    });
  });
  for (const ring of [
    ':focus-visible',
    '.dialog-choice-radio:focus-visible+.dialog-choice-surface',
  ]) {
    if (!ringsWithoutWhere.has(ring)) {
      throw new Error(`Built CSS lost the focus ring that engines without :where() read: ${ring}`);
    }
  }

  let hasLegacyBootBodyFallback = false;
  let hasLegacyBootFailureFallback = false;
  root.walkRules((rule) => {
    // Layer lowering can insert its impossible-ID specificity padding on
    // any compound selector. Ignore only that generated token when locating
    // the required boot surfaces; keep real selectors and :has() intact.
    const selector = rule.selector.replaceAll(':not(#\\#)', '');
    if (
      selector.includes('html.setup-boot-block body') &&
      !selector.includes(':has(') &&
      rule.nodes.some((node) => node.type === 'decl' && node.prop === 'animation')
    ) {
      hasLegacyBootBodyFallback = true;
    }
    if (
      /body\s*>\s*\.bootstrap-failure/u.test(selector) &&
      !selector.includes(':has(') &&
      rule.nodes.some((node) => node.type === 'decl' && node.prop === 'display')
    ) {
      hasLegacyBootFailureFallback = true;
    }
  });
  if (!hasLegacyBootBodyFallback || !hasLegacyBootFailureFallback) {
    throw new Error('Built CSS lost the selector-safe delayed boot failure surface.');
  }

  let hasPhysicalOverlayEdges = false;
  root.walkRules((rule) => {
    if (
      !rule.selectors.some(
        (selector) => selector.replaceAll(':not(#\\#)', '') === '.file-drop-feedback',
      )
    )
      return;
    const edges = new Map(
      rule.nodes.flatMap((node) =>
        node.type === 'decl' ? [[node.prop, node.value] as const] : [],
      ),
    );
    if (['top', 'right', 'bottom', 'left'].every((edge) => edges.get(edge) === '0')) {
      hasPhysicalOverlayEdges = true;
    }
  });
  if (!hasPhysicalOverlayEdges) {
    throw new Error('Built CSS lost physical fullscreen overlay edges required by Chromium 79.');
  }

  // The build writes these short forms out for Chromium 79, but not when their
  // value holds a var(). That engine then drops the whole line.
  root.walkDecls(
    /^(?:(?:padding|margin)-(?:inline|block)|inset(?:-(?:inline|block)(?:-(?:start|end))?)?)$/u,
    (declaration) => {
      throw new Error(
        `Built CSS keeps ${declaration.prop}: ${declaration.value}, which Chromium 79 cannot read. Write its sides out.`,
      );
    },
  );

  for (const sentinel of [
    '--bg:',
    '.onboarding-overlay',
    'body.fouc-loaded',
    'body.overlay-open .bottom-nav',
  ]) {
    if (!css.replaceAll(':not(#\\#)', '').includes(sentinel))
      throw new Error(`Built CSS lost legacy sentinel: ${sentinel}`);
  }
}

// iOS Safari honours only the prefixed property. Without it, long-pressing a
// playlist row selects its text before the reorder drag starts.
export function assertTouchSelectionCss(css: string): void {
  if (!/-webkit-user-select:\s*none/u.test(css)) {
    throw new Error('Built CSS lost -webkit-user-select: none, which iOS Safari needs.');
  }
}

const UNSUPPORTED_RUNTIME_CALLS = [
  '.replaceAll(',
  '.at(',
  '.findLast(',
  '.findLastIndex(',
  '.toReversed(',
  '.toSorted(',
  '.toSpliced(',
  'Object.hasOwn(',
  'Promise.any(',
  'AbortSignal.any(',
  'AbortSignal.timeout(',
] as const;

const classicRuntimeAssets: readonly ClassicRuntimeAsset[] = CLASSIC_RUNTIME_ASSETS;

/** The scripts at the root of dist/ that the build compiles for older engines. */
export const LEGACY_ROOT_SCRIPTS: readonly string[] = [
  ...classicRuntimeAssets
    .filter((asset) => asset.target === 'es2018')
    .map((asset) => asset.outputPath),
  SERVICE_WORKER_OUTPUT_PATH,
];

/**
 * Return the first runtime call the legacy TV engines lack, or null.
 *
 * A method pattern needs a receiver. Minified output can spread the result of
 * a function the minifier named `at` (`{...at(r)}`), so a method pattern whose
 * dot is the last dot of a spread is not a method call.
 */
export function findUnpolyfilledRuntimeCall(source: string): string | null {
  for (const call of UNSUPPORTED_RUNTIME_CALLS) {
    for (let index = source.indexOf(call); index !== -1; index = source.indexOf(call, index + 1)) {
      if (!call.startsWith('.') || source[index - 1] !== '.') return call;
    }
  }
  return null;
}

async function assertLegacyJavaScript(mainPath: string): Promise<void> {
  const assetsDirectory = path.dirname(mainPath);
  // The App's chunks and the screensaver page's script are both in assets/.
  const javaScriptFiles = [
    ...(await readdir(assetsDirectory))
      .filter((name) => name.endsWith('.js'))
      .map((name) => path.join(assetsDirectory, name)),
    ...LEGACY_ROOT_SCRIPTS.map((name) => path.join(distDirectory, name)),
  ];

  for (const file of javaScriptFiles) {
    const unsupportedRuntimeCall = findUnpolyfilledRuntimeCall(await readFile(file, 'utf8'));
    if (unsupportedRuntimeCall) {
      throw new Error(
        `${path.relative(repoRoot, file)} contains unpolyfilled ${unsupportedRuntimeCall}`,
      );
    }
  }

  const bootstrap = await readFile(path.join(distDirectory, 'bootstrap.js'), 'utf8');
  for (const requiredPrimitive of [
    'replaceChildren',
    'randomUUID',
    'throwIfAborted',
    'mxqr-signal-probe',
  ]) {
    if (!bootstrap.includes(requiredPrimitive)) {
      throw new Error(
        `Early bootstrap lost the Chromium 79 ${requiredPrimitive} compatibility shim.`,
      );
    }
  }
}

async function assertNoScriptFallback(): Promise<void> {
  const source = await readFile(path.join(distDirectory, 'noscript.css'), 'utf8');
  if (!/body\s*\{[^}]*opacity:\s*1\s*!important/isu.test(source)) {
    throw new Error('Legacy no-script stylesheet does not reveal the document body.');
  }
  if (/@layer\b|:(?:has|is|where)\(/u.test(source)) {
    throw new Error('Legacy no-script stylesheet contains an unsupported CSS construct.');
  }
}

async function main(): Promise<void> {
  const html = await readFile(path.join(distDirectory, 'index.html'), 'utf8');
  const { cssUrl, mainUrl } = appAssetUrls(html);
  const cssPath = localAssetPath(cssUrl);
  const mainPath = localAssetPath(mainUrl);
  const css = await readFile(cssPath, 'utf8');
  await assertLegacyJavaScript(mainPath);
  await assertNoScriptFallback();
  assertLegacyCss(css);
  assertTouchSelectionCss(css);
  process.stdout.write(
    `[legacy-tv-build] Chromium 79 static compatibility checks passed: ${path.basename(mainPath)}, ${path.basename(cssPath)}\n`,
  );
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) await main();
