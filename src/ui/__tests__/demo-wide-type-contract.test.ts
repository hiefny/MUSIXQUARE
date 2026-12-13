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

  it('gives the step title the desktop start carousel title size', () => {
    expect(carousel['--setup-ob-title']).toBe('clamp(22px, 2.2vw, 28px)');
    expect(twoColumnSize('.demo-step-copy h2')).toBe(carousel['--setup-ob-title']);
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
    expect(twoColumnSize('.demo-track-row strong')).toBe(trackName);
  });

  it('keeps the phone demo sizes', () => {
    expect(declarations(app, '.demo-step-copy h2', null)['font-size']).toBe('22px');
    expect(declarations(app, '.demo-track-row strong', null)['font-size']).toBe('14px');
    expect(declarations(app, '.demo-step-copy h2', SMALL_PHONES)['font-size']).toBe('20px');
  });
});
