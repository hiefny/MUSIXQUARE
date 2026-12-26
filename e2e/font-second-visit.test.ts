/**
 * The next visit's start screen has its own fonts without waiting for the app.
 *
 * The app leaves a list of the font sheets its start screen was drawn with and
 * of the faces the text used (src/i18n/first-screen-fonts.ts), and the page's
 * first script declares and loads them on the next visit (bootstrap.ts, block
 * 6). Before that the screen showed in device fonts on every visit: its text
 * moved when the sheets came and again when the files did.
 *
 * The test holds the font owner (locale-fonts.ts) on the second visit, so
 * every face there is one the first script asked for, and requires the text to
 * stand where it stood at the end of the first visit. It then lets the owner
 * arrive and requires that nothing moves, that the owner follows the links
 * already there, and that no sheet and no font file is asked for twice. (A
 * preload link for each file did that in WebKit.)
 *
 * The first script acts only on a page a service worker controls, and requests
 * a worker answers cannot be held, so the worker is blocked and its control is
 * stated. The last test holds the sheets themselves: the app starts all the
 * same, in device fonts. (WebKit runs no later script of the page while a sheet
 * that applies is pending.) Runs in Chromium and in the WebKit lane.
 */
import { expect, test, type Page } from '@playwright/test';

import { waitForAppFonts } from './helpers/wait.ts';

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

/** Font sheets, by the names Vite gives them. */
const FONT_SHEET_REQUEST = /\/assets\/(?:font|noto)-[\w-]+\.css$/u;

/** Font sheets and font files. */
const FONT_REQUEST = /\/assets\/(?:(?:font|noto)-[\w-]+\.css|[\w.-]+\.woff2)$/u;

/** The start screen's words, each with the box its glyphs take. */
function textBoxes(page: Page): Promise<string[]> {
  return page.locator('#setup-overlay').evaluate((screen) => {
    const boxes: string[] = [];
    const words = document.createTreeWalker(screen, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const text = words.currentNode;
      // The introduction slides move by themselves.
      if (!text.textContent?.trim() || text.parentElement?.closest('.ob-slide')) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const box = range.getBoundingClientRect();
      if (box.width === 0) continue;
      boxes.push(
        `${text.textContent.trim()} ${[box.x, box.y, box.width, box.height].map((side) => side.toFixed(1)).join(' ')}`,
      );
    }
    return boxes;
  });
}

/** State a service worker's control of the page's next loads. */
function stateWorkerControl(page: Page): Promise<unknown> {
  return page.addInitScript(() => {
    Object.defineProperty(navigator.serviceWorker, 'controller', {
      configurable: true,
      value: { postMessage() {} },
    });
  });
}

function loadedFaces(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.fonts]
      .filter(({ status }) => status === 'loaded')
      .map(({ family, unicodeRange }) => `${family} ${unicodeRange}`)
      .sort(),
  );
}

/**
 * The loaded faces, without one that only the start failure notice needs. The
 * notice is laid out, unseen, until the app is up (.bootstrap-failure), so
 * where the sheets are there that early its words load a face of their own.
 */
async function loadedFacesOnScreen(page: Page, drawn: readonly string[]): Promise<string[]> {
  const notice = await page
    .locator('#bootstrap-failure')
    .evaluate((element) => [...element.textContent].map((letter) => letter.codePointAt(0)!));
  const noticeNeeds = (face: string): boolean =>
    [...face.matchAll(/U\+([\dA-F]+)(?:-([\dA-F]+))?/giu)].some(([, first, last = first]) =>
      notice.some((code) => code >= parseInt(first!, 16) && code <= parseInt(last!, 16)),
    );
  return (await loadedFaces(page)).filter((face) => drawn.includes(face) || !noticeNeeds(face));
}

for (const { path, locale } of [
  { path: '/ko/', locale: 'ko-KR' },
  { path: '/ja/', locale: 'ja-JP' },
  { path: '/ar/', locale: 'ar' },
]) {
  test.describe(path, () => {
    test.use({ locale });

    test('draws in its own fonts before the font owner arrives, and stays put after', async ({
      context,
    }) => {
      const first = await context.newPage();
      await first.goto(path);
      await expect(first.locator('#btn-setup-host')).toBeVisible();
      await waitForAppFonts(first);
      const boxes = await textBoxes(first);
      const drawn = await loadedFaces(first);
      expect(drawn).not.toEqual([]);
      expect(boxes.length).toBeGreaterThan(2);
      await first.close();

      const second = await context.newPage();
      const asked: string[] = [];
      second.on('request', (request) => {
        const url = new URL(request.url());
        if (FONT_REQUEST.test(url.pathname)) asked.push(url.pathname);
      });
      await stateWorkerControl(second);
      let ownerArrives!: () => void;
      const ownerHeld = new Promise<void>((resolve) => {
        ownerArrives = resolve;
      });
      await second.route(/\/assets\/locale-fonts-[\w-]+\.js$/u, async (route) => {
        await ownerHeld;
        await route.continue();
      });
      await second.goto(path, { waitUntil: 'commit' });
      await expect(second.locator('#btn-setup-host')).toBeVisible();
      await expect.poll(() => loadedFacesOnScreen(second, drawn)).toEqual(drawn);
      await expect.poll(() => textBoxes(second)).toEqual(boxes);

      ownerArrives();
      await waitForAppFonts(second);

      // Until its next layout WebKit reads every face as unloaded, on any visit.
      await expect.poll(() => loadedFacesOnScreen(second, drawn)).toEqual(drawn);
      expect(await textBoxes(second)).toEqual(boxes);
      expect(asked.filter((url, place) => asked.indexOf(url) !== place)).toEqual([]);
      const links = await second.evaluate(() =>
        [...document.querySelectorAll('link[rel="stylesheet"]')].map((link) =>
          link.getAttribute('href'),
        ),
      );
      expect(links).toEqual([...new Set(links)]);
    });
  });
}

test.describe('with sheets that never answer', () => {
  test.use({ locale: 'ko-KR' });

  test('starts the app while the early sheets stall', async ({ context }) => {
    const first = await context.newPage();
    await first.goto('/ko/');
    await expect(first.locator('#btn-setup-host')).toBeVisible();
    await waitForAppFonts(first);
    await first.close();

    const second = await context.newPage();
    let held = 0;
    await stateWorkerControl(second);
    await second.route(FONT_SHEET_REQUEST, () => {
      held += 1;
    });
    // Without the owner every link in the head is one the first script added.
    await second.route(/\/assets\/locale-fonts-[\w-]+\.js$/u, () => {});
    await second.goto('/ko/', { waitUntil: 'commit' });

    await expect(second.locator('#btn-setup-host')).toBeVisible();
    expect(held).toBeGreaterThan(0);
  });
});
