import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

function iconRevision(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 12);
}

function versionedIcon(path: string, bytes: Uint8Array): string {
  return `${path}?v=${iconRevision(bytes)}`;
}

describe('filled UI brand colors', () => {
  it('keeps public identity chips dotless and removes decorative color glows', async () => {
    const paths = [
      'index.html',
      '.workshop/landing/landing.html',
      'public/blog/index.html',
      'public/history/index.html',
      'public/designsystem/index.html',
      'cloudflare/app-worker.ts',
      'public/editorial-base.css',
    ] as const;
    const sources = await Promise.all(paths.map((path) => readFile(path, 'utf8')));
    const combined = sources.join('\n');

    expect(combined).not.toContain('role-dot');
    expect(combined).not.toContain('lp-try__dot');
    expect(combined).not.toContain('nav-blur-halo');

    const [aboutCss, designCss, eventCss, accountCss, adminCss] = await Promise.all(
      [
        'public/editorial-about.css',
        'public/editorial-design.css',
        'public/events/event.css',
        'public/account-complete.css',
        'public/admin.css',
      ].map((path) => readFile(path, 'utf8')),
    );
    const publicCss = `${aboutCss}\n${designCss}\n${eventCss}\n${accountCss}\n${adminCss}`;

    expect(publicCss).not.toMatch(/text-shadow:\s*0\s+0\s+\d+px/u);
    expect(publicCss).not.toMatch(
      /box-shadow:\s*0\s+(?:0|[1-9]\d*)px\s+[1-9]\d*px\s+rgba\((?:var\(--primary-rgb\)|255,\s*(?:0|77)|37,\s*99,\s*235)/u,
    );
  });

  it('resolves design-system assets from its canonical slashless route', async () => {
    const html = await readFile('public/designsystem/index.html', 'utf8');
    const stylesheetHref = html.match(
      /<link\s+rel="stylesheet"\s+href="([^"]*colors_and_type\.css)"/,
    )?.[1];

    expect(stylesheetHref).toBe('/designsystem/colors_and_type.css');
    expect(new URL(stylesheetHref!, 'https://musixquare.com/designsystem').pathname).toBe(
      '/designsystem/colors_and_type.css',
    );
    await expect(readFile(`public${stylesheetHref}`, 'utf8')).resolves.toContain(':root');
  });

  it('changes the public favicon URL when the year-cached SVG changes', async () => {
    const svg = await readFile('public/designsystem/assets/favicon.svg');
    const expected = versionedIcon('/designsystem/assets/favicon.svg', svg);
    const sources = [
      '.workshop/developers/developers.html',
      '.workshop/faq/faq.html',
      '.workshop/landing/landing.html',
      '.workshop/privacy/privacy.html',
      '.workshop/sitemap/sitemap.html',
      '.workshop/status/status.html',
      '.workshop/terms/terms.html',
      '.workshop/translate/translate.html',
      'public/blog/index.html',
      'public/designsystem/index.html',
      'public/history/index.html',
      'cloudflare/app-worker.ts',
    ];
    for (const path of sources) {
      const html = await readFile(path, 'utf8');
      const urls = [...html.matchAll(/<link\s+rel="icon"\s+href="([^"]+)"/gu)].map(
        (match) => match[1],
      );
      expect(urls, path).toEqual(
        path === 'cloudflare/app-worker.ts' ? [expected, expected] : [expected],
      );
    }
  });

  it('keeps the transparent brand mark and tab icons separate from the install tile', async () => {
    const [svg, brand, ico] = await Promise.all([
      readFile('public/favicon.svg', 'utf8'),
      readFile('public/designsystem/assets/favicon.svg', 'utf8'),
      readFile('public/favicon.ico'),
    ]);
    // Public pages and the app share the full-size 8C contour and glass layers.
    const geometry = (source: string) =>
      source.replace(/#[\da-f]{6}\b/gu, '#color').replace(/<title[^>]*>.*?<\/title>/u, '');
    expect(geometry(brand)).toBe(geometry(svg));
    expect(svg).toContain('<g id="mx-note">');
    expect(brand).toMatch(
      /id="mx-blue"[^>]*>\s*<stop stop-color="#a1a1aa"[^]*?offset="1" stop-color="#b9b9bf"/u,
    );
    expect(svg).toMatch(
      /id="mx-blue"[^>]*>\s*<stop stop-color="#3b82f6"[^]*?offset="1" stop-color="#6ca1f8"/u,
    );
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(4);
    for (const [index, size] of [16, 32, 48, 64].entries()) {
      const entry = 6 + 16 * index;
      expect([ico[entry], ico[entry + 1]]).toEqual([size, size]);
      const start = ico.readUInt32LE(entry + 12);
      const png = ico.subarray(start, start + ico.readUInt32LE(entry + 8));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
      if (size === 32 || size === 48) {
        expect(png).toEqual(await readFile(`public/icons/icon-${size}.png`));
      }
    }
    const tabs = await Promise.all(
      ['/favicon.ico', '/icons/icon-32.png', '/icons/icon-48.png', '/favicon.svg'].map(
        async (path) => versionedIcon(path, await readFile(`public${path}`)),
      ),
    );
    const worker = await readFile('browser/service-worker.ts', 'utf8');
    const player = await readFile('src/player/media-session.ts', 'utf8');
    for (const url of tabs.filter((url) => url.startsWith('/favicon.'))) {
      expect(worker).toContain(`'.${url}'`);
      if (url.startsWith('/favicon.svg')) expect(player).toContain(`src: '${url}'`);
    }
    for (const path of ['index.html', 'public/designsystem/loading.html']) {
      const html = await readFile(path, 'utf8');
      expect(
        [...html.matchAll(/<link\s+rel="icon"\s+href="([^"]+)"/gu)].map((match) => match[1]),
        path,
      ).toEqual(tabs);
      expect(html).toContain(`rel="icon" href="${tabs[3]}" sizes="any"`);
    }
  });

  it('versions install tiles by file contents and keeps mask padding out of the Apple icon', async () => {
    // The locale contract compares all other manifests with the English one.
    const manifest = JSON.parse(await readFile('public/manifests/en.webmanifest', 'utf8')) as {
      icons: unknown;
    };
    const worker = await readFile('browser/service-worker.ts', 'utf8');
    const expected = [];
    for (const size of [192, 512]) {
      const revisions = new Set<string>();
      for (const purpose of ['any', 'maskable']) {
        const path = `/icons/icon-${purpose === 'maskable' ? 'maskable-' : ''}${size}.png`;
        const png = await readFile(`public${path}`);
        expect([png.readUInt32BE(16), png.readUInt32BE(20)], path).toEqual([size, size]);
        const src = versionedIcon(path, png);
        revisions.add(iconRevision(png));
        expected.push({ src, sizes: `${size}x${size}`, type: 'image/png', purpose });
        if (purpose === 'maskable') continue;
        if (size === 512) {
          expect(worker).toContain(`'.${src}'`);
        } else {
          for (const page of ['index.html', 'public/designsystem/loading.html']) {
            expect(await readFile(page, 'utf8')).toContain(`rel="apple-touch-icon" href="${src}"`);
          }
        }
      }
      expect(revisions.size).toBe(2);
    }
    expect(manifest.icons).toEqual(expected);
  });

  it('keeps the balanced surface-2 palette synchronized across public surfaces', async () => {
    const sources = await Promise.all(
      [
        'css/style.css',
        'e2e/report-viewer.html',
        'public/editorial-base.css',
        'public/admin.css',
        'public/legal-pages.css',
        'public/designsystem/colors_and_type.css',
        'public/designsystem/index.html',
        'public/designsystem/preview/colors-dark.html',
        'public/designsystem/preview/colors-light.html',
      ].map(async (path) => [path, (await readFile(path, 'utf8')).toLowerCase()] as const),
    );
    const sourceByPath = new Map(sources);

    for (const path of [
      'css/style.css',
      'e2e/report-viewer.html',
      'public/editorial-base.css',
      'public/admin.css',
      'public/legal-pages.css',
      'public/designsystem/colors_and_type.css',
      'public/designsystem/index.html',
      'public/designsystem/preview/colors-dark.html',
    ]) {
      expect(sourceByPath.get(path), `${path} dark surface-2`).toContain('#202020');
    }

    for (const path of [
      'css/style.css',
      'public/designsystem/colors_and_type.css',
      'public/designsystem/index.html',
      'public/designsystem/preview/colors-light.html',
    ]) {
      expect(sourceByPath.get(path), `${path} light surface-2`).toContain('#eff1f3');
    }

    const combined = sources.map(([, source]) => source).join('\n');
    expect(combined).not.toContain('#222222');
    expect(combined).not.toContain('#f1f3f5');
  });

  it('keeps the original MUSIXQUARE brand and semantic palette', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const expected = {
      'primary-filled': '#3b82f6',
      'success-filled': '#20a45a',
      'danger-filled': '#ef4444',
      'warning-filled': '#f59e0b',
      'youtube-filled': '#ff0033',
    } as const;

    for (const [token, originalColor] of Object.entries(expected)) {
      const value = css.match(new RegExp(`--${token}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
      expect(value, `missing --${token}`).toBeTruthy();
      expect(value?.toLowerCase(), `--${token}`).toBe(originalColor);
    }
  });

  it('keeps standalone primary fallbacks on the brand blue', async () => {
    const [css, youtubeIframe] = await Promise.all([
      readFile('css/style.css', 'utf8'),
      readFile('src/youtube/iframe.ts', 'utf8'),
    ]);

    expect(css).toContain('var(--primary-filled, #3b82f6)');
    expect(youtubeIframe).toContain('var(--primary-filled, #3b82f6)');
    expect(`${css}\n${youtubeIframe}`).not.toContain('var(--primary-filled, #2563eb)');
  });

  it('keeps the final demo step on the established translucent active surface', async () => {
    const css = await readFile('css/style.css', 'utf8');

    expect(css).toMatch(
      /\.demo-step-nav button\.active\s*\{[^}]*background:\s*var\(--control-active\)[^}]*color:\s*var\(--primary\)/s,
    );
    expect(css).not.toMatch(
      /\.demo-step-nav [^{]*\.demo-step-next\.is-final\s*\{[^}]*background(?:-color)?:/s,
    );
  });
});
