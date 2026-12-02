/**
 * @vitest-environment jsdom
 */
import { readFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  initPlaylistTitleMarquee,
  schedulePlaylistTitleMarqueeMeasure,
} from '../playlist-title-marquee.ts';

function title(
  clientWidth: number,
  contentWidth: number,
  direction: 'ltr' | 'rtl' = 'ltr',
): HTMLElement {
  const container = document.createElement('span');
  container.className = 'track-name-text';
  container.dir = 'auto';
  container.style.direction = direction;
  const content = document.createElement('span');
  content.className = 'playlist-title-marquee-content';
  content.textContent = 'A title that may be wider than its row';
  container.appendChild(content);
  document.body.appendChild(container);
  Object.defineProperty(container, 'clientWidth', { configurable: true, value: clientWidth });
  Object.defineProperty(content, 'offsetWidth', { configurable: true, value: contentWidth });
  return container;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('playlist title marquee', () => {
  it('stores an exact travel distance only when the title overflows', async () => {
    const container = title(160, 252);

    schedulePlaylistTitleMarqueeMeasure(container);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    expect(container.classList).toContain('is-playlist-title-overflowing');
    expect(container.style.getPropertyValue('--playlist-marquee-offset')).toBe('-92px');
    expect(container.style.getPropertyValue('--playlist-marquee-duration')).toBe('8.6s');
  });

  it('moves an RTL title toward the physical right to reveal its hidden end', async () => {
    const container = title(160, 252, 'rtl');

    schedulePlaylistTitleMarqueeMeasure(container);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    expect(container.classList).toContain('is-playlist-title-overflowing');
    expect(container.style.getPropertyValue('--playlist-marquee-offset')).toBe('92px');
    expect(container.style.getPropertyValue('--playlist-marquee-duration')).toBe('8.6s');
  });

  it('keeps short titles static and clears stale animation geometry', async () => {
    const container = title(160, 120);
    container.classList.add('is-playlist-title-overflowing');
    container.style.setProperty('--playlist-marquee-offset', '-40px');
    container.style.setProperty('--playlist-marquee-duration', '6s');

    schedulePlaylistTitleMarqueeMeasure(container);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    expect(container.classList).not.toContain('is-playlist-title-overflowing');
    expect(container.style.getPropertyValue('--playlist-marquee-offset')).toBe('');
    expect(container.style.getPropertyValue('--playlist-marquee-duration')).toBe('');
  });

  it('remeasures intrinsic title width after a lazy font finishes loading', async () => {
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    const fonts = new EventTarget() as FontFaceSet;
    Object.defineProperty(fonts, 'ready', { value: new Promise<FontFaceSet>(() => {}) });
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    try {
      let contentWidth = 120;
      const container = title(160, contentWidth);
      const content = container.firstElementChild as HTMLElement;
      Object.defineProperty(content, 'offsetWidth', {
        configurable: true,
        get: () => contentWidth,
      });
      initPlaylistTitleMarquee(document.body);
      schedulePlaylistTitleMarqueeMeasure(container);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(container.classList).not.toContain('is-playlist-title-overflowing');

      contentWidth = 230;
      fonts.dispatchEvent(new Event('loadingdone'));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      expect(container.classList).toContain('is-playlist-title-overflowing');
      expect(container.style.getPropertyValue('--playlist-marquee-offset')).toBe('-70px');
    } finally {
      if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
      else Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('limits touch autoplay to narrow layouts and respects reduced motion', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');

    // src/ui/hover-pointer.ts decides whether the user can hover: hovered rows
    // move behind its gate, and the current row moves without it.
    expect(stylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\)\s+\.track-item:hover\s+\.track-name-text\.is-playlist-title-overflowing\s+> \.playlist-title-marquee-content/u,
    );
    expect(stylesheet).toMatch(
      /@media \(max-width: 1279\.98px\), \(max-height: 719\.98px\) \{\s*:where\(html:not\(\[data-hover-pointer\]\)\)\s+\.playlist-entry:not\(:has\(> \.sub-playlist-reveal:not\(\.collapsed\) \.sub-track-item\.active\)\)/u,
    );
    expect(stylesheet).not.toMatch(/@media[^{]*\((?:any-)?(?:hover|pointer):/u);
    // A folded track list stays in the page until the next render; only an
    // open one takes the marquee from its parent title.
    expect(stylesheet).toContain(
      '.playlist-entry:not(:has(> .sub-playlist-reveal:not(.collapsed) .sub-track-item.active))',
    );
    expect(stylesheet).toMatch(
      /\.playlist-entry:has\(> \.track-item \.playlist-current-leading\.is-current-playing\)\s+> \.sub-playlist-reveal:not\(\.collapsed\)\s+\.sub-track-item\.active\s+\.sub-name\.is-playlist-title-overflowing/u,
    );
    expect(stylesheet).not.toContain('.playlist-entry:not(:has(.sub-track-item.active))');
    expect(stylesheet).toContain('.playlist-current-leading.is-current-playing');
    expect(stylesheet).toContain('.sub-track-item.active');
    expect(stylesheet).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.playlist-title-marquee-content\s*\{[\s\S]*?animation:\s*none !important/,
    );

    expect(stylesheet).not.toContain('@media (hover: none) and (pointer: coarse) {');
  });
});
