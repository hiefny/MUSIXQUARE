import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { LANGUAGE_OPTIONS, localizedAppPath } from '../../i18n/locales.ts';

import {
  createViteConfig,
  oversizedSecondaryJavaScriptChunks,
  SECONDARY_JAVASCRIPT_CHUNK_RAW_LIMIT_BYTES,
} from '../../../vite.config.ts';
import {
  INITIAL_TRANSFER_BUDGET,
  INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO,
  assertInitialTransferBudget,
  checkLocalizedInitialTransfers,
  collectEagerAssetUrls,
  measureInitialTransfer,
} from '../../../scripts/check-initial-transfer-budget.mts';

const temporaryDirectories: string[] = [];

function fixture(): string {
  const directory = mkdtempSync(join(tmpdir(), 'mxqr-transfer-budget-'));
  temporaryDirectories.push(directory);
  mkdirSync(join(directory, 'assets'));
  writeFileSync(
    join(directory, 'index.html'),
    [
      '<!doctype html>',
      '<script src="/bootstrap.js?cache=v1"></script>',
      '<link rel="stylesheet" href="/assets/main.css">',
      '<link rel="modulepreload" href="/assets/runtime.js">',
      '<script type="module" src="/assets/main.js"></script>',
      '<audio src="/dummy_audio.mp3" preload="auto"></audio>',
    ].join('\n'),
  );
  writeFileSync(join(directory, 'bootstrap.js'), 'bootstrap();');
  writeFileSync(join(directory, 'assets', 'main.css'), 'body{color:red}');
  writeFileSync(join(directory, 'assets', 'runtime.js'), 'export const runtime=1;');
  writeFileSync(join(directory, 'assets', 'main.js'), 'import"./runtime.js";start();');
  writeFileSync(join(directory, 'dummy_audio.mp3'), Buffer.from([0x49, 0x44, 0x33, 0x04]));
  return directory;
}

function localizedFixture(): { directory: string; html: string } {
  const directory = fixture();
  const html = readFileSync(join(directory, 'index.html'), 'utf8');
  for (const { code } of LANGUAGE_OPTIONS) {
    const folder = join(directory, localizedAppPath(code));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'index.html'), html);
  }
  return { directory, html };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('initial transfer budget', () => {
  it('collects only HTML-declared eager assets and identifies the module entry', () => {
    expect(
      collectEagerAssetUrls(`
        <link rel="stylesheet" href="/main.css">
        <link rel="preload" as="font" href="/font.woff2">
        <link rel="preload" as="image" imagesrcset="/preload-small.webp 1x, /preload-big.webp 2x">
        <link rel="icon" href="/icon.png">
        <script src="/boot.js"></script>
        <script type="module" src="/main.js"></script>
        <picture>
          <source type="image/avif" srcset="/hero.avif 1x, /hero-2x.avif 2x">
          <source type="image/webp" srcset="/hero.webp 1x, /hero-2x.webp 2x">
        </picture>
        <img src="/hero.png" srcset="/hero-2x.png 2x, /hero-wide.png 1200w">
        <img src="/lazy.png" loading="lazy">
        <img alt="runtime-populated">
        <audio src="/unlock.mp3" preload="auto"></audio>
        <audio src="/empty-preload.mp3" preload></audio>
        <video src="/autoplay-none.mp4" preload="none" autoplay></video>
        <video src="/intro.mp4" poster="/poster.jpg" preload="metadata"></video>
        <audio src="/none.mp3" preload="none"></audio>
        <video src="/deferred.mp4"></video>
      `),
    ).toEqual({
      urls: [
        '/main.css',
        '/font.woff2',
        '/preload-small.webp',
        '/preload-big.webp',
        '/boot.js',
        '/main.js',
        '/hero.avif',
        '/hero-2x.avif',
        '/hero.webp',
        '/hero-2x.webp',
        '/hero.png',
        '/hero-2x.png',
        '/hero-wide.png',
        '/unlock.mp3',
        '/empty-preload.mp3',
        '/autoplay-none.mp4',
        '/poster.jpg',
      ],
      entryScriptUrl: '/main.js',
    });
  });

  it('fails closed when eager media has no directly measurable source', () => {
    expect(() =>
      collectEagerAssetUrls(`
        <script type="module" src="/main.js"></script>
        <video autoplay preload="none"></video>
      `),
    ).toThrow('directly measurable src');
  });

  it('measures raw and deterministic gzip bytes across the eager graph', async () => {
    const directory = fixture();
    const measurement = await measureInitialTransfer(directory);

    expect(measurement.entryScriptUrl).toBe('/assets/main.js');
    expect(measurement.entryScriptRawBytes).toBe(
      Buffer.byteLength('import"./runtime.js";start();'),
    );
    expect(measurement.entryScriptGzipBytes).toBe(
      gzipSync('import"./runtime.js";start();', { level: 9 }).byteLength,
    );
    expect(measurement.entries.map(({ url }) => url)).toEqual([
      '/index.html',
      '/bootstrap.js?cache=v1',
      '/assets/main.css',
      '/assets/runtime.js',
      '/assets/main.js',
      '/dummy_audio.mp3',
    ]);
    expect(measurement.entries.find(({ url }) => url === '/dummy_audio.mp3')?.rawBytes).toBe(4);
    expect(measurement.eagerFontBytes).toBe(0);
  });

  it('checks every generated language and resolves its own eager assets against that page', async () => {
    const { directory, html } = localizedFixture();
    const greek = join(directory, 'el', 'index.html');
    writeFileSync(greek, html + '<link rel="stylesheet" href="extra.css">');
    await expect(checkLocalizedInitialTransfers(directory)).rejects.toThrow(/\/el\/.*extra\.css/u);
    writeFileSync(join(directory, 'el', 'extra.css'), 'body{color:green}');
    const pages = await checkLocalizedInitialTransfers(directory);
    expect(pages.map((page) => page.path)).toEqual(
      LANGUAGE_OPTIONS.map(({ code }) => localizedAppPath(code)),
    );
    const root = pages.find((page) => page.path === '/')!;
    const localized = pages.find((page) => page.path === '/el/')!;
    expect(localized.measurement.eagerTotalGzipBytes).toBeGreaterThan(
      root.measurement.eagerTotalGzipBytes,
    );
    const budget = {
      ...INITIAL_TRANSFER_BUDGET,
      eagerTotalGzipBytes: Math.ceil(
        root.measurement.eagerTotalGzipBytes / (1 - INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO),
      ),
    };
    expect(() => assertInitialTransferBudget(root.measurement, budget)).not.toThrow();
    await expect(checkLocalizedInitialTransfers(directory, budget)).rejects.toThrow(
      /\/el\/[\s\S]*eagerTotalGzipBytes/u,
    );
  });

  it('lists the largest eager files of the page that is over the budget', async () => {
    const { directory } = localizedFixture();
    writeFileSync(
      join(directory, 'assets', 'runtime.js'),
      Array.from({ length: 200 }, (_, index) => `export const value${index}=${index};`).join('\n'),
    );
    const root = await measureInitialTransfer(directory);
    const runtime = root.entries.find(({ url }) => url === '/assets/runtime.js')!;
    const budget = { ...INITIAL_TRANSFER_BUDGET, eagerTotalGzipBytes: 1 };

    const error: unknown = await checkLocalizedInitialTransfers(directory, budget).catch(
      (reason: unknown) => reason,
    );

    const lines = (error as Error).message.split('\n');
    expect(lines[0]).toBe('/ Initial transfer budget exceeded:');
    expect(lines[2]).toBe('Largest 6 of 6 eager files:');
    expect(lines[3]).toBe(
      `  - /assets/runtime.js: gzip ${runtime.gzipBytes} B, raw ${runtime.rawBytes} B`,
    );
    expect(lines).toHaveLength(9);
  });

  it('reports a missing localized entry even when the root passes', async () => {
    const { directory } = localizedFixture();
    rmSync(join(directory, 'ko', 'index.html'));
    await expect(checkLocalizedInitialTransfers(directory)).rejects.toThrow(/\/ko\/.*index\.html/u);
  });

  it('counts the font files an eager stylesheet declares as eager font bytes', async () => {
    const directory = fixture();
    writeFileSync(
      join(directory, 'assets', 'main.css'),
      [
        "@font-face{font-family:Inter;src:url(./inter-latin.woff2)format('woff2')}",
        "@font-face{font-family:'Noto Sans KR';src:url(\"/assets/kr.119.woff2\") format('woff2')}",
        '@font-face{font-family:Inter;src:url(inter-latin.woff2)format("woff2")}',
        'body{background:url(./bg.png)}',
      ].join(''),
    );
    writeFileSync(join(directory, 'assets', 'inter-latin.woff2'), Buffer.alloc(7));
    writeFileSync(join(directory, 'assets', 'kr.119.woff2'), Buffer.alloc(5));
    writeFileSync(join(directory, 'assets', 'bg.png'), Buffer.alloc(3));

    const measurement = await measureInitialTransfer(directory);

    expect(measurement.entries.map(({ url }) => url)).toEqual([
      '/index.html',
      '/bootstrap.js?cache=v1',
      '/assets/main.css',
      '/assets/runtime.js',
      '/assets/main.js',
      '/dummy_audio.mp3',
      '/assets/inter-latin.woff2',
      '/assets/kr.119.woff2',
    ]);
    expect(measurement.eagerFontBytes).toBe(12);
    expect(() => assertInitialTransferBudget(measurement)).toThrow(
      'eagerFontBytes: 12 B > 0 B maintenance ceiling',
    );
  });

  it('fails closed when an eager stylesheet declares a remote, inline or missing font', async () => {
    const remoteDirectory = fixture();
    writeFileSync(
      join(remoteDirectory, 'assets', 'main.css'),
      "@font-face{font-family:Inter;src:url(https://fonts.gstatic.com/s/inter/v20/a.woff2)format('woff2')}",
    );
    await expect(measureInitialTransfer(remoteDirectory)).rejects.toThrow('Cross-origin');

    const inlineDirectory = fixture();
    writeFileSync(
      join(inlineDirectory, 'assets', 'main.css'),
      "@font-face{font-family:Inter;src:url(data:font/woff2;base64,d09GMg)format('woff2')}",
    );
    await expect(measureInitialTransfer(inlineDirectory)).rejects.toThrow('data');

    const missingDirectory = fixture();
    writeFileSync(
      join(missingDirectory, 'assets', 'main.css'),
      "@font-face{font-family:Inter;src:url(./gone.woff2)format('woff2')}",
    );
    await expect(measureInitialTransfer(missingDirectory)).rejects.toThrow('missing from dist');
  });

  it('rejects every metric independently and keeps the checked build wired', () => {
    const passing = Object.fromEntries(
      Object.entries(INITIAL_TRANSFER_BUDGET).map(([metric, limit]) => [
        metric,
        limit === 0 ? 0 : Math.floor(limit * (1 - INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO)),
      ]),
    ) as typeof INITIAL_TRANSFER_BUDGET;
    expect(() => assertInitialTransferBudget(passing)).not.toThrow();

    for (const metric of Object.keys(INITIAL_TRANSFER_BUDGET) as Array<
      keyof typeof INITIAL_TRANSFER_BUDGET
    >) {
      const limit = INITIAL_TRANSFER_BUDGET[metric];
      const maintenanceCeiling =
        limit === 0 ? 0 : Math.floor(limit * (1 - INITIAL_TRANSFER_MINIMUM_HEADROOM_RATIO));
      expect(() =>
        assertInitialTransferBudget({ ...passing, [metric]: maintenanceCeiling + 1 }),
      ).toThrow(metric);
    }

    expect(() => assertInitialTransferBudget({ ...INITIAL_TRANSFER_BUDGET })).toThrow(
      'maintenance ceiling',
    );

    const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts['guard:initial-transfer-budget']).toContain(
      'check-initial-transfer-budget.mts',
    );
    expect(packageJson.scripts['build:checked']).toContain('guard:initial-transfer-budget');
  });

  it('aligns the main-entry warning while retaining a strict secondary-chunk limit', () => {
    expect(createViteConfig({}).build?.chunkSizeWarningLimit).toBe(
      INITIAL_TRANSFER_BUDGET.entryScriptRawBytes / 1_000,
    );
    expect(
      oversizedSecondaryJavaScriptChunks([
        {
          fileName: 'assets/main.js',
          name: 'main',
          isEntry: true,
          rawBytes: INITIAL_TRANSFER_BUDGET.entryScriptRawBytes,
        },
        {
          fileName: 'assets/lazy-at-limit.js',
          name: 'lazy-at-limit',
          isEntry: false,
          rawBytes: SECONDARY_JAVASCRIPT_CHUNK_RAW_LIMIT_BYTES,
        },
        {
          fileName: 'assets/lazy-over.js',
          name: 'lazy-over',
          isEntry: false,
          rawBytes: SECONDARY_JAVASCRIPT_CHUNK_RAW_LIMIT_BYTES + 1,
        },
        {
          fileName: 'assets/landing-over.js',
          name: 'landing',
          isEntry: true,
          rawBytes: SECONDARY_JAVASCRIPT_CHUNK_RAW_LIMIT_BYTES + 1,
        },
      ]).map(({ fileName }) => fileName),
    ).toEqual(['assets/lazy-over.js', 'assets/landing-over.js']);
  });

  it('fails closed when an eager transfer is cross-origin, data-backed, or missing', async () => {
    const externalDirectory = fixture();
    writeFileSync(
      join(externalDirectory, 'index.html'),
      '<script type="module" src="https://cdn.example/main.js"></script>',
    );
    await expect(measureInitialTransfer(externalDirectory)).rejects.toThrow('Cross-origin');

    const externalStyleDirectory = fixture();
    writeFileSync(
      join(externalStyleDirectory, 'index.html'),
      [
        '<link rel="stylesheet" href="https://cdn.example/theme.css">',
        '<script type="module" src="/assets/main.js"></script>',
      ].join('\n'),
    );
    await expect(measureInitialTransfer(externalStyleDirectory)).rejects.toThrow('Cross-origin');

    const dataPreloadDirectory = fixture();
    writeFileSync(
      join(dataPreloadDirectory, 'index.html'),
      [
        '<link rel="preload" as="style" href="data:text/css,body{}">',
        '<script type="module" src="/assets/main.js"></script>',
      ].join('\n'),
    );
    await expect(measureInitialTransfer(dataPreloadDirectory)).rejects.toThrow('data');

    const missingDirectory = fixture();
    writeFileSync(
      join(missingDirectory, 'index.html'),
      '<script type="module" src="/assets/missing.js"></script>',
    );
    await expect(measureInitialTransfer(missingDirectory)).rejects.toThrow('missing from dist');
  });
});
