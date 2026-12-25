/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(async () => {
  const page = new DOMParser().parseFromString(
    readFileSync('.workshop/sitemap/sitemap.html', 'utf8'),
    'text/html',
  );
  document.body.innerHTML = page.body.innerHTML;
  vi.resetModules();
  await import('../../../.workshop/sitemap/main');
});

afterEach(() => {
  document.body.innerHTML = '';
});

it('counts the results without removing a node, so Ctrl+Z takes back the whole search', () => {
  const input = document.querySelector<HTMLInputElement>('#sitemap-search')!;
  const status = document.querySelector('#search-status')!;
  const type = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  type('p');
  const first = status.textContent;
  const observer = new MutationObserver(() => undefined);
  observer.observe(document.body, { childList: true, subtree: true });
  type('privacy');
  expect(status.textContent).toMatch(/^\d+ results?$/u);
  expect(status.textContent).not.toBe(first);
  expect(observer.takeRecords()).toEqual([]);
  observer.disconnect();
});
