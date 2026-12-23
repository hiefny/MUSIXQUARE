import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const APP_STYLES = readFileSync(resolve('css/style.css'), 'utf8');
const RTL_STYLES = readFileSync(resolve('css/rtl.css'), 'utf8');
const DESKTOP_STYLES = readFileSync(resolve('css/desktop.css'), 'utf8');
const APP_MARKUP = readFileSync(resolve('index.html'), 'utf8');

test.describe('RTL player layout', () => {
  test.beforeEach(async ({ page }) => {
    await page.setContent(`
      <!doctype html>
      <html lang="ur" dir="rtl">
        <head>
          <style>${APP_STYLES}\n${RTL_STYLES}</style>
        </head>
        <body>
          <div class="track-box" style="width: 420px">
            <div class="track-artist" id="track-artist">≈192 kbps · MP3</div>
          </div>
          <div class="play-controls-left" style="width: 420px">
            <div class="play-btn-group">
              <button class="ctrl-btn" id="btn-prev" aria-label="Previous track">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                </svg>
              </button>
              <button class="play-fab" id="play-btn" aria-label="Play"></button>
              <button class="ctrl-btn" id="btn-next" aria-label="Next track">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                </svg>
              </button>
            </div>
            <div class="vol-group-playback">
              <button id="vol-icon-btn" aria-label="Mute"></button>
              <input id="volume-slider" type="range" min="0" max="100" value="100" />
            </div>
          </div>
        </body>
      </html>
    `);
  });

  test('keeps technical metadata visually LTR without forcing localized prose LTR', async ({
    page,
  }) => {
    const technical = await page.locator('#track-artist').evaluate((element) => {
      const text = element.firstChild!;
      const xPositions = Array.from(element.textContent ?? '', (_character, index) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + 1);
        const rect = range.getBoundingClientRect();
        return rect.left + rect.width / 2;
      });
      const style = getComputedStyle(element);
      return {
        direction: style.direction,
        textAlign: style.textAlign,
        unicodeBidi: style.unicodeBidi,
        xPositions,
      };
    });

    expect(technical.direction).toBe('rtl');
    expect(technical.textAlign).toBe('right');
    expect(technical.unicodeBidi).toBe('plaintext');
    expect(
      technical.xPositions.every((position, index, positions) =>
        index === 0 ? true : position >= positions[index - 1]! - 0.5,
      ),
    ).toBe(true);

    await page.locator('#track-artist').evaluate((element) => {
      element.textContent = 'فائل منتخب کریں';
    });
    await expect(page.locator('#track-artist')).toHaveCSS('direction', 'rtl');
    await expect(page.locator('#track-artist')).toHaveCSS('text-align', 'right');
  });

  test('keeps previous, play, and next in temporal order', async ({ page }) => {
    const positions = await page
      .locator('.play-btn-group > button')
      .evaluateAll((buttons) =>
        Object.fromEntries(buttons.map((button) => [button.id, button.getBoundingClientRect().x])),
      );

    expect(positions['btn-prev']).toBeLessThan(positions['play-btn']!);
    expect(positions['play-btn']).toBeLessThan(positions['btn-next']!);
  });

  test('keeps the mirrored volume axis separated from the transport controls', async ({ page }) => {
    const layout = await page.locator('.play-controls-left').evaluate((parent) => {
      const transport = parent.querySelector<HTMLElement>('.play-btn-group')!;
      const volume = parent.querySelector<HTMLElement>('.vol-group-playback')!;
      const transportRect = transport.getBoundingClientRect();
      const volumeRect = volume.getBoundingClientRect();

      return {
        parentDirection: getComputedStyle(parent).direction,
        transportDirection: getComputedStyle(transport).direction,
        volumeDirection: getComputedStyle(volume).direction,
        volumeRight: volumeRect.right,
        transportLeft: transportRect.left,
        separation: transportRect.left - volumeRect.right,
      };
    });

    expect(layout.parentDirection).toBe('rtl');
    expect(layout.transportDirection).toBe('ltr');
    expect(layout.volumeDirection).toBe('rtl');
    expect(layout.volumeRight).toBeLessThan(layout.transportLeft);
    expect(layout.separation).toBeGreaterThan(32);
  });
});

test.describe('Playback controls in the authored application layout', () => {
  for (const viewport of [
    // The narrowest phones: the volume must still end where the seek rail ends.
    { width: 320, height: 568 },
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
  ]) {
    for (const direction of ['ltr', 'rtl'] as const) {
      test(`preserves the rail and unclipped keyboard controls at ${viewport.width}px ${direction}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.setContent(
          `<!doctype html><html dir="${direction}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${APP_STYLES}\n${DESKTOP_STYLES}\n${RTL_STYLES}</style></head><body></body></html>`,
        );
        expect(await page.evaluate(() => document.compatMode)).toBe('CSS1Compat');
        await page.evaluate((markup) => {
          const authored = new DOMParser().parseFromString(markup, 'text/html');
          // Keep the real panel ancestry and controls. This is a CSS layout
          // fixture after setup closes; it does not initialize transports.
          // The start-up block (the boot splash, whose own styles live in the
          // document head, and the start-up scripts and stylesheet) ends at the
          // render-assets slot; the authored app markup follows it.
          const nodes = [...authored.body.childNodes];
          const slot = nodes.findIndex(
            (node) =>
              node.nodeType === Node.COMMENT_NODE &&
              node.nodeValue?.trim() === 'mxqr:app-render-assets',
          );
          if (slot === -1) throw new Error('index.html lost its render-assets slot');
          nodes.slice(0, slot + 1).forEach((node) => node.remove());
          authored.querySelectorAll('script').forEach((script) => script.remove());
          document.body.replaceChildren(...authored.body.childNodes);
          document.body.classList.add('fouc-loaded', 'viz-circular');
        }, APP_MARKUP);

        const readRails = () =>
          page.evaluate(() =>
            Object.fromEntries(
              ['.playback-stage', '#seek-slider', '.play-controls-left'].map((selector) => {
                const rect = document.querySelector(selector)!.getBoundingClientRect();
                return [selector, { x: rect.x, y: rect.y, width: rect.width, height: rect.height }];
              }),
            ),
          );
        const audioRails = await readRails();
        expect(audioRails['#seek-slider']!.width).toBeGreaterThan(200);

        const layout = await page.evaluate(() => {
          const bounds = (selector: string) =>
            document.querySelector(selector)!.getBoundingClientRect();
          const prev = bounds('#btn-prev');
          const play = bounds('#play-btn');
          const next = bounds('#btn-next');
          const volume = bounds('.vol-group-playback');
          const seek = bounds('#seek-slider');
          return {
            prev: prev.x,
            play: play.x,
            next: next.x,
            glyphLeft: bounds('#btn-prev svg path').left,
            glyphRight: bounds('#btn-next svg path').right,
            scale: prev.width / document.querySelector<HTMLElement>('#btn-prev')!.offsetWidth,
            seekLeft: seek.left,
            seekRight: seek.right,
            volumeLeft: volume.left,
            volumeRight: volume.right,
            volumeSliderLeft: bounds('#volume-slider').left,
            volumeSliderRight: bounds('#volume-slider').right,
            separation:
              getComputedStyle(document.documentElement).direction === 'rtl'
                ? prev.left - volume.right
                : volume.left - next.right,
          };
        });
        expect(layout.prev).toBeLessThan(layout.play);
        expect(layout.play).toBeLessThan(layout.next);
        expect(layout.separation).toBeGreaterThan(0);
        const volumeIcon = page.locator('#vol-icon-btn .volume-icon');
        await expect(volumeIcon).toHaveCSS(
          'transform',
          direction === 'rtl' ? 'matrix(-1, 0, 0, 1, 0, 0)' : 'none',
        );
        await expect(page.locator('#volume-slider')).toHaveCSS('direction', direction);
        await page.locator('#vol-icon-btn').evaluate((button) => button.classList.add('is-muted'));
        await expect(volumeIcon.locator('.volume-muted-mark')).toHaveCSS('opacity', '1');
        const muteDiagonal = await volumeIcon
          .locator('.volume-muted-mark .volume-muted-slash')
          .evaluate((element) => {
            const matrix = (element as SVGGraphicsElement).getScreenCTM()!;
            const start = new DOMPoint(13.6, 8.6).matrixTransform(matrix);
            const end = new DOMPoint(20.4, 15.4).matrixTransform(matrix);
            return (end.x - start.x) * (end.y - start.y);
          });
        expect(muteDiagonal).toBeGreaterThan(0);
        if (viewport.width === 390) {
          await page
            .locator('.play-controls-left')
            .screenshot({ path: test.info().outputPath(`main-volume-muted-${direction}.png`) });
        }
        if (direction === 'ltr') {
          expect(
            Math.abs(layout.glyphLeft - layout.seekLeft - 3 * layout.scale),
          ).toBeLessThanOrEqual(0.75);
          expect(
            Math.abs(layout.volumeRight - layout.seekRight + layout.scale),
          ).toBeLessThanOrEqual(0.75);
          expect(
            Math.abs(layout.volumeSliderRight - layout.seekRight + layout.scale),
          ).toBeLessThanOrEqual(0.75);
        } else {
          // The localized row and volume mirror, while transport keeps its
          // temporal order. So does the volume's outer edge: left to right
          // it ends 1px inside the seek rail's right end, so here it ends
          // 1px inside the rail's left end, never past it.
          expect(Math.abs(layout.volumeLeft - layout.seekLeft - layout.scale)).toBeLessThanOrEqual(
            0.75,
          );
          expect(
            Math.abs(layout.volumeSliderLeft - layout.seekLeft - layout.scale),
          ).toBeLessThanOrEqual(0.75);
          // The mirror of the left-to-right previous glyph: next ends 3px inside the rail.
          expect(
            Math.abs(layout.seekRight - layout.glyphRight - 3 * layout.scale),
          ).toBeLessThanOrEqual(0.75);
        }

        const expectUnclippedFocusRing = async (selector: string) => {
          await expect(page.locator(selector)).toBeFocused();
          const focus = await page.locator(selector).evaluate((element) => {
            const button = element as HTMLElement;
            const rect = button.getBoundingClientRect();
            const style = getComputedStyle(button);
            // Account for the authored QHD body transform when comparing the
            // painted outline with each ancestor's actual scrollport.
            const scale = rect.width / button.offsetWidth;
            const outset =
              (parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)) * scale;
            const ring = {
              left: rect.left - outset,
              right: rect.right + outset,
              top: rect.top - outset,
              bottom: rect.bottom + outset,
            };
            const clearances: Array<{ ancestor: string; edge: string; space: number }> = [];
            for (let ancestor = button.parentElement; ancestor; ancestor = ancestor.parentElement) {
              const ancestorStyle = getComputedStyle(ancestor);
              const clip = ancestor.getBoundingClientRect();
              const ancestorScale = ancestor.offsetWidth ? clip.width / ancestor.offsetWidth : 1;
              const left = clip.left + ancestor.clientLeft * ancestorScale;
              const top = clip.top + ancestor.clientTop * ancestorScale;
              const id = ancestor.id || ancestor.className || ancestor.tagName;
              if (ancestorStyle.overflowX !== 'visible') {
                clearances.push(
                  { ancestor: id, edge: 'left', space: ring.left - left },
                  {
                    ancestor: id,
                    edge: 'right',
                    space: left + ancestor.clientWidth * ancestorScale - ring.right,
                  },
                );
              }
              if (ancestorStyle.overflowY !== 'visible') {
                clearances.push(
                  { ancestor: id, edge: 'top', space: ring.top - top },
                  {
                    ancestor: id,
                    edge: 'bottom',
                    space: top + ancestor.clientHeight * ancestorScale - ring.bottom,
                  },
                );
              }
            }
            clearances.push(
              { ancestor: 'viewport', edge: 'left', space: ring.left },
              { ancestor: 'viewport', edge: 'right', space: innerWidth - ring.right },
              { ancestor: 'viewport', edge: 'top', space: ring.top },
              { ancestor: 'viewport', edge: 'bottom', space: innerHeight - ring.bottom },
            );
            return {
              visible: button.matches(':focus-visible'),
              outlineWidth: parseFloat(style.outlineWidth),
              clearances,
            };
          });
          expect(focus.visible, selector).toBe(true);
          expect(focus.outlineWidth, selector).toBeGreaterThan(0);
          for (const clearance of focus.clearances) {
            expect(
              clearance.space,
              `${clearance.ancestor} clips the ${clearance.edge} focus edge of ${selector}`,
            ).toBeGreaterThanOrEqual(-0.75);
          }
        };

        await page.locator('#seek-slider').focus();
        await page.keyboard.press('Tab');
        await expectUnclippedFocusRing('#btn-prev');
        if (direction === 'rtl') {
          // The mirrored row puts next, two stops on, at the outer edge.
          await page.keyboard.press('Tab');
          await page.keyboard.press('Tab');
          await expectUnclippedFocusRing('#btn-next');
        }

        await page.evaluate(() => document.body.classList.add('mode-youtube'));
        await expect(page.locator('.video-wrapper')).toBeVisible();
        const videoRails = await readRails();
        const videoFrame = await page.locator('.video-wrapper').boundingBox();
        expect(videoFrame).not.toBeNull();
        for (const dimension of ['x', 'y', 'width', 'height'] as const) {
          expect(
            Math.abs(videoFrame![dimension] - videoRails['.playback-stage']![dimension]),
            `Video ${dimension} no longer follows the playback stage`,
          ).toBeLessThanOrEqual(0.75);
        }
        // YouTube asks for an embedded player of at least 200 by 200 pixels.
        expect(videoFrame!.width).toBeGreaterThanOrEqual(200);
        expect(videoFrame!.height).toBeGreaterThanOrEqual(200);
        for (const selector of Object.keys(audioRails)) {
          for (const dimension of ['x', 'y', 'width', 'height'] as const) {
            expect(
              Math.abs(videoRails[selector]![dimension] - audioRails[selector]![dimension]),
              `${selector} ${dimension} changed between audio and video`,
            ).toBeLessThanOrEqual(0.75);
          }
        }
      });
    }
  }
});
