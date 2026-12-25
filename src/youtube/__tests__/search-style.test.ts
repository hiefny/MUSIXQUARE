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
    expect(shortScreen).toMatch(
      /\.yt-search-results \{[^}]*max-height: none;[^}]*overflow: visible;/,
    );
    // The fade classes from the upright list can outlive a turn of the phone.
    expect(shortScreen).toMatch(/\.yt-search-results \{[^}]*\n\s+mask-image: none;/);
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
