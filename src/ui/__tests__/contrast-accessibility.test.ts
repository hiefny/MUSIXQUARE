import { readFile } from 'node:fs/promises';
import { parse as parseCss } from 'postcss';
import { describe, expect, it } from 'vitest';

const relativeLuminance = (hex: string): number => {
  const channels = hex
    .slice(1)
    .match(/.{2}/gu)!
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));

  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
};

const contrastRatio = (first: string, second: string): number => {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second));
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second));
  return (lighter + 0.05) / (darker + 0.05);
};

const splitSelectors = (selectorList: string): string[] => {
  const selectors: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of selectorList) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      selectors.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  selectors.push(current.trim());
  return selectors;
};

/** Innermost style rules with comment-free, whitespace-normalized selectors. */
const styleRules = (source: string): { selectors: string[]; body: string }[] =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(([, selectorList, body]) => ({
    selectors: splitSelectors(selectorList!.replace(/\/\*[\s\S]*?\*\//gu, '')).map((selector) =>
      selector.replace(/\s+/gu, ' ').replace(/\(\s+/gu, '(').replace(/\s+\)/gu, ')').trim(),
    ),
    body: body!,
  }));

/** Expands each top-level :is() once: `a :is(b, c)` becomes `a b` and `a c`. */
const expandIs = (selector: string): string[] => {
  let depth = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index];
    if (depth === 0 && selector.startsWith(':is(', index)) {
      let end = index + ':is('.length;
      for (let inner = 1; inner > 0 && end < selector.length; end += 1) {
        if (selector[end] === '(') inner += 1;
        if (selector[end] === ')') inner -= 1;
      }
      const head = selector.slice(0, index);
      const options = splitSelectors(selector.slice(index + ':is('.length, end - 1));
      return expandIs(selector.slice(end)).flatMap((tail) =>
        options.map((option) => `${head}${option}${tail}`),
      );
    }
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
  }
  return [selector];
};

/** The component or base palette owner, before its contrast/state overrides. */
const firstRuleDeclarations = (
  source: string,
  selector: string,
  owningProperty?: string,
): Record<string, string> => {
  let found: Record<string, string> | undefined;
  parseCss(source).walkRules((rule) => {
    if (found || !rule.selectors.includes(selector)) return;
    if (
      owningProperty &&
      !rule.nodes.some((node) => node.type === 'decl' && node.prop === owningProperty)
    )
      return;
    found = {};
    rule.walkDecls((declaration) => {
      found![declaration.prop] = declaration.value;
    });
  });
  expect(found, selector).toBeDefined();
  return found!;
};

describe('secondary copy uses its intended colour without extra fading', () => {
  it.each(['css/style.css', 'public/designsystem/colors_and_type.css'])(
    '%s keeps the dark secondary colour and uses the approved light secondary colour',
    async (file) => {
      const css = await readFile(file, 'utf8');
      expect(firstRuleDeclarations(css, ':root', '--text-sub')['--text-sub']).toBe('#a1a1aa');
      expect(
        firstRuleDeclarations(css, "html[data-theme='light']", '--text-sub')['--text-sub'],
      ).toBe('#585f66');
    },
  );

  it('keeps ordinary light secondary copy readable independently of the chat action colour', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const light = {
      ...firstRuleDeclarations(css, ':root', '--text-sub'),
      ...firstRuleDeclarations(css, "html[data-theme='light']", '--text-sub'),
    };
    const onPage = contrastRatio(light['--text-sub']!, light['--bg']!);
    const onComposer = contrastRatio(light['--text-sub']!, light['--surface-1']!);

    expect(onPage).toBeCloseTo(6.21, 2);
    expect(onComposer).toBeCloseTo(6.47, 2);
    expect(onPage).toBeGreaterThanOrEqual(6.1);
    expect(onComposer).toBeGreaterThanOrEqual(6.1);
  });

  it.each([
    { selector: '.legal-desc', role: '--text-muted' },
    { selector: '.desktop-step-header p', role: '--text-sub' },
  ])('$selector paints its $role copy opaquely on the page canvas', async ({ selector, role }) => {
    const css = await readFile('css/style.css', 'utf8');
    const copy = firstRuleDeclarations(css, selector);
    expect(copy.color).toBe(`var(${role})`);
    expect(copy.opacity ?? '1').toBe('1');
    const dark = firstRuleDeclarations(css, ':root', role);
    const light = {
      ...dark,
      ...firstRuleDeclarations(css, "html[data-theme='light']", role),
    };
    const more = firstRuleDeclarations(css, "html[data-contrast='more']", role);
    const lightMore = firstRuleDeclarations(
      css,
      "html[data-theme='light'][data-contrast='more']",
      role,
    );
    const osMore = firstRuleDeclarations(css, "html:not([data-contrast='normal'])", role);
    const osLightMore = firstRuleDeclarations(
      css,
      "html[data-theme='light']:not([data-contrast='normal'])",
      role,
    );
    for (const [name, palette] of Object.entries({
      dark,
      light,
      'more dark': { ...dark, ...more },
      'more light': { ...light, ...more, ...lightMore },
      'OS more dark': { ...dark, ...osMore },
      'OS more light': { ...light, ...osMore, ...osLightMore },
    })) {
      const ratio = contrastRatio(palette[role]!, palette['--bg']!);
      const context = `${selector} ${name} ${role} on --bg`;
      // The approved ordinary service notes keep this measured MUTED colour.
      // Every other copy and every more-contrast palette keeps the 4.5 floor.
      if (selector === '.legal-desc' && (name === 'dark' || name === 'light')) {
        expect(ratio, context).toBeCloseTo(name === 'dark' ? 3.88 : 3.18, 2);
      } else {
        expect(ratio, context).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each([
    '.sub-idx',
    '.device-sub-index',
    '.chat-join-order',
    '.sub-track-item.loading',
    '.chat-cmd-ghost-hint',
    '.setup-join-input::placeholder',
    '.chat-input:empty::before',
    '[contenteditable].setup-join-input:empty::before',
    '[contenteditable].dialog-input:empty::before',
  ])('%s uses the muted token without multiplying its opacity', async (selector) => {
    const copy = firstRuleDeclarations(await readFile('css/style.css', 'utf8'), selector);
    expect(copy.color).toBe('var(--text-muted)');
    expect(copy.opacity ?? '1').toBe('1');
  });

  it.each([
    '.sub-track-item.active .sub-idx',
    '.device-subrow.is-current-device .device-sub-index',
  ])('%s keeps its active primary colour', async (selector) => {
    const copy = firstRuleDeclarations(await readFile('css/style.css', 'utf8'), selector, 'color');
    expect(copy.color).toBe('var(--primary)');
    expect(copy.opacity ?? '1').toBe('1');
  });

  it('keeps selected language copy blue and lets a YouTube title inherit its button foreground', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const language = firstRuleDeclarations(css, '.language-option.active .language-option-english');
    expect(language.color).toBe('var(--primary)');
    expect(language.opacity ?? '1').toBe('1');
    const title = firstRuleDeclarations(css, '.chat-yt-title');
    expect(title.color).toBe('inherit');
    expect(title.opacity ?? '1').toBe('1');
  });

  it('does not fade the manual sync placeholder again after the shared empty-input style', async () => {
    const root = parseCss(await readFile('css/style.css', 'utf8'));
    root.walkRules((rule) => {
      if (!rule.selectors.includes('.sync-manual-input:empty::before')) return;
      rule.walkDecls('opacity', (declaration) => expect(declaration.value).toBe('1'));
    });
  });

  it('keeps support hints readable on their fixed dark overlay in either theme', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const status = firstRuleDeclarations(css, '.onboarding-diagnostics-status', 'color');
    const memory = firstRuleDeclarations(css, '.debug-memory-hint', 'color');
    expect(memory.color).toBe(status.color);
    expect(firstRuleDeclarations(css, '.debug-memory-overlay').background).toBe(
      'var(--diagnostics-panel)',
    );
    expect(firstRuleDeclarations(css, ':root', '--diagnostics-panel')['--diagnostics-panel']).toBe(
      'rgba(0, 0, 0, 0.88)',
    );
    // An 88% black overlay over white is the brightest possible backdrop.
    expect(contrastRatio(memory.color!, '#1f1f1f')).toBeGreaterThanOrEqual(4.5);
    parseCss(css).walkRules((rule) => {
      if (
        !rule.selectors.some((selector) =>
          ['.onboarding-diagnostics-status', '.debug-memory-hint'].includes(selector),
        )
      )
        return;
      rule.walkDecls('opacity', (declaration) => expect(declaration.value).toBe('1'));
    });
  });
});

describe('OS contrast accessibility styles', () => {
  it('keeps authored high contrast opt-in scoped to the contrast contract', async () => {
    const css = await readFile('css/style.css', 'utf8');

    expect(css).toMatch(
      /html\[data-contrast='more'\]\s*\{[\s\S]*?--bg:\s*#000000;[\s\S]*?--primary:\s*#8ab4ff;[\s\S]*?--primary-filled:\s*#0047a8;[\s\S]*?--success-filled:\s*#006b3c;[\s\S]*?--danger-filled:\s*#a4001d;[\s\S]*?--warning-filled:\s*#6b4100;[\s\S]*?--youtube-filled:\s*#a4001d;[\s\S]*?--text-muted:\s*#d0d0d0;/u,
    );
    expect(css).toMatch(
      /html\[data-contrast='more'\]\s*\{[\s\S]*?--divider:\s*#262626;[\s\S]*?--glass-border:\s*#262626;/u,
    );
    expect(css).toMatch(
      /html\[data-theme='light'\]\[data-contrast='more'\]\s*\{[\s\S]*?--bg:\s*#f2f2f2;[\s\S]*?--surface-1:\s*#ffffff;[\s\S]*?--surface-2:\s*#d4d4d4;[\s\S]*?--surface-3:\s*#a8a8a8;[\s\S]*?--divider:\s*#d4d6d8;[\s\S]*?--primary:\s*#0047a8;[\s\S]*?--text-main:\s*#000000;[\s\S]*?--text-muted:\s*#333333;/u,
    );

    const baseRoot = css.match(/@layer base\s*\{\s*:root\s*\{([\s\S]*?)\n\s*\}/u)?.[1] ?? '';
    expect(baseRoot).toContain('--bg: #121212;');
    expect(baseRoot).toContain('--primary: #3b82f6;');
    expect(baseRoot).toContain('--text-main: #eeeeee;');

    const paletteDeclaration =
      /--(?:bg|surface-[123]|divider|primary(?:-rgb|-filled)?|success-filled|danger-filled|warning-(?:filled|foreground)|youtube-filled|accent(?:-rgb)?|text-(?:main|sub|muted)|range-fill-(?:idle|active)|play-fab-bg-(?:idle|active|disabled)|glass-(?:bg|border)|scrollbar-thumb(?:-hover|-active)?)\s*:/u;
    const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//gu, '');
    const paletteOwners = [...cssWithoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
      .filter((match) => paletteDeclaration.test(match[2] ?? ''))
      .map((match) => (match[1] ?? '').trim());

    expect(paletteOwners.length).toBeGreaterThan(0);
    for (const selector of paletteOwners) {
      expect(selector).not.toMatch(/\bbody\b/u);
    }

    for (const token of [
      '--primary-filled',
      '--success-filled',
      '--danger-filled',
      '--warning-filled',
      '--youtube-filled',
    ]) {
      expect(css.match(new RegExp(`${token}:`, 'gu')), `${token} declaration owners`).toHaveLength(
        4,
      );
    }
  });

  it('keeps prefers-contrast and its debug override color-only', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const prefersStart = css.indexOf('@media (prefers-contrast: more)');
    const forcedStart = css.indexOf('@media (forced-colors: active)', prefersStart);
    const coreCss = css.slice(0, css.indexOf("html[data-contrast='more']"));
    const manualCss = css.slice(css.indexOf("html[data-contrast='more']"), prefersStart);
    const contrastMedia: string[] = [];
    parseCss(css).walkAtRules('media', (rule) => {
      if (rule.params === '(prefers-contrast: more)') contrastMedia.push(rule.toString());
    });
    const prefersCss = contrastMedia.join('\n');
    const forcedCss = css.slice(forcedStart);
    const structuralDeclaration =
      /^\s*(?:border(?:-[\w-]+)?|box-shadow|filter|opacity|outline(?:-[\w-]+)?|text-decoration(?:-[\w-]+)?|transform):/mu;

    expect(css).toContain('@media (prefers-contrast: more)');
    expect(css).toContain("html:not([data-contrast='normal'])");
    expect(css).toContain("html[data-theme='light']:not([data-contrast='normal'])");
    expect(css).not.toContain("html[data-theme='light']:not([data-contrast='normal']) body");
    expect(manualCss).toMatch(
      /html\[data-contrast='more'\]\s*\{[^}]*--control-active:\s*rgba\(var\(--primary-rgb\), 0\.28\);[^}]*--control-danger:\s*rgba\(176, 0, 32, 0\.24\);[^}]*--control-danger-hover:\s*rgba\(176, 0, 32, 0\.323\);/u,
    );
    expect(prefersCss).toMatch(
      /html:not\(\[data-contrast='normal'\]\)\s*\{[^}]*--control-active:\s*rgba\(var\(--primary-rgb\), 0\.28\);[^}]*--control-danger:\s*rgba\(176, 0, 32, 0\.24\);[^}]*--control-danger-hover:\s*rgba\(176, 0, 32, 0\.323\);/u,
    );
    expect(coreCss).toMatch(
      /\.demo-step-nav \.demo-step-next:not\(\.is-final\)\s*\{(?=[^}]*background:\s*var\(--primary-filled\);)(?=[^}]*border-color:\s*transparent;)(?=[^}]*color:\s*#fff;)[^}]*\}/u,
    );
    expect(forcedCss).toMatch(
      /\.demo-step-nav \.demo-step-next:not\(\.is-final\)\s*\{[^}]*border-color:\s*Highlight !important;[^}]*background:\s*Highlight !important;[^}]*color:\s*CanvasText !important;/u,
    );

    // The header progress fill is the one place more contrast changes more
    // than colour (owner decision 2026-12-08): it switches on the solid 4px
    // bar inside the fill, beside the faint wash every palette draws, and
    // leaves the fill's own opacity as it is in every palette.
    // header-progress-contrast.test.ts pins those rules; every other more
    // contrast rule stays colour-only.
    const outsideHeaderProgressFill = (source: string): string =>
      source.replace(/[^{}]*\.header-progress-bg(?![\w-])[^{}]*\{[^{}]*\}/gu, '');
    for (const colorOnlyCss of [manualCss, prefersCss]) {
      expect(outsideHeaderProgressFill(colorOnlyCss)).not.toMatch(structuralDeclaration);
    }

    expect(manualCss).toMatch(
      /html\[data-contrast='more'\]\s+:is\(\.tab-action-btn\.active, \.tab-action-btn\.active-one\)::before\s*\{\s*background:\s*var\(--primary\);/u,
    );
    expect(manualCss).toMatch(
      /html\[data-theme='light'\]\[data-contrast='more'\][\s\S]*?:is\(\.tab-action-btn\.active, \.tab-action-btn\.active-one\)::before\s*\{\s*background:\s*var\(--primary-filled\);/u,
    );
    expect(css).toMatch(
      /html\[data-contrast='more'\][\s\S]*?\.tab-action-btn\.active-one::after[\s\S]*?color:\s*var\(--primary-filled\);/u,
    );
    expect(prefersCss).toContain('background: var(--primary);');
    expect(prefersCss).toContain('background: var(--primary-filled);');
    expect(prefersCss).toContain('color: var(--primary-filled);');
    expect(prefersCss).toContain('--divider: #262626;');
    expect(prefersCss).toContain('--bg: #f2f2f2;');
    expect(prefersCss).toContain('--surface-2: #d4d4d4;');
    expect(prefersCss).toContain('--surface-3: #a8a8a8;');
    expect(prefersCss).toContain('--text-main: #000000;');
  });

  it('pairs every manual contrast rule with the same OS preference rule', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const prefersStart = css.indexOf('@media (prefers-contrast: more)');
    const manualCss = css.slice(css.indexOf("html[data-contrast='more']"), prefersStart);
    const contrastMedia: string[] = [];
    parseCss(css).walkAtRules('media', (rule) => {
      if (rule.params === '(prefers-contrast: more)') contrastMedia.push(rule.toString());
    });
    // The two paths differ only in how they select the root.
    const osSelector = (selector: string): string =>
      selector
        .replace(
          "html[data-theme='light'][data-contrast='more']",
          "html[data-theme='light']:not([data-contrast='normal'])",
        )
        .replace("html[data-contrast='more']", "html:not([data-contrast='normal'])");
    const declarations = (body: string): string[] =>
      body
        .replace(/\/\*[\s\S]*?\*\//gu, '')
        .split(';')
        .map((declaration) => declaration.replace(/\s+/gu, ' ').trim())
        .filter(Boolean);
    const manualRules = styleRules(manualCss).map((rule) => ({
      selectors: rule.selectors.map(osSelector),
      declarations: declarations(rule.body),
    }));
    const osRules = styleRules(contrastMedia.join('\n')).map((rule) => ({
      selectors: rule.selectors,
      declarations: declarations(rule.body),
    }));

    expect(manualRules.length).toBeGreaterThan(2);
    expect(osRules).toEqual(manualRules);
    expect(osRules).toContainEqual({
      selectors: ["html:not([data-contrast='normal']) .accent-action-btn svg"],
      declarations: ['fill: var(--primary)'],
    });
    expect(osRules).toContainEqual({
      selectors: [
        "html[data-theme='light']:not([data-contrast='normal']) :is(.chat-pinned-notice-label, .chat-pinned-notice-time, .chat-pinned-notice-close)",
      ],
      declarations: ['color: var(--warning-foreground)'],
    });
  });

  it.each([
    ["html[data-contrast='more']", "html[data-theme='light'][data-contrast='more']"],
    [
      "html:not([data-contrast='normal'])",
      "html[data-theme='light']:not([data-contrast='normal'])",
    ],
  ])('takes the literal greys and the demo veil along under %s', async (root, lightRoot) => {
    const css = await readFile('css/style.css', 'utf8');
    for (const tab of ['.nav-item:not(.active)', '.nav-item:not(.active) span']) {
      expect(firstRuleDeclarations(css, `${root} ${tab}`).color).toBe('var(--text-muted)');
    }
    expect(firstRuleDeclarations(css, `${lightRoot} .feature-badge`).color).toBe('var(--text-sub)');
    // The white drop sign is faint on the light wash.
    for (const bar of ['::before', '::after']) {
      expect(
        firstRuleDeclarations(css, `${lightRoot} .file-drop-feedback-icon${bar}`).background,
      ).toBe('var(--text-main)');
    }
    // The veil fades the page behind the track title, so it is the page's own colour.
    for (const owner of [root, lightRoot]) {
      const page = firstRuleDeclarations(css, owner, '--bg')['--bg']!;
      const channels = page.slice(1).match(/.{2}/gu)!;
      const rgb = channels.map((channel) => Number.parseInt(channel, 16)).join(', ');
      const veil = firstRuleDeclarations(css, `${owner} .demo-visual-stage::before`).background;
      expect(veil!.match(/rgba\(\d+, \d+, \d+/gu)).toEqual([`rgba(${rgb}`, `rgba(${rgb}`]);
    }
  });

  it('keeps the more-contrast palettes above their required ratios', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const root = firstRuleDeclarations(css, ':root', '--bg');
    const light = firstRuleDeclarations(css, "html[data-theme='light']", '--bg');
    for (const [more, lightMore] of [
      ["html[data-contrast='more']", "html[data-theme='light'][data-contrast='more']"],
      [
        "html:not([data-contrast='normal'])",
        "html[data-theme='light']:not([data-contrast='normal'])",
      ],
    ] as const) {
      const dark = { ...root, ...firstRuleDeclarations(css, more, '--bg') };
      const bright = { ...dark, ...light, ...firstRuleDeclarations(css, more, '--bg') };
      Object.assign(bright, firstRuleDeclarations(css, lightMore, '--bg'));
      for (const palette of [dark, bright]) {
        const ratio = (foreground: string, background: string): number =>
          contrastRatio(palette[foreground]!, palette[background]!);
        const name = `${more} ${palette === dark ? 'dark' : 'light'}`;
        expect(ratio('--text-main', '--bg'), name).toBeGreaterThanOrEqual(4.5);
        expect(ratio('--primary', '--surface-2'), name).toBeGreaterThanOrEqual(4.5);
        expect(ratio('--warning-foreground', '--surface-2'), name).toBeGreaterThanOrEqual(4.5);
        // The fills carry white text.
        for (const role of ['primary', 'success', 'danger', 'warning', 'youtube']) {
          const fill = palette[`--${role}-filled`]!;
          expect(contrastRatio('#ffffff', fill), `${name} ${role}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('shares chat action and gauge colours while preserving more-contrast readability', async () => {
    const root = parseCss(await readFile('css/style.css', 'utf8'));
    const declarations = (selector: string, context = ''): Record<string, string> => {
      const found: Record<string, string> = {};
      root.walkRules((rule) => {
        const parent = rule.parent;
        const inMedia = parent?.type === 'atrule' && (parent as { name?: string }).name === 'media';
        if (inMedia !== Boolean(context)) return;
        if (context && (parent as { params?: string }).params !== context) return;
        if (!rule.selectors.map((item) => item.replace(/\s+/gu, ' ')).includes(selector)) return;
        rule.walkDecls((declaration) => {
          found[declaration.prop] = declaration.value.trim();
        });
      });
      return found;
    };
    // The palettes cascade in this order: base dark, light, more contrast
    // (a later layer), light more contrast.
    const base = declarations(':root');
    const light = declarations("html[data-theme='light']");
    const more = declarations("html[data-contrast='more']");
    const lightMore = declarations("html[data-theme='light'][data-contrast='more']");
    const osMore = declarations("html:not([data-contrast='normal'])", '(prefers-contrast: more)');
    const osLightMore = declarations(
      "html[data-theme='light']:not([data-contrast='normal'])",
      '(prefers-contrast: more)',
    );
    const palettes = {
      dark: { ...base },
      light: { ...base, ...light },
      'more contrast dark': { ...base, ...more },
      'more contrast light': { ...base, ...light, ...more, ...lightMore },
      'OS more contrast dark': { ...base, ...osMore },
      'OS more contrast light': { ...base, ...light, ...osMore, ...osLightMore },
    };
    // Count and send share one foreground on the actual composer surface.
    // At zero the number shares the gauge's warning role. More contrast
    // chooses the readable warning foreground; forced colors keep OS roles.
    const wrapper = '.chat-drawer-input .chat-input-wrapper';
    expect(declarations(wrapper)['--chat-limit-warning']).toBe('var(--warning-filled)');
    expect(declarations(`html[data-contrast='more'] ${wrapper}`)['--chat-limit-warning']).toBe(
      'var(--warning-foreground)',
    );
    expect(
      declarations(`html:not([data-contrast='normal']) ${wrapper}`, '(prefers-contrast: more)')[
        '--chat-limit-warning'
      ],
    ).toBe('var(--warning-foreground)');
    expect(declarations(`${wrapper}::after`).background).toBe('var(--chat-limit-warning)');
    expect(declarations('.chat-drawer-input').background).toBe('var(--surface-1)');
    expect(declarations('.chat-limit-count').color).toBe('var(--primary)');
    expect(declarations('.chat-input:not(:empty) ~ .chat-send-btn').color).toBe('var(--primary)');
    expect(declarations('.chat-input-wrapper.limit-reached .chat-limit-count').color).toBe(
      'var(--chat-limit-warning)',
    );
    expect(declarations(':root', '(forced-colors: active)')['--primary']).toBe('LinkText');
    expect(declarations(`${wrapper}::after`, '(forced-colors: active)').background).toBe(
      'Highlight',
    );
    expect(
      declarations('.chat-input-wrapper.limit-reached .chat-limit-count', '(forced-colors: active)')
        .color,
    ).toBe('var(--warning-foreground)');
    const rounded = (foreground: string, background: string): number =>
      Math.round(contrastRatio(foreground, background) * 100) / 100;
    expect(
      Object.fromEntries(
        Object.entries(palettes).map(([name, tokens]) => [
          name,
          {
            left: rounded(tokens['--primary']!, tokens['--surface-1']!),
            atZero: rounded(
              tokens[name.includes('more contrast') ? '--warning-foreground' : '--warning-filled']!,
              tokens['--surface-1']!,
            ),
          },
        ]),
      ),
    ).toEqual({
      dark: { left: 4.73, atZero: 8.1 },
      light: { left: 3.68, atZero: 2.15 },
      'more contrast dark': { left: 9.48, atZero: 9.22 },
      'more contrast light': { left: 8.51, atZero: 8.82 },
      'OS more contrast dark': { left: 9.48, atZero: 9.22 },
      'OS more contrast light': { left: 8.51, atZero: 8.82 },
    });
    // Ordinary blue counts and the light zero-count gauge colour are approved
    // exceptions. The unchanged dark warning and stronger palettes keep their floors.
    for (const [name, tokens] of Object.entries(palettes)) {
      expect(tokens['--primary'], name).toBe(
        name === 'dark' || name === 'light'
          ? '#3b82f6'
          : name.endsWith('light')
            ? '#0047a8'
            : '#8ab4ff',
      );
      for (const surface of ['--surface-1', '--bg']) {
        if (name.includes('more contrast')) {
          const left = contrastRatio(tokens['--primary']!, tokens[surface]!);
          const atZero = contrastRatio(tokens['--warning-foreground']!, tokens[surface]!);
          expect(left, `${name} on ${surface}`).toBeGreaterThanOrEqual(6.7);
          expect(atZero, `${name} on ${surface} at 0`).toBeGreaterThanOrEqual(7.8);
        } else if (name === 'dark') {
          const atZero = contrastRatio(tokens['--warning-filled']!, tokens[surface]!);
          expect(atZero, `${name} on ${surface} at 0`).toBeGreaterThanOrEqual(7.8);
        }
      }
    }
  });

  it('lets Windows forced colors own the palette while retaining control structure', async () => {
    const css = await readFile('css/style.css', 'utf8');

    expect(css).toContain('@media (forced-colors: active)');
    expect(css).toMatch(/@media \(forced-colors: active\)\s*\{\s*:root\s*\{/u);
    for (const declaration of [
      '--bg: Canvas !important;',
      '--surface-2: ButtonFace !important;',
      '--divider: CanvasText !important;',
      '--primary: LinkText !important;',
      '--primary-filled: Highlight !important;',
      '--warning-foreground: LinkText !important;',
      '--text-main: CanvasText !important;',
    ]) {
      expect(css).toContain(declaration);
    }

    expect(css).toMatch(
      /:is\(button, \[role='button'\], \[role='switch'\], \[role='tab'\]\)\s*\{[\s\S]*?outline:\s*1px solid ButtonText;/u,
    );
    expect(css).toContain('outline: 3px solid Highlight !important;');
    expect(css).toContain('background: Highlight !important;');
    expect(css).toContain('color: HighlightText !important;');
    expect(css).toContain('color: GrayText !important;');
    expect(css).toContain('color: LinkText;');
    expect(css).toContain('background: Canvas;');
  });

  it('never paints forced-colors text in HighlightText, which vanishes on the text backplate', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));
    const highlightTextColorSelectors = [...forcedCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].flatMap(
      ([, selectorList, body]) =>
        /(?:^|[\s;])color:\s*HighlightText\b/u.test(body!)
          ? splitSelectors(selectorList!.replace(/\/\*[\s\S]*?\*\//gu, ''))
          : [],
    );

    expect(highlightTextColorSelectors.length).toBeGreaterThan(0);
    for (const selector of highlightTextColorSelectors) {
      // Icons and check marks have no backplate; everything else is text.
      expect(selector, selector).toMatch(/(?:\bsvg|-check)$/u);
    }
    // Selected rows and pressed controls keep their Highlight fill and border,
    // and their copy keeps the OS text color on the backplate.
    expect(forcedCss).toMatch(
      /\.language-option\.active\s*\)\s*\{\s*border-color:\s*Highlight !important;\s*outline-color:\s*Highlight;\s*background:\s*Highlight !important;\s*color:\s*CanvasText !important;/u,
    );
    expect(forcedCss).toMatch(
      /\.language-option\.active\s*\)\s*svg\s*\{\s*color:\s*HighlightText !important;/u,
    );
    expect(forcedCss).not.toMatch(/\.language-option\.active\s*\)\s*\*\s*\{/u);
  });

  it('rings what stands on a Highlight fill in HighlightText', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));
    const ringed = [...forcedCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].flatMap(
      ([, selectorList, body]) =>
        /outline-color:\s*HighlightText !important;/u.test(body!)
          ? splitSelectors(selectorList!.replace(/\/\*[\s\S]*?\*\//gu, ''))
          : [],
    );
    for (const place of [
      '.chat-bubble.mine:not(.whisper) .chat-timestamp:focus-visible',
      '.language-dialog .language-option.active:focus-visible',
      '.yt-search-results .yt-search-result.selected:focus-visible',
    ]) {
      expect(
        ringed.some((selector) => selector.replace(/\s+/gu, ' ').trim().endsWith(place)),
        place,
      ).toBe(true);
    }
  });

  it('keeps base-layer important colors and opacity from outranking the forced-colors rules', async () => {
    const [css, playbackCss] = await Promise.all([
      readFile('css/style.css', 'utf8'),
      readFile('css/playback-actions.css', 'utf8'),
    ]);
    const baseSources = [css.slice(0, css.indexOf('/* end @layer base */'))];
    // css/playback-actions.css has no end marker; read its @layer base block.
    parseCss(playbackCss).walkAtRules('layer', (layer) => {
      if (layer.params === 'base') baseSources.push(layer.toString());
    });
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));
    // An important declaration inside @layer base outranks an unlayered
    // important one, so it would silently defeat the forced-colors rule.
    const importantFamilies = (body: string): Set<string> =>
      new Set(
        body
          .split(';')
          .map((declaration) => declaration.trim())
          .filter((declaration) => /!important$/u.test(declaration))
          .map((declaration) => declaration.slice(0, declaration.indexOf(':')).trim())
          .map((property) =>
            property.match(/^(color|background|border|outline|fill|stroke|opacity)(?:-color)?$/u),
          )
          .filter((match): match is RegExpMatchArray => match !== null)
          .map((match) => match[1]!),
      );
    // A forced rule written as `a :is(b, c)` still meets base rules for `a b`.
    const expandedRules = (source: string) =>
      styleRules(source).map((rule) => ({
        selectors: rule.selectors.flatMap(expandIs),
        body: rule.body,
      }));
    const forced = new Map<string, Set<string>>();
    for (const rule of expandedRules(forcedCss)) {
      const families = importantFamilies(rule.body);
      for (const selector of rule.selectors) {
        forced.set(selector, new Set([...(forced.get(selector) ?? []), ...families]));
      }
    }
    const conflicts = baseSources.flatMap((baseCss) =>
      expandedRules(baseCss).flatMap((rule) =>
        [...importantFamilies(rule.body)].flatMap((family) =>
          rule.selectors
            .filter((selector) => forced.get(selector)?.has(family))
            .map((selector) => `${selector} { ${family} }`),
        ),
      ),
    );

    expect(baseSources).toHaveLength(2);
    expect(forced.get(".room-password-toggle[aria-checked='true']")).toContain('background');
    expect(forced.get('.qr-svg path')).toContain('stroke');
    expect(forced.get('body.mode-system-audio #play-btn')).toContain('opacity');
    expect(conflicts).toEqual([]);
  });

  it('lets accent-filled tab and option icons follow the selected icon color', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));

    // These icons use the accent fill instead of currentColor, which would
    // leave LinkText icons on the Highlight fill of the selected tab or option.
    expect(css).toMatch(/\.nav-item\.active svg\s*\{[^}]*fill:\s*var\(--primary\);/u);
    expect(css).toMatch(
      /\.ch-opt\.active svg,\s*\.ch-opt\.selected svg\s*\{[^}]*fill:\s*var\(--primary\);/u,
    );
    expect(forcedCss).toMatch(
      /:is\(\.nav-item, \.ch-opt\):is\(\[aria-pressed='true'\], \[aria-selected='true'\], \[aria-checked='true'\]\)\s*svg\s*\{\s*fill:\s*currentColor;\s*\}/u,
    );
  });

  it('shows the send arrow of an empty chat box as disabled text, not as its background', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));

    expect(forcedCss).toMatch(/--surface-3:\s*ButtonFace !important;/u);
    expect(firstRuleDeclarations(css, '.chat-send-btn', 'color').color).toBe('var(--surface-3)');
    // Only the empty box: with text the arrow keeps LinkText (--primary).
    expect(
      styleRules(forcedCss)
        .filter((rule) => rule.selectors.some((selector) => selector.includes('.chat-send-btn')))
        .map((rule) => [rule.selectors, rule.body.trim()]),
    ).toEqual([[['.chat-input:empty ~ .chat-send-btn'], 'color: GrayText;']]);
  });

  it('greys the icon of a locked playlist row and keeps it readable on the current one', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));

    expect(firstRuleDeclarations(css, '.type-icon', 'fill').fill).toBe(
      'var(--playlist-source-color)',
    );
    expect(
      firstRuleDeclarations(
        forcedCss,
        'body.mode-system-audio #tab-playlist .playlist-list',
        '--playlist-source-color',
      ),
    ).toEqual({ '--playlist-source-color': 'GrayText' });
    // The filled row's icons are HighlightText, or CanvasText while tracks are picked.
    expect(firstRuleDeclarations(forcedCss, '.track-item.active .type-icon')).toEqual({
      fill: 'currentColor',
    });
  });

  it('draws the ring of the YouTube box inside it, where the sheet cannot clip it', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));
    const box = '.yt-search-input-wrapper .setup-join-input.yt-intro-text:focus';
    expect(firstRuleDeclarations(forcedCss, box)).toEqual({ 'outline-offset': '-3px' });
    expect(
      firstRuleDeclarations(forcedCss, '.yt-search-input-wrapper .yt-intro-text:not(:empty)')[
        'mask-image'
      ],
    ).toBe('none');
  });

  it('gives the play button and the picked-track actions an icon that stands out from its fill', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));
    const forcedBodies = (selector: string): string[] =>
      styleRules(forcedCss)
        .filter((rule) => rule.selectors.includes(selector))
        .map((rule) => rule.body.trim());

    // The icon takes the page colour, which the contrast themes also use for
    // ButtonFace, the button's fill.
    expect(firstRuleDeclarations(css, '.play-fab', 'color').color).toBe('var(--bg)');
    expect(forcedCss).toMatch(/--play-fab-bg-idle:\s*ButtonFace !important;/u);
    expect(forcedBodies('.play-fab')).toEqual(['color: ButtonText;']);
    expect(forcedCss).toMatch(/--play-fab-bg-active:\s*Highlight !important;/u);
    expect(
      forcedBodies(
        ".play-fab:not([aria-disabled='true']):not(:disabled):not([aria-busy='true']):active > svg",
      ),
    ).toEqual(['color: HighlightText;']);

    expect(forcedCss).toMatch(/--danger-filled:\s*Highlight !important;/u);
    for (const action of ['move', 'delete']) {
      expect(forcedBodies(`.playlist-selection-${action} svg`), action).toEqual([
        'color: HighlightText;',
      ]);
    }
  });

  it('shows an unavailable Media button in the disabled colour down to its copy', async () => {
    const css = await readFile('css/playback-actions.css', 'utf8');
    const forcedCss = css.slice(css.indexOf('@media (forced-colors: active) {'));

    // Both copies set their own colour from these, so the button's does not reach them.
    expect(css).toMatch(
      /> \.play-action-media-content \{\s*color: var\(--play-action-label-color\);/u,
    );
    expect(
      firstRuleDeclarations(
        forcedCss,
        ".play-action-buttons #btn-media-source[aria-disabled='true']",
      ),
    ).toEqual({
      '--play-action-label-color': 'GrayText',
      '--play-action-stop-foreground': 'GrayText',
    });
  });

  it('marks a file dragged over the app and draws no lone line under a round row', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));

    // The tint and the white sign both turn into the page colour.
    expect(firstRuleDeclarations(forcedCss, '.file-drop-feedback').border).toBe(
      '4px solid Highlight',
    );
    for (const bar of ['::before', '::after']) {
      expect(firstRuleDeclarations(forcedCss, `.file-drop-feedback-icon${bar}`).background).toBe(
        'CanvasText',
      );
    }
    // A transparent border is painted in a system colour.
    for (const row of ['.track-item', '.device-row']) {
      expect(firstRuleDeclarations(forcedCss, row)['border-bottom'], row).toBe('none');
    }
    // The lifted copy of a track row has all four sides, so it gets its bottom one
    // back: the rule comes later and is as strong.
    const rules = styleRules(forcedCss);
    const lineRemoved = rules.findIndex((rule) => rule.selectors.includes('.track-item'));
    for (const copy of ['.playlist-reorder-ghost', '.playlist-reorder-settle']) {
      const restored = rules.findIndex((rule) => rule.selectors.includes(copy));
      expect(restored, copy).toBeGreaterThan(lineRemoved);
      expect(firstRuleDeclarations(forcedCss, copy)['border-bottom'], copy).toBe(
        '1px solid transparent',
      );
    }
  });

  it('keeps the picked speaker visible where the ring blue is dark', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));
    const speaker = '.graphic-speaker.active';

    // The ordinary themes keep the black speaker with their lighter blue.
    expect(firstRuleDeclarations(css, speaker, 'fill').fill).toBe('#000000');
    for (const light of [
      "html[data-theme='light'][data-contrast='more']",
      "html[data-theme='light']:not([data-contrast='normal'])",
    ]) {
      expect(firstRuleDeclarations(css, `${light} ${speaker}`), light).toEqual({
        fill: 'var(--bg)',
      });
      const palette = firstRuleDeclarations(css, light, '--primary');
      expect(contrastRatio(palette['--primary']!, '#000000')).toBeLessThan(3);
      expect(contrastRatio(palette['--primary']!, palette['--bg']!)).toBeGreaterThan(7);
    }
    expect(firstRuleDeclarations(forcedCss, speaker)).toEqual({ fill: 'Canvas' });
  });

  it('gives the tap-to-play icon the icon color on its Highlight pill', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedCss = css.slice(css.lastIndexOf('@media (forced-colors: active) {'));

    // The icon's fill is currentColor (src/youtube/iframe.ts), so without its
    // own color it takes the label's system text color on the Highlight fill.
    expect(forcedCss).toMatch(/--primary-filled:\s*Highlight !important;/u);
    expect(
      styleRules(forcedCss)
        .filter((rule) =>
          rule.selectors.includes('#youtube-ios-sync-overlay > .dialog-primary > svg'),
        )
        .map((rule) => rule.body.trim()),
    ).toEqual(['color: HighlightText;']);
  });

  it('keeps the sync spinner and its line out from behind the tap-to-play pill', async () => {
    const css = await readFile('css/style.css', 'utf8');
    expect(
      styleRules(css)
        .filter((rule) =>
          rule.selectors.includes(
            '.video-wrapper:has(> #youtube-ios-sync-overlay) > .youtube-sync-loading-overlay > *',
          ),
        )
        .map((rule) => rule.body.trim()),
    ).toEqual(['visibility: hidden;']);
  });

  it('shows the tap-to-play keyboard ring on its pill, as other controls show theirs', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const forcedStart = css.lastIndexOf('@media (forced-colors: active) {');
    const keyboard = ":where(html:not([data-keyboard-navigation='off']))";
    const prompt = '#youtube-ios-sync-overlay:focus-visible';
    const bodies = (source: string, selector: string): string[] =>
      styleRules(source)
        .filter((rule) => rule.selectors.includes(selector))
        .map((rule) => rule.body.replace(/\s+/gu, ' ').trim());

    // The button covers the video, which clips a ring outside it, so the pill
    // carries the ring (src/youtube/iframe.ts builds both).
    const base = css.slice(0, forcedStart);
    expect(bodies(base, `${keyboard} ${prompt}`)).toEqual(['outline: none;']);
    // Same line as everywhere, in the colour of what lies on a picture.
    expect(bodies(base, `${keyboard} ${prompt} > .dialog-primary`)).toEqual(
      bodies(base, `${keyboard} :focus-visible`).map((body) =>
        body.replace('var(--primary)', 'var(--picture-ring)'),
      ),
    );

    // The forced ring of buttons is !important, so only !important removes it.
    // Nothing important reaches the pill.
    const forced = css.slice(forcedStart);
    const [control] = bodies(
      forced,
      `${keyboard} :is(a, button, [role='button'], [role='switch'], [role='tab']):focus-visible`,
    );
    expect(control).toContain('!important');
    expect(bodies(forced, `${keyboard} ${prompt}`)).toEqual(['outline: none !important;']);
    expect(bodies(forced, `${keyboard} ${prompt} > .dialog-primary`)).toEqual([
      control!.replaceAll(' !important', ''),
    ]);

    // Every rule for the prompt's focus sits behind the keyboard gate.
    const focusRules = styleRules(css)
      .flatMap((rule) => rule.selectors)
      .filter((selector) => /#youtube-ios-sync-overlay[^ ]*:focus/u.test(selector));
    expect(focusRules).toHaveLength(4);
    for (const selector of focusRules) expect(selector.startsWith(`${keyboard} `)).toBe(true);
  });

  it('restores range geometry after forced colors removes authored gradients', async () => {
    const css = await readFile('css/style.css', 'utf8');

    expect(css).toMatch(
      /input\[type='range'\]::-webkit-slider-runnable-track\s*\{[\s\S]*?border:\s*1px solid CanvasText !important;[\s\S]*?background:\s*Canvas !important;/u,
    );
    expect(css).toMatch(
      /input\[type='range'\]::-webkit-slider-thumb\s*\{[\s\S]*?width:\s*16px !important;[\s\S]*?background:\s*Highlight !important;[\s\S]*?opacity:\s*1 !important;/u,
    );
    expect(css).toMatch(
      /input\[type='range'\]::-moz-range-thumb\s*\{[\s\S]*?width:\s*16px !important;[\s\S]*?background:\s*Highlight !important;[\s\S]*?opacity:\s*1 !important;/u,
    );
  });

  it('limits forced-color opt-out to the functional QR artwork', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const optOuts = css.match(/forced-color-adjust:\s*none\s*;/gu) ?? [];

    expect(optOuts).toHaveLength(1);
    expect(css).toMatch(
      /\.qr-svg\s*\{\s*forced-color-adjust:\s*none;\s*background:\s*#000000;\s*\}/u,
    );
    expect(css).toMatch(
      /\.qr-svg path\s*\{\s*stroke:\s*#ffffff !important;\s*fill:\s*#ffffff !important;\s*\}/u,
    );
    expect(css).not.toMatch(/(?:html|body|:root|\*)\s*\{[^}]*forced-color-adjust:\s*none/gu);
  });
});
