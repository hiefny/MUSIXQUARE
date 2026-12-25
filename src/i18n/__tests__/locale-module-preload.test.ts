import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import { createViteConfig, localeModuleList } from '../../../vite.config.ts';
import { LANGUAGE_OPTIONS } from '../locales.ts';

const LAZY_CODES = LANGUAGE_OPTIONS.map(({ code }) => code).filter((code) => code !== 'en');

function bundleWith(codes: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    codes.map((code) => [
      `assets/${code}-AbCd-_12.js`,
      {
        type: 'chunk',
        fileName: `assets/${code}-AbCd-_12.js`,
        modules: { [`C:\\repo\\src\\i18n\\${code}.ts`]: {} },
      },
    ]),
  );
}

async function preloadsFor(pathname: string, saved: string, list: string | null) {
  const asset = CLASSIC_RUNTIME_ASSETS.find(({ outputPath }) => outputPath === 'bootstrap.js');
  if (!asset) throw new Error('bootstrap.js is missing from the classic asset manifest.');
  const { code } = await compileClassicRuntimeAsset(process.cwd(), asset);
  const dom = new JSDOM(
    `<!doctype html><html><head><link id="app-manifest" rel="manifest">${
      list === null ? '' : `<meta name="mxqr-locale-modules" content="${list}">`
    }</head><body></body></html>`,
    { runScripts: 'outside-only', url: `https://musixquare.com${pathname}` },
  );
  try {
    dom.window.localStorage.setItem('musixquare-lang', saved);
    dom.window.eval(code);
    return Array.from(dom.window.document.querySelectorAll('link[rel="preload"]'), (link) => [
      link.getAttribute('as'),
      link.getAttribute('crossorigin'),
      link.getAttribute('href'),
    ]);
  } finally {
    dom.window.close();
  }
}

describe('early dictionary download', () => {
  it('lists the built file of every language the app loads on demand', () => {
    expect(localeModuleList(bundleWith(LAZY_CODES)).split(' ')).toEqual(
      LAZY_CODES.map((code) => `${code}=/assets/${code}-AbCd-_12.js`),
    );
    expect(() => localeModuleList(bundleWith(LAZY_CODES.filter((code) => code !== 'ja')))).toThrow(
      /no dictionary file for ja/u,
    );
  });

  it('writes that list into the built app document only', () => {
    const plugin = createViteConfig({}).plugins?.find(
      (candidate) =>
        candidate && 'name' in candidate && candidate.name === 'locale-module-preloads',
    ) as unknown as {
      transformIndexHtml: { handler(html: string, context: object): string };
    };
    const bundle = bundleWith(LAZY_CODES);
    const app = '<html><head><link id="app-manifest"></head></html>';
    const { handler } = plugin.transformIndexHtml;
    expect(handler(app, { bundle })).toContain(
      `<meta name="mxqr-locale-modules" content="${localeModuleList(bundle)}"`,
    );
    const other = '<html><head></head></html>';
    expect(handler(other, { bundle })).toBe(other);
  });

  it.each([
    { pathname: '/ja/', saved: 'ko', file: 'ja' },
    { pathname: '/', saved: 'zh-hans', file: 'zh-hans' },
    { pathname: '/123456', saved: 'ko', file: 'ko' },
  ])('starts only $file at $pathname before the app code', async ({ pathname, saved, file }) => {
    expect(await preloadsFor(pathname, saved, localeModuleList(bundleWith(LAZY_CODES)))).toEqual([
      ['script', '', `/assets/${file}-AbCd-_12.js`],
    ]);
  });

  it('starts nothing for English, whose copy is in the app, or without a build list', async () => {
    expect(await preloadsFor('/', 'en', localeModuleList(bundleWith(LAZY_CODES)))).toEqual([]);
    expect(await preloadsFor('/', 'ja', null)).toEqual([]);
  });
});
