/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { parse, type Rule } from 'postcss';
import { afterEach, describe, expect, it } from 'vitest';

const styles = parse(readFileSync('css/style.css', 'utf8'));
const html = readFileSync('index.html', 'utf8');

function zIndexes(selector: string): number[] {
  const values: number[] = [];
  styles.walkRules((rule: Rule) => {
    if (!rule.selectors.includes(selector)) return;
    rule.walkDecls('z-index', (decl) => {
      values.push(Number(decl.value));
    });
  });
  return values;
}

/**
 * Where native fullscreen is unavailable (iPhone), the page fills the screen
 * with the player itself. No browser top layer is involved, so z-index alone
 * decides what covers it.
 */
describe('fullscreen shell layer', () => {
  const [shell = NaN] = zIndexes('body.has-fake-fullscreen .tab-content.active');
  const [video = NaN] = zIndexes('.video-wrapper.fake-fullscreen');

  it.each(['.dialog-overlay', '.toast'])('paints %s above the video', (selector) => {
    const layers = zIndexes(selector);
    expect(layers.length).toBeGreaterThan(0);
    for (const layer of layers) {
      expect(layer).toBeGreaterThan(shell);
      expect(layer).toBeGreaterThan(video);
    }
  });

  // On the wide dashboard the Play panel can hold the video without being the
  // active tab, which then fills the screen beside it.
  it('covers the active tab with the video', () => {
    expect(video).toBeGreaterThan(shell);
  });

  it.each([
    'header',
    '.bottom-nav',
    '.chat-drawer',
    '.onboarding-overlay',
    '.manual-sync-overlay',
    '.demo-overlay',
    '.file-drop-feedback',
  ])('still covers %s', (selector) => {
    const layers = zIndexes(selector);
    expect(layers.length).toBeGreaterThan(0);
    for (const layer of layers) expect(layer).toBeLessThan(shell);
  });
});

describe('Full screen button icon', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('shows the expand shape, and the shrink shape while the video fills the screen', () => {
    const source = new DOMParser()
      .parseFromString(html, 'text/html')
      .getElementById('btn-fullscreen')!;
    document.body.append(document.importNode(source, true));
    const sheet = document.createElement('style');
    // jsdom does not evaluate cascade layers, so take the button's own rules.
    styles.walkRules((rule) => {
      if (rule.selectors.some((selector) => selector.startsWith('.fullscreen-btn')))
        sheet.append(`${rule.toString()}\n`);
    });
    document.head.append(sheet);

    const button = document.getElementById('btn-fullscreen')!;
    const shapes = () =>
      [...button.querySelectorAll('path')]
        .filter((path) => getComputedStyle(path).display !== 'none')
        .map((path) => path.getAttribute('d')!.slice(0, 5));

    expect(shapes()).toEqual(['M7 14']);
    button.setAttribute('aria-pressed', 'true');
    expect(shapes()).toEqual(['M5 16']);
    button.setAttribute('aria-pressed', 'false');
    expect(shapes()).toEqual(['M7 14']);
  });
});
