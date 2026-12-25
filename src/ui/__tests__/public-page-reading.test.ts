/** What a screen reader needs from the standalone editorial pages. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const PAGES = [
  '.workshop/landing/landing.html',
  'public/blog/index.html',
  'public/history/index.html',
  'public/designsystem/index.html',
];

function open(page: string): Document {
  return new JSDOM(readFileSync(resolve(page), 'utf8')).window.document;
}

describe.each(PAGES)('%s', (page) => {
  it('holds its title in its one main landmark', () => {
    const document = open(page);
    const landmarks = document.querySelectorAll('main, [role="main"]');
    expect(landmarks).toHaveLength(1);
    expect(landmarks[0]!.contains(document.querySelector('h1'))).toBe(true);
    expect(landmarks[0]!.contains(document.querySelector('body > footer, .lp-footer'))).toBe(false);
  });

  it('gives every named plain box a role, so its name is read', () => {
    const document = open(page);
    const silent = [...document.querySelectorAll('div[aria-label], span[aria-label]')].filter(
      (box) => !box.hasAttribute('role'),
    );
    expect(silent.map((box) => box.className)).toEqual([]);
    // An image hides what is inside it, so none may hold text or a control.
    for (const image of document.querySelectorAll('div[role="img"], span[role="img"]')) {
      expect(image.querySelector('a, button, input'), image.className).toBeNull();
    }
  });
});
