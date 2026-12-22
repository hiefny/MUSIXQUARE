import {
  OKLCH_to_XYZ_D65,
  sRGB_to_XYZ_D65,
  XYZ_D65_to_OKLCH,
  XYZ_D65_to_sRGB,
  type Color,
} from '@csstools/color-helpers';
import type { Plugin, Root, Rule } from 'postcss';

type Paint = { rgb: Color; alpha: number };
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
const oklch = (rgb: Color): Color => XYZ_D65_to_OKLCH(sRGB_to_XYZ_D65(rgb));

function over({ rgb, alpha }: Paint, panel: Color): Color {
  return [
    rgb[0] * alpha + panel[0] * (1 - alpha),
    rgb[1] * alpha + panel[1] * (1 - alpha),
    rgb[2] * alpha + panel[2] * (1 - alpha),
  ];
}

// Move lightness first. Reduce chroma only as much as the sRGB gamut requires
// so saturated fills (particularly the brand blue) retain their hue.
function solid(rgb: Color, step: number): string {
  const [l, c, h] = oklch(rgb);
  const shade = (chroma: number) =>
    XYZ_D65_to_sRGB(OKLCH_to_XYZ_D65([clamp(l + step), chroma, h || 0]));
  const fits = (color: Color) => color.every((v) => v >= -1e-7 && v <= 1 + 1e-7);
  let chroma = c;
  if (!fits(shade(c))) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (fits(shade(mid))) lo = mid;
      else hi = mid;
    }
    chroma = lo;
  }
  return (
    '#' +
    shade(chroma)
      .map((v) =>
        Math.round(clamp(v) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

// Keep a tint's ink intact. Find the byte alpha with the smallest worst
// lightness error across its actual backdrops, e.g. both canvas and card.
function tint(paint: Paint, step: number, panels: Color[]): string {
  const targets = panels.map((panel) => ({
    panel,
    lightness: oklch(over(paint, panel))[0] + step,
  }));
  let best = Infinity;
  let opacity = paint.alpha;
  for (let byte = 0; byte <= 255; byte++) {
    const sample = { rgb: paint.rgb, alpha: byte / 255 };
    const error = Math.max(
      ...targets.map(({ panel, lightness }) => Math.abs(oklch(over(sample, panel))[0] - lightness)),
    );
    if (error < best) {
      best = error;
      opacity = sample.alpha;
    }
  }
  const channels = paint.rgb.map((v) => Math.round(v * 255));
  return 'rgba(' + channels.join(', ') + ', ' + Number(opacity.toFixed(4)) + ')';
}

function readPaint(values: Map<string, string>, name: string): Paint {
  const resolve = (key: string, chain: string[]): string => {
    const value = values.get(key);
    if (!value || chain.includes(key)) throw new Error('Missing or circular color token ' + key);
    return value.replace(/var\((--[\w-]+)\)/gu, (_, ref: string) => resolve(ref, [...chain, key]));
  };
  const raw = resolve(name, []);
  if (/^#[0-9a-f]{6}$/iu.test(raw)) {
    const hex = Number.parseInt(raw.slice(1), 16);
    return { rgb: [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255], alpha: 1 };
  }
  const match = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/u.exec(raw);
  if (!match) throw new Error('Unsupported button color ' + name + ' = ' + raw);
  const rgb: Color = [Number(match[1]) / 255, Number(match[2]) / 255, Number(match[3]) / 255];
  const alpha = Number(match[4]);
  if (![...rgb, alpha].every((v) => v >= 0 && v <= 1)) throw new Error('Invalid color ' + raw);
  // Minification encodes literal rgba() as #rrggbbaa. Values containing
  // var(--primary-rgb) keep their authored alpha until computed in the page.
  const literal = values.get(name)?.startsWith('rgba(') && !values.get(name)?.includes('var(');
  return { rgb, alpha: literal ? Math.round(alpha * 255) / 255 : alpha };
}

/**
 * Resolve mx-hover(--face[, --panel...]) in the two normal palettes before
 * cascade layer lowering. Contrast palettes and forced colors own their
 * overrides. Neither the conversion library nor these functions ship to clients.
 */
export function compileButtonColors(root: Root): void {
  const palettes = new Set<Rule>();
  root.walkDecls((decl) => {
    const rule = decl.parent;
    if (rule?.type !== 'rule') return;
    if (decl.value.startsWith('mx-hover(')) palettes.add(rule);
  });
  if (palettes.size === 0) return;
  // Other :root blocks (in particular forced colors) are not base tokens.
  const defaults = new Map<string, string>();
  const dark = [...palettes].find((rule) => rule.selector === ':root');
  dark?.walkDecls((decl) => {
    defaults.set(decl.prop, decl.value);
  });
  for (const rule of palettes) {
    const light = rule.selector === "html[data-theme='light']";
    if (!light && rule.selector !== ':root') throw rule.error('Unexpected mx-hover palette');
    const values = new Map(defaults);
    rule.walkDecls((decl) => {
      values.set(decl.prop, decl.value);
    });
    const paint = (name: string) => readPaint(values, name);
    const bg = paint('--bg').rgb;
    rule.walkDecls((decl) => {
      if (!decl.value.startsWith('mx-hover(')) return;
      const [face, ...panels] = decl.value.slice('mx-hover('.length, -1).split(/,\s*/u);
      if (!face || !decl.value.endsWith(')')) throw decl.error('Invalid mx-hover arguments');
      const color = paint(face);
      // The Google sign-in surface always darkens, even in the dark theme.
      const step = light ? -0.031 : face === '--google-button' ? -0.029 : 0.029;
      if ((color.alpha === 1) !== (panels.length === 0)) {
        throw decl.error('Only translucent faces need backdrop tokens');
      }
      decl.value = panels.length
        ? tint(
            color,
            step,
            panels.map((panel) => over(paint(panel), bg)),
          )
        : solid(color.rgb, step);
    });
  }
}

export const buttonColorsPlugin: Plugin = {
  postcssPlugin: 'postcss-button-colors',
  Once: compileButtonColors,
};
