import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parse as parseCss, type AcceptedPlugin } from 'postcss';
import { preprocessCSS, resolveConfig } from 'vite';
import { describe, expect, it } from 'vitest';

import { createViteConfig } from '../../../vite.config.ts';

/**
 * css/style.css writes its hover and press colours as mx-hover() calls, which
 * scripts/button-colors.mts resolves while the app is built. A call that
 * reached a browser would be an invalid colour, and the button faces would
 * lose their hover and press fill, so the build must stop instead.
 */

type Edit = (plugins: AcceptedPlugin[]) => AcceptedPlugin[];

const nameOf = (plugin: AcceptedPlugin): string =>
  'postcssPlugin' in plugin ? String(plugin.postcssPlugin) : '';
const isButtonColors = (plugin: AcceptedPlugin): boolean =>
  nameOf(plugin) === 'postcss-button-colors';

/** The CSS Vite emits for `source` under the project's configuration. */
async function build(source: string, edit: Edit = (plugins) => plugins): Promise<string> {
  const config = createViteConfig({});
  const postcss = config.css?.postcss;
  if (!postcss || typeof postcss === 'string') throw new Error('Expected inline PostCSS options.');
  const resolved = await resolveConfig(
    {
      ...config,
      configFile: false,
      logLevel: 'silent',
      css: { ...config.css, postcss: { ...postcss, plugins: edit([...(postcss.plugins ?? [])]) } },
    },
    'build',
    'production',
  );
  return (await preprocessCSS(source, resolve('css/app.css'), resolved)).code;
}

const APP_SHEET = readFileSync(resolve('css/app.css'), 'utf8');

describe('button colours in the shipped stylesheet', () => {
  it('leaves no unresolved call in any declaration', async () => {
    const hover: string[] = [];
    const leftovers: string[] = [];
    parseCss(await build(APP_SHEET)).walkDecls((declaration) => {
      if (declaration.prop === '--surface-2-hover') hover.push(declaration.value);
      if (/mx-hover/iu.test(declaration.value)) leftovers.push(declaration.toString());
    });
    expect(leftovers).toEqual([]);
    // The whole app stylesheet went through: dark, light and high contrast.
    expect(hover.length).toBeGreaterThanOrEqual(4);
  }, 30_000);

  it('stops the build when the colour plugin is removed', async () => {
    await expect(
      build(APP_SHEET, (plugins) => plugins.filter((plugin) => !isButtonColors(plugin))),
    ).rejects.toThrow('Unresolved mx-hover() call');
  }, 30_000);

  it('resolves the calls before the layer lowering in any plugin order', async () => {
    // The colours resolve in Once, the lowering rewrites selectors later.
    const last = await build(APP_SHEET, (plugins) => [
      ...plugins.filter((plugin) => !isButtonColors(plugin)),
      ...plugins.filter(isButtonColors),
    ]);
    expect(last === (await build(APP_SHEET))).toBe(true);
  }, 30_000);

  it.each([
    ['nested in a fallback', ':root { --face: #202020; --up: var(--other, mx-hover(--face)); }'],
    ['nested in an image', '.face { background: linear-gradient(mx-hover(--face), #000); }'],
    ['in upper case', ':root { --face: #202020; --up: MX-HOVER(--face); }'],
    ['in an important value', '.face { color: var(--x, mx-hover (--face)) !important; }'],
  ])('stops the build on a call %s', async (_form, source) => {
    await expect(build(source)).rejects.toThrow('Unresolved mx-hover() call');
  });

  it('reads declaration values, not comments', async () => {
    const css = await build(
      '/* mx-hover(--face) */ .face { --note: /* mx-hover(--face) */ red; color: /* mx-hover(--face) */ red; }',
    );
    expect(css).toContain('color:');
  });
});
