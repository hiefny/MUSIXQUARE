import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('YouTube search and link preview styling', () => {
  it('keeps selection semantics without the decorative left rail', async () => {
    const css = await readFile('css/style.css', 'utf8');

    expect(css).not.toContain('.yt-preview-card::before');
    expect(css).not.toContain('.yt-search-result::before');
    expect(css).not.toContain('.yt-search-result.selected::before');
    expect(css).toContain('.yt-search-result.selected .yt-search-title');
  });

  it('uses symmetric padding after removing the rail', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const previewRule = css.match(/\.yt-preview-card\s*\{([^}]+)\}/)?.[1] || '';
    const resultRule = css.match(/\.yt-search-result\s*\{([^}]+)\}/)?.[1] || '';

    expect(previewRule).toContain('padding: 14px;');
    expect(resultRule).toContain('padding: 10px 12px;');
  });

  it('lets the sheet scroll instead of squeezing the link card or a short screen list', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const desktopCss = await readFile('css/desktop.css', 'utf8');
    const previewRule = css.match(/\.yt-preview-card\s*\{([^}]+)\}/)?.[1] || '';
    const shortScreen =
      css.match(/@media \(max-height: 480px\) \{\s*#youtube-url-overlay[\s\S]*?\n {2}\}/)?.[0] ||
      '';

    expect(previewRule).toContain('flex-shrink: 0;');
    expect(desktopCss).not.toMatch(/#youtube-preview\s*\{/);
    expect(shortScreen).toMatch(/\.setup-card\.full-screen \{[^}]*overflow-y: auto;/);
    expect(shortScreen).toMatch(/\.setup-join-area \{[^}]*overflow: visible;/);
    expect(shortScreen).toMatch(/\.ob-actions \{[^}]*position: sticky;/);
    expect(shortScreen).toMatch(/\.yt-search-results \{[^}]*overflow: visible;/);
    // The fade classes from the upright list can outlive a turn of the phone.
    expect(shortScreen).toMatch(/\.yt-search-results \{[^}]*\n\s+mask-image: none;/);
  });

  it('lets the results fill the sheet and never shrinks them below one clear row', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const listRule = css.match(/\.yt-search-results\s*\{([^}]+)\}/)?.[1] || '';

    expect(listRule).not.toContain('max-height');
    expect(listRule).toContain('min-height: calc(74px + var(--yt-search-fade-size));');
    expect(listRule).toContain('overflow-y: auto;');
  });

  it('puts the title beside a small picture on a low screen', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const lowScreen =
      css.match(/@media \(max-height: 600px\) \{\s*\.yt-preview-card[\s\S]*?\n {2}\}/)?.[0] || '';

    expect(lowScreen).toMatch(/\.yt-preview-card \{[^}]*display: flex;/);
    expect(lowScreen).toMatch(/\.yt-preview-thumb \{[^}]*width: 84px;/);
  });

  it('wraps a long title without spaces instead of cutting it', async () => {
    const css = await readFile('css/style.css', 'utf8');
    for (const name of ['yt-preview-title', 'yt-search-title']) {
      const rule = css.match(new RegExp(`\\n {2}\\.${name}\\s*\\{([^}]+)\\}`))?.[1] || '';
      expect(rule).toContain('overflow-wrap: anywhere;');
      expect(rule).toContain('-webkit-line-clamp: 2;');
    }
  });

  it('stops the box at six lines and keeps its example on one', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const box = '\\.yt-search-input-wrapper \\.yt-intro-text';
    const rule = (selector: string) =>
      css.match(new RegExp(`${selector}\\s*\\{([^}]+)\\}`))?.[1] || '';

    expect(rule(box)).toContain('max-height: 142px;');
    expect(rule(`${box}:not\\(:empty\\)`)).toContain('overflow-y: auto;');
    // The text ends with its last whole line, not with a cut one in the padding.
    expect(rule(box)).toContain('padding: 12px 4px 10px;');
    expect(rule(`${box}:not\\(:empty\\)`)).toMatch(
      /\n\s+mask-image: linear-gradient\(\s*to bottom,\s*transparent 9px,\s*#000 12px,\s*#000 calc\(100% - 9px\),\s*transparent calc\(100% - 6px\)\s*\);/,
    );
    expect(rule(`${box}:empty::before`)).toContain('white-space: nowrap;');
  });

  it('fades the line that leaves under the title while the sheet is scrolled', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const area = '#youtube-url-overlay \\.setup-join-area\\.can-scroll-up';
    expect(css).toMatch(
      new RegExp(
        `${area} \\{[^}]*\\n\\s+mask-image: linear-gradient\\(to bottom, transparent 0, #000 12px\\);`,
      ),
    );
    // Where the whole sheet scrolls in one piece, a fade left from the upright phone goes.
    const shortScreen =
      css.match(/@media \(max-height: 480px\) \{\s*#youtube-url-overlay[\s\S]*?\n {2}\}/)?.[0] ||
      '';
    expect(shortScreen).toMatch(/\.setup-join-area \{[^}]*\n\s+mask-image: none;/);
  });

  it('lets the pinned buttons cover the last dot of a phone held sideways', async () => {
    const css = await readFile('css/style.css', 'utf8');
    expect(css).toMatch(
      /@media \(max-width: 719\.98px\) and \(max-height: 480px\) \{\s*#youtube-url-overlay \.setup-card\.full-screen \{[^}]*\}[^{]*#youtube-url-overlay \.ob-actions \{\s*bottom: -1px;/,
    );
  });

  it('marks the keyboard row with an inner ring that no later rule turns off', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const focusRule = css.match(/\.yt-search-result:focus-visible\s*\{([^}]+)\}/)?.[1] || '';
    const hoverRule = css.match(/\.yt-search-result:hover\s*\{([^}]+)\}/)?.[1] || '';

    expect(focusRule).toContain('outline: 2px solid var(--primary);');
    expect(focusRule).toContain('outline-offset: -2px;');
    expect(hoverRule).toContain('background: var(--surface-2);');
    expect(hoverRule).not.toContain('outline');
  });
});
