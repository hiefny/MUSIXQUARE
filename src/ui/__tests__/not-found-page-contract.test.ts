/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

let document: Document;
let source: string;

beforeAll(() => {
  source = readFileSync(resolve('public/404.html'), 'utf8');
  document = new DOMParser().parseFromString(source, 'text/html');
});

// The page's look and its other languages are notice-window.test.ts.
describe('custom not-found page contract', () => {
  it('keeps an accessible English error heading and a crawl-safe document boundary', () => {
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Page not found · MUSIXQUARE');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow',
    );
    expect([...document.querySelectorAll('h1')].map((heading) => heading.textContent)).toEqual([
      'Page not found',
    ]);
    expect(document.querySelector('main h1 + p')?.textContent).toBe(
      "The address may have changed, or the page doesn't exist.\nPlease check the address again.",
    );
  });

  it('leads back to the app with one link that needs no script', () => {
    const links = [...document.querySelectorAll<HTMLAnchorElement>('main a, main button')];
    expect(links.map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
      ['/', 'Back to MUSIXQUARE'],
    ]);
  });

  it('loads its own small sheet and scripts from the site root', () => {
    // The page answers at any address, so nothing it links may be relative.
    expect(
      [...document.querySelectorAll('script')].map((script) => [
        script.getAttribute('src'),
        script.defer,
      ]),
    ).toEqual([
      ['/events/theme.js', false],
      ['/notice-page.js', true],
    ]);
    expect(
      [...document.querySelectorAll('link')].map((link) => [link.rel, link.getAttribute('href')]),
    ).toEqual([['stylesheet', '/notice-window.css']]);
    expect(source).not.toMatch(/<(?:img|iframe|style)\b|\son[a-z]+=/iu);
  });
});
