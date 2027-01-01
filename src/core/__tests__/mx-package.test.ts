import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { Metafile } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  assertBundleClosure,
  buildPackage,
  BUNDLE_INPUTS,
  lockedPlaywrightVersion,
  publishedReadme,
} from '../../../scripts/build-mx-package.mts';
import { publishedVersions } from '../../../scripts/check-mx-package-version.mts';
import {
  distTagFor,
  PACKAGE_OUTPUT,
  parsePackageVersion,
  readPackageManifest,
} from '../../../scripts/lib/mx-package.mts';
import {
  checkNetworkGuard,
  checkNoAttempts,
  checkNoArtwork,
  jsonRpcReplies,
  smokeOptions,
} from '../../../scripts/smoke-mx-package.mts';
import { COPYRIGHT_YEAR } from '../copyright-year.ts';

const root = resolve('.');
const manifest = readPackageManifest(root);

function metafile(
  inputs: readonly string[],
  imports: Metafile['outputs'][string]['imports'] = [],
): Metafile {
  return {
    inputs: Object.fromEntries(inputs.map((path) => [path, { bytes: 1, imports: [] }])),
    outputs: { 'bin.mjs': { bytes: 1, inputs: {}, exports: [], imports } },
  };
}

describe('control tool npm package', () => {
  let work = '';
  let output = '';
  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), 'mx-package-test-'));
    output = join(work, 'package');
    await buildPackage(root, output);
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /** A repository of its own with just these files. */
  function fakeRoot(name: string, files: Record<string, string>): string {
    for (const [path, text] of Object.entries(files)) {
      const file = join(work, name, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    return join(work, name);
  }

  it('contains one runnable file, the manifest, the guide and the licence', () => {
    const files = readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
    expect(files.sort()).toEqual(['LICENSE', 'README.md', 'musixquare.mjs', 'package.json']);
    expect(readFileSync(join(output, 'LICENSE'))).toEqual(readFileSync('LICENSE'));
    const source = readFileSync(join(output, 'bin/musixquare.mjs'), 'utf8');
    expect(source.startsWith('#!/usr/bin/env node\n')).toBe(true);
    expect(source).toContain(`\n// Copyright (c) 2025-${COPYRIGHT_YEAR} MUSIXQUARE.\n`);
    expect(source).not.toContain('\r');
    expect(source).not.toContain('@playwright/test');
    expect(source).not.toContain('scripts/mx.mts mcp');
  });

  it('starts once without Playwright and reports the package version', () => {
    const bin = join(output, 'bin/musixquare.mjs');
    const start = (arg: string) =>
      spawnSync(process.execPath, [bin, arg], { encoding: 'utf8', timeout: 10_000 });
    const version = start('--version');
    expect(version.status, version.stderr).toBe(0);
    expect(version.stdout).toBe(`MUSIXQUARE ${manifest.version} · control API v2\n`);
    expect(start('--help').stdout.split('MUSIXQUARE control')).toHaveLength(2);
  });

  it('names each command as a person can type it, with the version that runs', () => {
    const bin = join(output, 'bin/musixquare.mjs');
    const { MXQR_ROOM: _room, MXQR_API_KEY: _key, ...env } = process.env;
    const start = (...args: string[]) =>
      spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', timeout: 10_000, env });
    // The package README knows only this form: npx puts no command of its own on the PATH.
    const run = `npx musixquare@${manifest.version}`;
    const help = start('--help').stdout;
    for (const command of ['browser --headed', 'install-browser [--headed]', 'playback get'])
      expect(help).toContain(`\n  ${run} ${command}\n`);
    expect(help).not.toMatch(/^ *musixquare /mu);
    expect(start('mcp').stderr).toContain(`run "${run} mcp --browser" instead.`);
    expect(readFileSync(bin, 'utf8')).toContain(JSON.stringify(run));
  });

  it('publishes an independent version, the exact locked Playwright and no scripts', () => {
    const published = JSON.parse(readFileSync(join(output, 'package.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as {
      packages: Record<string, { version: string; engines?: { node?: string } }>;
    };
    const playwright = lock.packages['node_modules/playwright-core'];
    expect(published).toMatchObject({
      name: 'musixquare',
      version: manifest.version,
      license: 'AGPL-3.0-or-later',
      type: 'module',
      bin: { musixquare: 'bin/musixquare.mjs' },
      files: ['bin/musixquare.mjs'],
      engines: { node: '>=22' },
      repository: { url: 'git+https://github.com/hiefny/MUSIXQUARE.git' },
      gitHead: expect.stringMatching(/^[0-9a-f]{40}$/u),
    });
    expect(published.dependencies).toEqual({ 'playwright-core': playwright?.version });
    for (const field of ['private', 'scripts', 'exports', 'main', 'devDependencies'])
      expect(published).not.toHaveProperty(field);
  });

  it('writes outside the App artifact, into an ignored folder', () => {
    expect(PACKAGE_OUTPUT.startsWith('dist')).toBe(false);
    expect(spawnSync('git', ['check-ignore', '-q', PACKAGE_OUTPUT]).status).toBe(0);
  });

  it('refuses any other source file, a static Playwright import or another package', () => {
    const lazy = { path: 'playwright-core', kind: 'dynamic-import', external: true } as const;
    expect(() => assertBundleClosure(metafile(BUNDLE_INPUTS, [lazy]))).not.toThrow();
    expect(() => assertBundleClosure(metafile([...BUNDLE_INPUTS, 'src/app.ts']))).toThrow(
      'src/app.ts',
    );
    expect(() => assertBundleClosure(metafile(BUNDLE_INPUTS.slice(1)))).toThrow('Missing');
    for (const bad of [
      { ...lazy, kind: 'import-statement' as const },
      { ...lazy, path: 'ws' },
    ])
      expect(() => assertBundleClosure(metafile(BUNDLE_INPUTS, [bad]))).toThrow('one file');
  });

  it('keeps the previous output when the bundle or the manifest is refused', async () => {
    const files = {
      'scripts/mx/npm/manifest.json': JSON.stringify(manifest),
      'scripts/mx/npm/README.md': '# Guide\n',
      'package/kept': '',
    };
    const attempt = (name: string, extra: Record<string, string>) => {
      const fake = fakeRoot(name, { ...files, ...extra });
      return { build: buildPackage(fake, join(fake, 'package')), kept: join(fake, 'package/kept') };
    };
    const other = attempt('closure', { 'scripts/mx.mts': 'console.log(1);' });
    await expect(other.build).rejects.toThrow('Review BUNDLE_INPUTS');
    const warned = attempt('warning', { 'scripts/mx.mts': 'console.log({ a: 1, a: 2 });' });
    await expect(warned.build).rejects.toThrow('esbuild warned');
    // What esbuild adds around a function under keepNames.
    const helper = attempt('helper', { 'scripts/mx.mts': '__name(() => 1, "sent");' });
    await expect(helper.build).rejects.toThrow('keepNames');
    const twoBins = { ...manifest, bin: { ...manifest.bin, second: 'bin/second.mjs' } };
    const bins = attempt('bins', { 'scripts/mx/npm/manifest.json': JSON.stringify(twoBins) });
    await expect(bins.build).rejects.toThrow('exactly one bin');
    const block = attempt('readme', {
      'scripts/mx/npm/README.md': '<!-- repository-only:start -->\nNotice\n\n# Guide\n',
    });
    await expect(block.build).rejects.toThrow('broken repository-only block');
    for (const { kept } of [other, warned, helper, bins, block])
      expect(existsSync(kept)).toBe(true);
  });

  it('leaves the repository-only notice out of the published guide', () => {
    const start = '<!-- repository-only:start -->\n';
    const end = '<!-- repository-only:end -->\n';
    const guide = '# Guide\n\nText\n';
    expect(publishedReadme(`${start}> Notice\n${end}\n${guide}`)).toBe(guide);
    expect(publishedReadme(guide)).toBe(guide);
    for (const broken of [
      `${start}> Notice\n\n${guide}`,
      `${end}\n${guide}`,
      `${start}> Notice\n${guide}${start}> Notice\n${end}`,
      `${start}> Notice\n${end}${end}${guide}`,
      `${start}> Notice\n${end}${guide}`.replaceAll('\n', '\r\n'),
    ])
      expect(() => publishedReadme(broken), broken).toThrow('broken repository-only block');

    // Holds with the block in the repository and after its removal.
    const repository = readFileSync('scripts/mx/npm/README.md', 'utf8');
    const published = readFileSync(join(output, 'README.md'), 'utf8');
    expect(published.startsWith('# MUSIXQUARE control\n')).toBe(true);
    expect(published).not.toMatch(/repository-only|not on npm yet/u);
    expect(repository.endsWith(published)).toBe(true);
    if (!repository.includes('repository-only')) expect(published).toBe(repository);
  });

  it('takes only an exact Playwright version from the lock file', () => {
    const lock = (version?: string) =>
      fakeRoot('lock', {
        'package-lock.json': JSON.stringify({
          packages: { 'node_modules/playwright-core': { version } },
        }),
      });
    expect(lockedPlaywrightVersion(lock('1.2.3'))).toBe('1.2.3');
    for (const version of [undefined, '^1.2.3', '1.2.3-beta'])
      expect(() => lockedPlaywrightVersion(lock(version))).toThrow('no exact playwright-core');
  });

  it('names the package version in every pinned example', () => {
    // The guide joins this list in the change that first shows the npx commands.
    for (const path of ['scripts/mx/npm/README.md']) {
      const pinned = [...readFileSync(path, 'utf8').matchAll(/musixquare@(\d[\w.-]*\w)/gu)];
      expect(pinned.length, path).toBeGreaterThan(0);
      for (const match of pinned) expect(match[1], path).toBe(manifest.version);
    }
  });

  it('keeps the window options in the examples people copy', () => {
    // YouTube plays only in a window, so the first example and the MCP example
    // open one, and the section about running without one names what it refuses.
    const readme = readFileSync('scripts/mx/npm/README.md', 'utf8');
    const run = `npx musixquare@${manifest.version}`;
    for (const text of [
      `${run} install-browser --headed`,
      `${run} browser --headed`,
      `${run} install-browser\n`,
      `${run} browser --headless`,
      `"args": ["-y", "musixquare@${manifest.version}", "mcp", "--browser", "--headed"]`,
      `"args": ["/c", "npx", "-y", "musixquare@${manifest.version}", "mcp", "--browser", "--headed"]`,
      'WINDOW_REQUIRED',
    ])
      expect(readme, text).toContain(text);
  });
});

describe('npm publish checks', () => {
  it.each([
    ['0.1.1', ['0.0.0-stage', '0.1.0'], 'latest'],
    ['0.10.0', ['0.9.9'], 'latest'],
    ['0.2.0-rc.1', ['0.1.0', '0.3.0'], 'next'],
  ])('gives %s after %j the tag %s', (version, published, tag) => {
    expect(distTagFor(version, published)).toBe(tag);
  });

  it('refuses a used, lower or malformed version', () => {
    expect(() => distTagFor('0.1.0-rc.1', ['0.1.0-rc.1'])).toThrow('already published');
    expect(() => distTagFor('0.1.9', ['0.2.0'])).toThrow('not higher');
    for (const version of ['v0.1.0', '0.1', '0.1.0-stage', '0.1.0+1'])
      expect(() => parsePackageVersion(version)).toThrow(version);
  });

  it('separates a missing package from a registry fault', async () => {
    const answer = (status: number, body: unknown) =>
      vi.fn<typeof fetch>(async () => Response.json(body, { status }));
    await expect(
      publishedVersions('x', answer(200, { versions: { '0.1.0': {} } })),
    ).resolves.toEqual(['0.1.0']);
    await expect(publishedVersions('x', answer(404, {}))).rejects.toThrow('by hand');
    await expect(publishedVersions('x', answer(503, {}))).rejects.toThrow('HTTP 503');
    await expect(publishedVersions('x', answer(200, {}))).rejects.toThrow('no version list');
  });

  it('hands the dist-tag to the workflow and fails without one', () => {
    const work = mkdtempSync(join(tmpdir(), 'mx-package-tag-'));
    const output = join(work, 'output');
    writeFileSync(output, '');
    const start = (body: unknown, status = 200) => {
      const stub = `globalThis.fetch = async () => Response.json(${JSON.stringify(body)}, { status: ${status} });`;
      return spawnSync(
        process.execPath,
        [
          `--import=data:text/javascript,${encodeURIComponent(stub)}`,
          'scripts/check-mx-package-version.mts',
        ],
        { encoding: 'utf8', timeout: 10_000, env: { ...process.env, GITHUB_OUTPUT: output } },
      );
    };
    try {
      expect(start({}, 404).status).toBe(1);
      expect(start({ versions: { [manifest.version]: {} } }).status).toBe(1);
      expect(readFileSync(output, 'utf8')).toBe('');
      const passed = start({ versions: { '0.0.1': {} } });
      expect(passed.status, passed.stderr).toBe(0);
      const tag = manifest.version.includes('-') ? 'next' : 'latest';
      expect(readFileSync(output, 'utf8')).toBe(`dist_tag=${tag}\n`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('refuses a mistyped smoke option and an empty tarball path', () => {
    expect(smokeOptions([])).toEqual({ tarball: undefined, registry: false });
    expect(smokeOptions(['--tarball=a.tgz', '--registry'])).toEqual({
      tarball: resolve('a.tgz'),
      registry: true,
    });
    for (const option of ['--regsitry', '--tarball=', 'a.tgz'])
      expect(() => smokeOptions([option])).toThrow(`Unknown option: ${option}`);
  });

  it('finds start screen artwork on either stream of the installed command', () => {
    const text = 'MUSIXQUARE 1.2.3 · control API v2\n';
    expect(() => checkNoArtwork({ code: 0, stdout: text, stderr: text })).not.toThrow();
    for (const art of ['█▀█', '▄', '\x1b[2mmusixquare\x1b[22m'])
      for (const streams of [
        { stdout: art, stderr: '' },
        { stdout: '', stderr: art },
      ])
        expect(() => checkNoArtwork({ code: 0, ...streams })).toThrow('start screen');
  });

  it('lets the smoke test reach this computer alone and records other attempts', async () => {
    const work = mkdtempSync(join(tmpdir(), 'mx-package-guard-'));
    try {
      await expect(checkNetworkGuard(work)).resolves.toBeUndefined();
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('fails the smoke test after a single attempt to reach another computer', () => {
    const work = mkdtempSync(join(tmpdir(), 'mx-package-attempts-'));
    const log = join(work, 'attempts.log');
    try {
      writeFileSync(log, '');
      expect(() => checkNoAttempts(log)).not.toThrow();
      writeFileSync(log, '192.0.2.1\n');
      expect(() => checkNoAttempts(log)).toThrow('Connections to other computers: 192.0.2.1.');
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('accepts only JSON-RPC lines from the installed MCP server', () => {
    const result = (stdout: string) => ({ code: 0, stdout, stderr: '' });
    expect(jsonRpcReplies(result('{"jsonrpc":"2.0","id":1}\n'))).toHaveLength(1);
    for (const stdout of ['', 'banner\n{"jsonrpc":"2.0"}\n', '{"jsonrpc":"2.0"}\n\n', '{"id":1}\n'])
      expect(() => jsonRpcReplies(result(stdout))).toThrow('[mx-package]');
  });
});
