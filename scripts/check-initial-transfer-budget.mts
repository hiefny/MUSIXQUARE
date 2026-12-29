#!/usr/bin/env node
/**
 * Ratchet the production app's HTML-declared eager transfer graph.
 *
 * Each localized graph includes its index.html plus same-origin script, stylesheet,
 * modulepreload, preload, default-eager images (including responsive picture
 * candidates), video posters, and eager media references emitted into that
 * document. Media is eager when preload is in the HTML automatic state (empty
 * or `auto`) or autoplay overrides the preload hint. The font files an eager
 * stylesheet declares in @font-face count too, so the zero font budget also
 * holds if a font sheet ever moves into the initial graph. Runtime imports,
 * lazy font sheets, locale shards and diagnostics are excluded.
 * Raw bytes protect low-end parse/compile cost; deterministic level-9 gzip
 * bytes approximate a conservative HTTP transfer encoding in CI.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { LANGUAGE_OPTIONS, localizedAppPath } from '../src/i18n/locales.ts';
import {
  INITIAL_TRANSFER_BUDGET,
  INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO,
  type InitialTransferBudget,
} from './initial-transfer-budget-config.mts';

export { INITIAL_TRANSFER_BUDGET, INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO };
export type { InitialTransferBudget } from './initial-transfer-budget-config.mts';

export interface InitialTransferEntry {
  readonly url: string;
  readonly file: string;
  readonly rawBytes: number;
  readonly gzipBytes: number;
}

export interface InitialTransferMeasurement extends InitialTransferBudget {
  readonly entryScriptUrl: string;
  readonly entries: readonly InitialTransferEntry[];
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EAGER_LINK_RELATIONS = new Set(['modulepreload', 'preload', 'stylesheet']);
const FONT_EXTENSION = /\.(?:woff2?|ttf|otf)$/iu;
const JAVASCRIPT_EXTENSION = /\.(?:m?js)$/iu;
const CSS_EXTENSION = /\.css$/iu;
const LARGEST_ENTRIES_SHOWN = 10;
const INITIAL_TRANSFER_METRICS = [
  'entryScriptRawBytes',
  'entryScriptGzipBytes',
  'eagerJavaScriptGzipBytes',
  'eagerTotalRawBytes',
  'eagerTotalGzipBytes',
  'eagerFontBytes',
] as const satisfies readonly (keyof InitialTransferBudget)[];

function attributes(tag: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of tag.matchAll(/\b([\w:-]+)(?:\s*=\s*(?:(["'])(.*?)\2|([^\s"'=<>`]+)))?/gsu)) {
    const name = match[1];
    if (name !== undefined) {
      result.set(name.toLowerCase(), match[3] ?? match[4] ?? '');
    }
  }
  return result;
}

function srcsetUrls(value: string): string[] {
  return value
    .split(',')
    .map((candidate) => candidate.trim().split(/\s+/u, 1)[0])
    .filter((candidate): candidate is string => Boolean(candidate));
}

export function collectEagerAssetUrls(
  html: string,
  source = 'dist/index.html',
): {
  urls: string[];
  entryScriptUrl: string;
} {
  const urls: string[] = [];
  let entryScriptUrl: string | null = null;

  for (const match of html.matchAll(/<(script|link|source|img|audio|video)\b[^>]*>/giu)) {
    const matchedTagName = match[1];
    if (matchedTagName === undefined) continue;
    const tagName = matchedTagName.toLowerCase();
    const attrs = attributes(match[0]);

    if (tagName === 'script') {
      const url = attrs.get('src');
      if (!url) continue;
      urls.push(url);
      if ((attrs.get('type') ?? '').toLowerCase() === 'module') {
        if (entryScriptUrl !== null) {
          throw new Error(`${source} declares more than one module entry script.`);
        }
        entryScriptUrl = url;
      }
      continue;
    }

    if (tagName === 'link') {
      const relations = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/u).filter(Boolean);
      if (!relations.some((relation) => EAGER_LINK_RELATIONS.has(relation))) continue;
      const url = attrs.get('href');
      if (url) urls.push(url);
      urls.push(...srcsetUrls(attrs.get('imagesrcset') ?? ''));
      continue;
    }

    if (tagName === 'source') {
      // `srcset` belongs to responsive pictures. Counting every candidate is
      // intentionally conservative because CI has no browser viewport/DPR.
      urls.push(...srcsetUrls(attrs.get('srcset') ?? ''));
      continue;
    }

    if (tagName === 'img') {
      if ((attrs.get('loading') ?? '').trim().toLowerCase() === 'lazy') continue;
      const url = attrs.get('src');
      if (url) urls.push(url);
      const candidates = srcsetUrls(attrs.get('srcset') ?? '');
      urls.push(...candidates);
      continue;
    }

    if (tagName === 'video') {
      const poster = attrs.get('poster');
      if (poster) urls.push(poster);
    }

    const preload = attrs.get('preload');
    const hasAutomaticPreload =
      attrs.has('preload') && ['', 'auto'].includes((preload ?? '').trim().toLowerCase());
    if (!attrs.has('autoplay') && !hasAutomaticPreload) continue;
    const url = attrs.get('src');
    if (!url) {
      throw new Error(`Eager ${tagName} media must declare a directly measurable src.`);
    }
    urls.push(url);
  }

  if (entryScriptUrl === null) {
    throw new Error(`${source} does not declare a module entry script.`);
  }
  return { urls: [...new Set(urls)], entryScriptUrl };
}

function localAssetPath(distDirectory: string, assetUrl: string, base: URL): string | null {
  const trimmedUrl = assetUrl.trim();
  if (/^[a-z][a-z\d+.-]*:/iu.test(trimmedUrl) || trimmedUrl.startsWith('//')) {
    throw new Error(`Cross-origin/data eager asset cannot be budgeted: ${assetUrl}`);
  }
  const parsed = new URL(assetUrl, base);
  if (parsed.origin !== 'https://musixquare.invalid') {
    throw new Error(`Cross-origin/data eager asset cannot be budgeted: ${assetUrl}`);
  }

  const relativePath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
  if (!relativePath) return null;
  const target = path.resolve(distDirectory, ...relativePath.split('/'));
  const distPrefix = `${path.resolve(distDirectory)}${path.sep}`;
  if (!target.startsWith(distPrefix)) {
    throw new Error(`Eager asset escapes dist/: ${assetUrl}`);
  }
  return target;
}

/** The url() of every @font-face src in a stylesheet, as written. */
function declaredFontUrls(css: string): string[] {
  const urls: string[] = [];
  for (const face of css.matchAll(/@font-face\s*\{([^}]*)\}/giu)) {
    // A url() may hold a ';' (a data: URL), so the value runs to the first ';' outside one.
    const src = /(?:^|[;{\s])src\s*:\s*((?:[^;()]|\([^)]*\))+)/iu.exec(face[1] ?? '')?.[1] ?? '';
    for (const url of src.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/giu)) {
      if (url[2]) urls.push(url[2]);
    }
  }
  return urls;
}

function gzipBytes(contents: Uint8Array): number {
  return gzipSync(contents, { level: 9 }).byteLength;
}

type AssetCache = Map<string, { contents: Buffer; gzipBytes: number }>;

async function measurePage(
  distDirectory: string,
  appPath: string,
  assets: AssetCache,
): Promise<InitialTransferMeasurement> {
  const base = new URL(appPath, 'https://musixquare.invalid/');
  const htmlPath = path.join(distDirectory, appPath, 'index.html');
  const html = await readFile(htmlPath);
  const { urls, entryScriptUrl } = collectEagerAssetUrls(
    html.toString('utf8'),
    `dist${appPath}index.html`,
  );
  const entries: InitialTransferEntry[] = [
    {
      url: `${appPath}index.html`,
      file: htmlPath,
      rawBytes: html.byteLength,
      gzipBytes: gzipBytes(html),
    },
  ];

  const measured = new Set<string>();
  const measure = async (url: string): Promise<Buffer> => {
    const file = localAssetPath(distDirectory, url, base);
    if (!file) throw new Error(`Eager asset does not resolve to a file: ${url}`);
    let asset = assets.get(file);
    if (!asset) {
      const contents = await readFile(file).catch((error: unknown) => {
        throw new Error(`Eager asset is missing from dist/: ${url}`, { cause: error });
      });
      asset = { contents, gzipBytes: gzipBytes(contents) };
      assets.set(file, asset);
    }
    measured.add(url);
    entries.push({ url, file, rawBytes: asset.contents.byteLength, gzipBytes: asset.gzipBytes });
    return asset.contents;
  };
  const stylesheets: { url: string; css: string }[] = [];
  for (const url of urls) {
    const contents = await measure(url);
    if (CSS_EXTENSION.test(url.split(/[?#]/u, 1)[0] ?? '')) {
      stylesheets.push({ url, css: contents.toString('utf8') });
    }
  }
  // The fonts each eager stylesheet declares, resolved against that sheet.
  for (const { url: sheetUrl, css } of stylesheets) {
    for (const fontUrl of declaredFontUrls(css)) {
      if (/^[a-z][a-z\d+.-]*:/iu.test(fontUrl) || fontUrl.startsWith('//')) {
        throw new Error(
          `Cross-origin/data eager asset cannot be budgeted: ${fontUrl} in ${sheetUrl}`,
        );
      }
      const resolved = new URL(fontUrl, new URL(sheetUrl, base));
      const url = `${resolved.pathname}${resolved.search}`;
      if (!measured.has(url)) await measure(url);
    }
  }

  const entry = entries.find(({ url }) => url === entryScriptUrl);
  if (!entry) throw new Error(`Module entry is not measurable: ${entryScriptUrl}`);

  const javaScriptEntries = entries.filter(({ file }) => JAVASCRIPT_EXTENSION.test(file));
  const fontEntries = entries.filter(({ file }) => FONT_EXTENSION.test(file));

  return {
    entryScriptUrl,
    entryScriptRawBytes: entry.rawBytes,
    entryScriptGzipBytes: entry.gzipBytes,
    eagerJavaScriptGzipBytes: javaScriptEntries.reduce((sum, item) => sum + item.gzipBytes, 0),
    eagerTotalRawBytes: entries.reduce((sum, item) => sum + item.rawBytes, 0),
    eagerTotalGzipBytes: entries.reduce((sum, item) => sum + item.gzipBytes, 0),
    eagerFontBytes: fontEntries.reduce((sum, item) => sum + item.rawBytes, 0),
    entries,
  };
}

export function measureInitialTransfer(
  distDirectory = path.join(repoRoot, 'dist'),
): Promise<InitialTransferMeasurement> {
  return measurePage(distDirectory, '/', new Map());
}

function maintenanceCeilingBytes(limit: number): number {
  return limit === 0 ? 0 : Math.floor(limit * (1 - INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO));
}

export function assertInitialTransferBudget(
  measurement: InitialTransferBudget,
  budget: InitialTransferBudget = INITIAL_TRANSFER_BUDGET,
): void {
  const failures: string[] = [];
  for (const metric of INITIAL_TRANSFER_METRICS) {
    const limit = budget[metric];
    const actual = measurement[metric];
    const maintenanceCeiling = maintenanceCeilingBytes(limit);
    if (!Number.isFinite(actual)) failures.push(`${metric} was not measured`);
    else if (actual > maintenanceCeiling) {
      failures.push(
        `${metric}: ${actual} B > ${maintenanceCeiling} B maintenance ceiling ` +
          `(${limit} B architectural budget; ${INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO * 100}% reserved)`,
      );
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `Initial transfer budget exceeded:\n${failures.map((line) => `  - ${line}`).join('\n')}`,
    );
  }
}

/** The files to look at first when a page is over its budget. */
function largestEntries(entries: readonly InitialTransferEntry[]): string {
  const largest = entries
    .toSorted((a, b) => b.gzipBytes - a.gzipBytes)
    .slice(0, LARGEST_ENTRIES_SHOWN)
    .map(({ url, rawBytes, gzipBytes: size }) => `  - ${url}: gzip ${size} B, raw ${rawBytes} B`);
  return `Largest ${largest.length} of ${entries.length} eager files:\n${largest.join('\n')}`;
}

function kib(value: number): string {
  return `${(value / 1024).toFixed(1)} KiB`;
}

export async function checkLocalizedInitialTransfers(
  distDirectory = path.join(repoRoot, 'dist'),
  budget = INITIAL_TRANSFER_BUDGET,
): Promise<{ path: string; measurement: InitialTransferMeasurement }[]> {
  // Share compression work across pages, never their declared asset sets.
  const assets: AssetCache = new Map();
  const pages = [];
  for (const { code } of LANGUAGE_OPTIONS) {
    const appPath = localizedAppPath(code);
    let measurement: InitialTransferMeasurement | undefined;
    try {
      measurement = await measurePage(distDirectory, appPath, assets);
      assertInitialTransferBudget(measurement, budget);
      pages.push({ path: appPath, measurement });
    } catch (error) {
      const message = `${appPath} ${error instanceof Error ? error.message : String(error)}`;
      throw new Error(
        measurement ? `${message}\n${largestEntries(measurement.entries)}` : message,
        { cause: error },
      );
    }
  }
  return pages;
}

async function main(): Promise<void> {
  const pages = await checkLocalizedInitialTransfers();
  const peak = (metric: keyof InitialTransferBudget): string => {
    const largest = pages.reduce((a, b) =>
      a.measurement[metric] >= b.measurement[metric] ? a : b,
    );
    const bytes = largest.measurement[metric];
    const left = maintenanceCeilingBytes(INITIAL_TRANSFER_BUDGET[metric]) - bytes;
    return `${kib(bytes)} (${bytes} B at ${largest.path}, ${left} B left)`;
  };
  console.log(
    [
      `Initial transfer budget passed for ${pages.length} pages. Peak sizes, and what is left up to the maintenance ceiling:`,
      `entry raw ${peak('entryScriptRawBytes')}, gzip ${peak('entryScriptGzipBytes')}`,
      `eager JS gzip ${peak('eagerJavaScriptGzipBytes')}`,
      `eager total raw ${peak('eagerTotalRawBytes')}, gzip ${peak('eagerTotalGzipBytes')}`,
      `eager fonts ${peak('eagerFontBytes')}`,
      `${INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO * 100}% minimum headroom preserved for every positive budget`,
    ].join('\n  '),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
