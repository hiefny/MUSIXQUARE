// @vitest-environment node
/**
 * Each demo subtitle follows the welcome carousel at the same viewport.
 * The text below the QR stays at the empty playlist and chat size in every
 * layout. The QR placeholder uses the same emphasis as other status labels.
 */
import { readFileSync } from 'node:fs';
import { parse as parseCss, type AtRule, type Node, type Root } from 'postcss';
import { describe, expect, it } from 'vitest';

const TWO_COLUMNS = '@media (min-width: 720px)';
/** The tour's own two-column rules, which a phone held sideways takes too. */
const TOUR_TWO_COLUMNS = '@media (min-width: 720px), (min-width: 640px) and (max-height: 480px)';
const NARROW_TWO_COLUMNS =
  '@media (min-width: 640px) and (max-width: 719.98px) and (max-height: 480px)';
const SMALL_PHONES = '@media (max-width: 420px)';
const DESKTOP = '@media (min-width: 1280px) and (min-height: 720px)';

/** The at-rule a rule sits in, cascade layers aside; null at the top. */
function conditionOf(node: Node): string | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type !== 'atrule') continue;
    const atRule = parent as AtRule;
    if (atRule.name !== 'layer') return `@${atRule.name} ${atRule.params}`;
  }
  return null;
}

/** The declarations of the rules that list `selector` under `condition`. */
function declarations(root: Root, selector: string, condition: string | null) {
  const values: Record<string, string> = {};
  root.walkRules((rule) => {
    const selectors = rule.selectors.map((entry) => entry.replace(/\s+/gu, ' ').trim());
    if (!selectors.includes(selector) || conditionOf(rule) !== condition) return;
    rule.each((child) => {
      if (child.type === 'decl') values[child.prop] = child.value.replace(/\s+/gu, ' ').trim();
    });
  });
  return values;
}

describe('demo tour text across layouts', () => {
  const app = parseCss(readFileSync('css/style.css', 'utf8'));
  const desktop = parseCss(readFileSync('css/desktop.css', 'utf8'));
  const carousel = declarations(desktop, '#setup-overlay', DESKTOP);
  const twoColumnSize = (selector: string) => declarations(app, selector, TWO_COLUMNS)['font-size'];
  const tourSize = (selector: string) => declarations(app, selector, TOUR_TWO_COLUMNS)['font-size'];

  it('gives the step title the desktop start carousel title size', () => {
    expect(carousel['--setup-ob-title']).toBe('clamp(22px, 2.2vw, 28px)');
    expect(tourSize('.demo-step-copy h2')).toBe(carousel['--setup-ob-title']);
  });

  it('shares the carousel description size and line height on phones, tablets and desktops', () => {
    for (const overlay of ['#setup-overlay', '#demo-overlay']) {
      expect(declarations(app, overlay, TWO_COLUMNS)['--setup-ob-desc']).toBe(
        'clamp(13px, 2.8vh, 15px)',
      );
      expect(declarations(desktop, overlay, DESKTOP)['--setup-ob-desc']).toBe(
        'clamp(13px, 1.1vw, 15px)',
      );
    }
    for (const selector of ['.ob-slide .ob-desc', '.demo-step-copy p']) {
      expect(declarations(app, selector, null)).toMatchObject({
        'font-size': '14px',
        'line-height': '1.6',
      });
    }
    for (const selector of ['.desktop-diagram-area .ob-slide .ob-desc', '.demo-step-copy p']) {
      expect(declarations(app, selector, TWO_COLUMNS)).toMatchObject({
        'font-size': 'var(--setup-ob-desc)',
        'line-height': '1.5',
      });
    }
  });

  it('keeps session guidance in the same fixed body style as empty lists', () => {
    for (const selector of ['.chat-empty', '.list-empty-state', '.demo-step-body']) {
      expect(declarations(app, selector, null)).toMatchObject({
        'font-size': '14px',
        'font-weight': 'var(--font-weight-body)',
        'line-height': '1.6',
        color: 'var(--text-muted)',
        'text-align': 'center',
      });
      expect(twoColumnSize(selector)).toBeUndefined();
      expect(tourSize(selector)).toBeUndefined();
    }
  });

  it('uses the playback notice style for QR status labels in both views', () => {
    for (const selector of [
      '.playback-mode-note',
      '.qr-placeholder',
      '.demo-session-qr-placeholder',
    ]) {
      expect(declarations(app, selector, null)).toMatchObject({
        'font-size': '14px',
        'font-weight': 'var(--font-weight-label)',
        color: 'var(--text-sub)',
        'text-align': 'center',
      });
    }
  });

  it('gives the track names the playlist track name size', () => {
    const trackName = declarations(app, '.track-name', null)['font-size'];
    expect(trackName).toBe('15px');
    expect(tourSize('.demo-track-row strong')).toBe(trackName);
  });

  // The stage clips its step buttons: three round ones and the current
  // step's pill, which never goes under 144px.
  it('fits the step buttons into the stage at every two-column width', () => {
    const shell = declarations(app, '.demo-mobile-shell', TOUR_TWO_COLUMNS);
    const nav = declarations(app, '.demo-step-nav', TOUR_TWO_COLUMNS);
    expect(shell).toMatchObject({
      '--demo-shell-pad-inline': 'clamp(18px, 3.6vmin, 40px)',
      '--demo-column-gap': 'clamp(18px, 3vw, 44px)',
      '--demo-nav-gap': 'clamp(10px, 1.5vw, 18px)',
      'grid-template-columns': 'minmax(0, 1fr) minmax(0, 1fr)',
    });
    expect(nav['--demo-step-dot-size']).toBe('clamp(46px, min(6.2vh, 6.6vw), 52px)');
    expect(nav['--demo-step-pill-size']).toMatch(/^clamp\( ?144px,/u);
    expect(declarations(app, '.demo-mobile-shell', NARROW_TWO_COLUMNS)).toEqual({
      '--demo-control-pad-inline': 'clamp(11px, calc(25vw - 149px), 18px)',
      '--demo-column-gap': '12px',
      '--demo-nav-gap': '6px',
    });
    expect(declarations(app, '.demo-step-nav', NARROW_TWO_COLUMNS)).toEqual({
      '--demo-step-dot-size': '44px',
    });

    const clamp = (min: number, value: number, max: number) => Math.min(max, Math.max(min, value));
    const clipped: string[] = [];
    for (let width = 640; width <= 1400; width += 1) {
      for (const height of [300, 331, 480, 600, 900, 1200]) {
        const narrow = width < 720;
        if (narrow && height > 480) continue;
        const pad = clamp(18, 0.036 * Math.min(width, height), 40);
        const columnGap = narrow ? 12 : clamp(18, 0.03 * width, 44);
        const gap = narrow ? 6 : clamp(10, 0.015 * width, 18);
        const dot = narrow ? 44 : clamp(46, Math.min(0.062 * height, 0.066 * width), 52);
        const stage = (width - 2 * pad - columnGap) / 2;
        if (144 + 3 * dot + 3 * gap > stage) clipped.push(`${width}x${height}`);
      }
    }
    expect(clipped).toEqual([]);
  });

  // The spectrum stands in the middle of the stage, over the step buttons'
  // row: 18px above the stage's end in a low window, and up to 46px high.
  it('ends the spectrum above the step buttons in low windows', () => {
    const spectrum = 'body.demo-mobile.viz-spectrum .demo-visualizer-slot .vinyl-wrapper';
    expect(declarations(app, '.demo-step-nav', TOUR_TWO_COLUMNS).bottom).toBe(
      'clamp(18px, 3vh, 32px)',
    );
    expect(declarations(app, '.demo-mobile-shell', TOUR_TWO_COLUMNS)).toMatchObject({
      '--demo-shell-pad-block': 'clamp(16px, 3.2vmin, 34px)',
    });
    for (const condition of [TWO_COLUMNS, NARROW_TWO_COLUMNS]) {
      const values = declarations(app, spectrum, condition);
      expect(values).toMatchObject({
        height: 'clamp(170px, min(62%, 48vh), 440px)',
        'align-self': 'center',
      });
      const kept = Number(/^calc\(100% - (\d+)px\)$/u.exec(values['max-height'] ?? '')?.[1]);
      expect(kept / 2).toBeGreaterThanOrEqual(18 + 46);
    }
  });

  it('keeps the line under the demo track name to one row, with the percentage whole', () => {
    expect(declarations(app, '.demo-track-artist', null)).toMatchObject({
      display: 'flex',
      'white-space': 'nowrap',
    });
    expect(declarations(app, '.demo-track-artist > :not(.demo-track-percent)', null)).toMatchObject(
      { 'min-width': '0', overflow: 'hidden', 'text-overflow': 'ellipsis' },
    );
    expect(declarations(app, '.demo-track-percent', null)).toMatchObject({ flex: 'none' });
  });

  it('keeps the phone demo sizes', () => {
    expect(declarations(app, '.demo-step-copy h2', null)['font-size']).toBe('22px');
    expect(declarations(app, '.demo-track-row strong', null)['font-size']).toBe('14px');
    expect(declarations(app, '.demo-step-copy h2', SMALL_PHONES)['font-size']).toBe('20px');
  });
});
