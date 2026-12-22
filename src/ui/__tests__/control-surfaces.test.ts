import { readFile } from 'node:fs/promises';
import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';
import { compileButtonColors } from '../../../scripts/button-colors.mts';

const enabled = ":not(:disabled):not([aria-disabled='true']):not([aria-busy='true'])";

function backgrounds(css: string, selector: string): string[] {
  const values: string[] = [];
  parse(css).walkRules((rule) => {
    const selectors = rule.selectors.map((entry) =>
      entry.replace(/\s+/gu, ' ').replace(/\( /gu, '(').replace(/ \)/gu, ')').trim(),
    );
    if (selectors.includes(selector))
      rule.walkDecls('background', (decl) => {
        values.push(decl.value);
      });
  });
  return values;
}

describe('integrated borderless control surfaces', () => {
  it('owns the shared semantic state tokens in the core component stylesheet', async () => {
    const sheet = parse(await readFile('css/style.css', 'utf8'));
    compileButtonColors(sheet);
    const css = sheet.toString();

    expect(css).toContain('--control-active: rgba(var(--primary-rgb), 0.13);');
    expect(css).toContain('--control-danger: rgba(255, 59, 48, 0.09);');
    expect(css).toContain('--control-danger-hover: rgba(255, 59, 48, 0.1569);');
    expect(css).toMatch(
      /html\[data-theme='light'\]\s*\{[^}]*--control-active:\s*rgba\(var\(--primary-rgb\), 0\.11\);[^}]*--control-danger:\s*rgba\(255, 59, 48, 0\.075\);[^}]*--control-danger-hover:\s*rgba\(255, 59, 48, 0\.1451\);/u,
    );
    // Both actions share the same destructive pill tokens.
    expect(css).toContain('--control-danger-pill: rgba(255, 59, 48, 0.08);');
    expect(css).toContain('--control-danger-pill-hover: rgba(255, 59, 48, 0.1373);');
    expect(css).toContain('--control-danger-pill-press: var(--control-danger-pill-hover);');
  });

  it('uses the design-system surfaces directly for settings and demo choices', async () => {
    const css = await readFile('css/style.css', 'utf8');

    expect(css).toMatch(
      /\.ch-opt\s*\{(?=[^}]*background:\s*var\(--surface-2\);)(?=[^}]*border:\s*2px solid transparent;)[^}]*\}/u,
    );
    for (const choice of [
      '#tab-settings .ch-opt:not(.active):not(.selected)',
      "#demo-overlay .ch-opt.demo-choice:not(.active):not(.selected):not([aria-pressed='true'])",
    ]) {
      expect(
        backgrounds(css, `:where(html[data-hover-pointer]) ${choice}${enabled}:hover`),
      ).toEqual(['var(--surface-2-hover)']);
      expect(backgrounds(css, `${choice}${enabled}:active`)).toEqual(['var(--surface-2-press)']);
    }
    expect(css).toMatch(
      /\.ch-opt\.active,\s*\.ch-opt\.selected,\s*#demo-overlay \.ch-opt\.demo-choice\[aria-pressed='true'\]\s*\{(?=[^}]*background:\s*var\(--control-active\);)(?=[^}]*border-color:\s*transparent;)(?=[^}]*color:\s*var\(--primary\);)(?=[^}]*box-shadow:\s*none;)[^}]*\}/u,
    );
  });

  it('keeps every guided-demo control family borderless with semantic states', async () => {
    const css = await readFile('css/style.css', 'utf8');

    expect(css).toMatch(
      /\.demo-role-segmented button\s*\{(?=[^}]*border:\s*none;)(?=[^}]*border-radius:\s*var\(--radius-s\);)(?=[^}]*background:\s*var\(--surface-2\);)[^}]*\}/u,
    );
    expect(css).toMatch(
      /\.demo-role-segmented button\[aria-pressed='true'\]\s*\{(?=[^}]*background:\s*var\(--control-active\);)(?=[^}]*color:\s*var\(--primary\);)[^}]*\}/u,
    );
    expect(css).toMatch(
      /\.demo-step-nav button\s*\{(?=[^}]*border:\s*1px solid transparent;)(?=[^}]*background:\s*var\(--surface-2\);)[^}]*\}/u,
    );
    expect(css).toMatch(
      /\.demo-step-nav button\.active\s*\{(?=[^}]*background:\s*var\(--control-active\);)(?=[^}]*border-color:\s*transparent;)(?=[^}]*color:\s*var\(--primary\);)[^}]*\}/u,
    );
    expect(css).toMatch(/\.accent-action-btn\s*\{[^}]*border:\s*none;/u);
    expect(css).toMatch(/\.leave-session-btn\s*\{[^}]*border:\s*none;/u);
    expect(css).toMatch(
      /\.demo-large-actions \.accent-action-btn\s*\{[^}]*background:\s*var\(--control-active\);/u,
    );
    expect(css).toMatch(
      /\.leave-session-btn\s*\{[^}]*background:\s*var\(--control-danger-pill\);/u,
    );
    // The demo exit uses the control tints on its own surface.
    expect(css).toMatch(
      /\.demo-large-actions \.leave-session-btn\s*\{[^}]*background:\s*var\(--control-danger\);/u,
    );
    expect(
      backgrounds(
        css,
        `:where(html[data-hover-pointer]) .demo-large-actions .leave-session-btn${enabled}:hover`,
      ),
    ).toEqual(['var(--control-danger-hover)']);
  });
});
