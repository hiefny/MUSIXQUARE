/**
 * The desktop start screen carousel wraps its text in the 750 px and 900 px
 * tiers as 9.0.850 did.
 *
 * 9.0.850 drew those tiers by scaling the whole slider area with
 * transform: scale(1.1) and scale(1.2) (css/desktop.css), and a transform
 * moves no line break: each tier broke its lines as the base desktop tier
 * does at the same window width, with the base tier's sizes, which
 * src/ui/__tests__/setup-carousel-spacing.test.ts pins to 9.0.850's. Nothing
 * in the slides depends on the window height up to 1080 px, only on the
 * width. So in one browser this test counts the lines of every slide's title
 * and description at each window size, counts them again at the same width
 * and the base tier's 720 px height, and requires the same counts. Sizes of a
 * tier's own instead, even exact multiples of the base sizes, move some
 * French, German and Russian line breaks: the description's padding and the
 * font's optical size do not scale with them.
 *
 * The page loads afresh at each size. Right after a resize Chromium can still
 * lay the page out at the previous window width for a frame or more.
 */
import { expect, test, type Page } from '@playwright/test';
import de from '../src/i18n/de.ts';
import en from '../src/i18n/en.ts';
import fr from '../src/i18n/fr.ts';
import ru from '../src/i18n/ru.ts';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { waitForAppFonts } from './helpers/wait.ts';

const LANGUAGES = { en, fr, de, ru };
/** The base desktop tier's height; the taller tiers start at 750 px and 900 px. */
const BASE_HEIGHT = 720;
const VIEWPORTS = [
  { width: 1376, height: 750 },
  { width: 1440, height: 800 },
  { width: 1920, height: 1080 },
];

/**
 * The lines of each slide's title and description, as "slide 1 title" and so
 * on, once the first title reads `title`, and the size of the full-window
 * setup overlay they were laid out in.
 */
async function lineCounts(page: Page, width: number, height: number, title: string) {
  await page.setViewportSize({ width, height });
  await page.reload();
  await waitForBootstrapReady(page);
  await expect(page.locator('#desktop-diagram-area .ob-slide .ob-title').first()).toHaveText(title);
  await waitForAppFonts(page);
  return page.locator('#desktop-diagram-area #ob-slider-track').evaluate(async (track) => {
    await document.fonts.ready;
    const overlay = document.getElementById('setup-overlay')!.getBoundingClientRect();
    const counts: Record<string, number> = {};
    const range = document.createRange();
    track.querySelectorAll('.ob-slide').forEach((slide, index) => {
      for (const part of ['title', 'desc']) {
        const element = slide.querySelector<HTMLElement>(`.ob-${part}`)!;
        const tops: number[] = [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) if (rect.width > 0) tops.push(rect.top);
        }
        // The text boxes of one line start within a few pixels of each other,
        // and the next line starts at least a font size lower, scaled or not.
        const sameLine = parseFloat(getComputedStyle(element).fontSize) / 2;
        let lines = 0;
        let lineTop = -Infinity;
        for (const top of tops.sort((a, b) => a - b)) {
          if (top - lineTop <= sameLine) continue;
          lines++;
          lineTop = top;
        }
        counts[`slide ${index + 1} ${part}`] = lines;
      }
    });
    return { layout: `${overlay.width}x${overlay.height}`, counts };
  });
}

test('wraps the carousel text in en, fr, de and ru as 9.0.850 did in the taller desktop tiers', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Browser Insights rejects preview origins; keep its response out of this check.
  await page.route('https://static.cloudflareinsights.com/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.setViewportSize(VIEWPORTS[0]!);
  await page.goto('/');

  const counts: Record<string, Record<string, number>> = {};
  const mismatches: string[] = [];
  for (const [language, dictionary] of Object.entries(LANGUAGES)) {
    await page.evaluate((code) => localStorage.setItem('musixquare-lang', code), language);
    const title = dictionary['settings.invite_share'];
    for (const { width, height } of VIEWPORTS) {
      const tier = await lineCounts(page, width, height, title);
      const base = await lineCounts(page, width, BASE_HEIGHT, title);
      expect(tier.layout).toBe(`${width}x${height}`);
      expect(base.layout).toBe(`${width}x${BASE_HEIGHT}`);
      expect(Object.keys(tier.counts)).toHaveLength(8);
      counts[`${language} ${width}x${height}`] = tier.counts;
      counts[`${language} ${width}x${BASE_HEIGHT}`] = base.counts;
      for (const [part, lines] of Object.entries(base.counts)) {
        if (tier.counts[part] === lines) continue;
        mismatches.push(
          `${language} ${width}x${height} ${part}: ${tier.counts[part]} lines, 9.0.850 drew ${lines}`,
        );
      }
    }
  }
  await testInfo.attach('carousel-line-counts', {
    body: JSON.stringify(counts, null, 2),
    contentType: 'application/json',
  });
  expect(mismatches).toEqual([]);
});
