import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

describe('YouTube marks on the public pages', () => {
  it.each([
    ['public/designsystem/index.html', 'white-14', 14, 1],
    ['.workshop/landing/landing.html', 'white-14', 14, 1],
  ] as const)(
    'keeps the official YouTube image linked and proportional in %s (%s)',
    (path, asset, height, count) => {
      const sample = JSDOM.fragment(readFileSync(resolve(path), 'utf8'));
      const marks = sample.querySelectorAll<HTMLImageElement>(
        `img[src="/icons/youtube/${asset}.svg"]`,
      );
      expect(marks).toHaveLength(count);
      for (const mark of marks) {
        expect(mark.getAttribute('height')).toBe(String(height));
        expect(mark.hasAttribute('width')).toBe(false);
        expect(mark.closest('a')?.hostname).toBe('www.youtube.com');
        expect(mark.closest('[aria-hidden="true"]')).toBeNull();
      }
    },
  );
});
