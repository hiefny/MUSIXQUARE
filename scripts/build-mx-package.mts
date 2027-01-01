import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, type Metafile } from 'esbuild';

import { COPYRIGHT_YEAR } from '../src/core/copyright-year.ts';
import { PACKAGE_OUTPUT, readPackageManifest, type PackageManifest } from './lib/mx-package.mts';

/**
 * Builds the npm package of the terminal control tool into a git-ignored folder.
 * Run: node scripts/build-mx-package.mts
 *
 * scripts/mx/npm/manifest.json owns the package version. The root package.json
 * describes the private App product and never takes part in a publish.
 */

const README = 'scripts/mx/npm/README.md';
const ENTRY = 'scripts/mx.mts';

const REPOSITORY_ONLY =
  /<!-- repository-only:start -->\n(?:(?!<!-- repository-only)[\s\S])*<!-- repository-only:end -->\n*/gu;

/** Everything the published file may contain. A new import has to be reviewed here first. */
export const BUNDLE_INPUTS: readonly string[] = [
  'cloudflare/developer-api-catalog.ts',
  'scripts/mx.mts',
  'scripts/mx/banner.mts',
  'scripts/mx/browser.mts',
  'scripts/mx/cli.mts',
  'scripts/mx/install.mts',
  'scripts/mx/mcp.mts',
  'scripts/mx/pro.mts',
  'scripts/mx/program.mts',
  'scripts/mx/session.mts',
  'scripts/mx/startup.mts',
  'scripts/mx/tools.mts',
  'scripts/mx/youtube.mts',
  'src/control/client.ts',
  'src/control/protocol.ts',
];

/** The one Playwright this repository tests: package-lock.json pins its exact version. */
export function lockedPlaywrightVersion(root: string): string {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as {
    packages: Record<string, { version?: string } | undefined>;
  };
  const version = lock.packages['node_modules/playwright-core']?.version;
  if (!version || !/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error('package-lock.json has no exact playwright-core version.');
  }
  return version;
}

export function assertBundleClosure(metafile: Metafile): void {
  const inputs = Object.keys(metafile.inputs).sort();
  const unexpected = inputs.filter((input) => !BUNDLE_INPUTS.includes(input));
  const missing = BUNDLE_INPUTS.filter((input) => !inputs.includes(input));
  if (unexpected.length || missing.length) {
    throw new Error(
      `Package contents changed. Unexpected: ${unexpected.join(', ') || 'none'}. ` +
        `Missing: ${missing.join(', ') || 'none'}. Review BUNDLE_INPUTS.`,
    );
  }
  const outputs = Object.values(metafile.outputs);
  const imports = outputs.flatMap((output) => output.imports);
  const foreign = imports.filter(
    ({ path, kind }) =>
      !path.startsWith('node:') && !(path === 'playwright-core' && kind === 'dynamic-import'),
  );
  if (outputs.length !== 1 || foreign.length) {
    throw new Error(
      `The package must be one file that loads playwright-core on demand. ` +
        `Found: ${foreign.map(({ path, kind }) => `${path} (${kind})`).join(', ') || 'extra files'}.`,
    );
  }
}

/** The npm page never shows a block that is meant for readers of the repository. */
export function publishedReadme(text: string): string {
  const published = text.replace(REPOSITORY_ONLY, '');
  if (published.includes('repository-only')) {
    throw new Error(`${README} has a broken repository-only block.`);
  }
  return published;
}

function sourceCommit(root: string): string {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
}

function onlyBin(manifest: PackageManifest): { program: string; binPath: string } {
  const bin = Object.entries(manifest.bin);
  const [program, binPath] = bin[0] ?? [];
  if (bin.length !== 1 || !program || !binPath) throw new Error('Expected exactly one bin entry.');
  return { program, binPath };
}

/** No keepNames and no lower target: a function sent to the page must not call a helper. */
async function bundle(root: string, program: string, version: string): Promise<string> {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [ENTRY],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    charset: 'utf8',
    legalComments: 'none',
    sourcemap: false,
    minify: false,
    alias: { '@playwright/test': 'playwright-core' },
    external: ['playwright-core'],
    define: {
      // npx puts no command on the PATH, and without the version it can fetch another one,
      // whose browser build this version does not find.
      __MXQ_PROGRAM__: JSON.stringify(`npx ${program}@${version}`),
      __MXQ_VERSION__: JSON.stringify(version),
    },
    banner: {
      js: [
        '#!/usr/bin/env node',
        `// MUSIXQUARE control ${version}. License: AGPL-3.0-or-later, see LICENSE.`,
        `// Copyright (c) 2025-${COPYRIGHT_YEAR} MUSIXQUARE.`,
        '// Source: https://github.com/hiefny/MUSIXQUARE',
      ].join('\n'),
    },
    logLevel: 'silent',
  });
  if (result.warnings.length) {
    throw new Error(`esbuild warned: ${result.warnings.map(({ text }) => text).join(' ')}`);
  }
  const source = result.outputFiles.map(({ text }) => text).join('');
  if (source.includes('__name(')) {
    throw new Error('The bundle calls the keepNames helper, which a page does not have.');
  }
  assertBundleClosure(result.metafile);
  return source;
}

/** The output folder changes only after the README and the bundle have passed every check. */
export async function buildPackage(root: string, output: string): Promise<PackageManifest> {
  const manifest = readPackageManifest(root);
  const { program, binPath } = onlyBin(manifest);
  const readme = publishedReadme(readFileSync(join(root, README), 'utf8'));
  const source = await bundle(root, program, manifest.version);
  const published = {
    ...manifest,
    dependencies: { 'playwright-core': lockedPlaywrightVersion(root) },
    gitHead: sourceCommit(root),
  };

  rmSync(output, { recursive: true, force: true });
  mkdirSync(dirname(join(output, binPath)), { recursive: true });
  writeFileSync(join(output, binPath), source, { mode: 0o755 });
  copyFileSync(join(root, 'LICENSE'), join(output, 'LICENSE'));
  writeFileSync(join(output, 'README.md'), readme);
  writeFileSync(join(output, 'package.json'), `${JSON.stringify(published, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const { name, version } = await buildPackage(root, join(root, PACKAGE_OUTPUT));
  console.log(`[mx-package] Built ${name}@${version} in ${PACKAGE_OUTPUT}`);
}
