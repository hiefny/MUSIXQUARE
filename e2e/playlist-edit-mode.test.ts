import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { uploadFixtures } from './helpers/file-upload.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { readQueueSnapshot } from './helpers/queue-state.ts';
import { setupHostAndStart } from './helpers/setup-flow.ts';
import { navigateToTab, waitForPlaylistCount, waitForViewTransitionEnd } from './helpers/wait.ts';

interface Point {
  x: number;
  y: number;
}

const FIXTURES: Parameters<typeof uploadFixtures>[1] = [
  'test01',
  'test02',
  'test03',
  'test01',
  'test02',
];

async function openFiveTrackPlaylist(page: Page, phone: boolean): Promise<void> {
  await injectPeerServer(page);
  await setupHostAndStart(page);
  await uploadFixtures(page, FIXTURES);
  await waitForPlaylistCount(page, FIXTURES.length);
  // Every upload closes the media source popup in a view transition (even a
  // closed popup), and the autoplay switch to the player tab joins it. The
  // list renders inside it, so the count arrives before the cross-fade ends,
  // and until then a raw press below would land on <html>.
  await waitForViewTransitionEnd(page);
  if (phone) await navigateToTab(page, 'playlist');
  // Let the list's entrance motion settle before measuring.
  await page.waitForTimeout(800);
}

async function centerOf(locator: Locator): Promise<Point> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error('Target has no geometry');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function pressedStates(page: Page): Promise<string[]> {
  return page
    .locator('#playlist-ui .btn-playlist-select')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-pressed') ?? ''));
}

async function currentQueueItemId(page: Page): Promise<unknown> {
  return page.evaluate(() =>
    (
      window as unknown as { __MUSIXQUARE_GET_STATE__: (path: string) => unknown }
    ).__MUSIXQUARE_GET_STATE__('playlist.currentQueueItemId'),
  );
}

function selected(indices: number[], total = FIXTURES.length): string[] {
  return Array.from({ length: total }, (_, index) => String(indices.includes(index)));
}

async function selectionFills(page: Page) {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('#playlist-ui > .playlist-entry'),
      (entry) => {
        const fill = getComputedStyle(entry, '::before');
        const rect = entry.getBoundingClientRect();
        return {
          background: fill.backgroundColor,
          radius: fill.borderRadius,
          top: fill.top,
          entryTop: rect.top,
          entryBottom: rect.bottom,
        };
      },
    ),
  );
}

async function cssColor(page: Page, value: string): Promise<string> {
  return page.evaluate((color) => {
    const probe = document.createElement('span');
    probe.style.color = color;
    document.body.appendChild(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  }, value);
}

async function hasHoverPointer(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.hasAttribute('data-hover-pointer'));
}

/** The row's number and grip opacities and its minus color, once settled. */
async function rowLook(page: Page, index: number) {
  return page
    .locator('#playlist-ui .track-item')
    .nth(index)
    .evaluate((row) => ({
      number: getComputedStyle(row.querySelector('.playlist-reorder-handle .track-idx')!).opacity,
      grip: getComputedStyle(row.querySelector('.playlist-reorder-grip')!).opacity,
      minus: getComputedStyle(row.querySelector('.btn-playlist-select')!).color,
    }));
}

/** What a neutral tap must leave alone: the current row, the open tab, the picks. */
async function tapOutcome(page: Page) {
  return {
    current: await currentQueueItemId(page),
    tabs: await page
      .locator('.tab-content.active')
      .evaluateAll((panels) => panels.map((panel) => panel.id)),
    picked: await pressedStates(page),
  };
}

interface NeutralTapLanding {
  down: string;
  click: string;
}

async function neutralTapLanding(page: Page): Promise<NeutralTapLanding | undefined> {
  return page.evaluate(
    () => (window as unknown as { __neutralTap?: NeutralTapLanding }).__neutralTap,
  );
}

/**
 * A touch tap that takes no action, on the middle of the app header.
 *
 * A touch covers an area, and Chromium moves a tap onto a control near it
 * (touch adjustment). The gap between two playlist rows is 8px: on Windows a
 * tap there lands on the next row and plays it, and the switch to the player
 * tab that follows cross-fades under the parked mouse. So the tap goes to the
 * header's middle, where none of nine sample points (the middle and 24px left
 * and right, each also 12px up and down) is in a control. The touch
 * pointerdown and the click the tap makes must both land in the header. Two
 * frames after that click, and once any view transition it started has ended,
 * the current row, the open tab and the picks must be what they were.
 */
async function tapNeutral(page: Page): Promise<void> {
  const before = await tapOutcome(page);
  const point = await page.locator('#main-header').evaluate((header) => {
    const rect = header.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    for (const dx of [-24, 0, 24]) {
      for (const dy of [-12, 0, 12]) {
        const target = document.elementFromPoint(x + dx, y + dy);
        if (
          !target ||
          !header.contains(target) ||
          target.closest('button, a, input, [role="button"], [tabindex]')
        ) {
          throw new Error(`No inert spot in the header: ${target?.outerHTML.slice(0, 80)}`);
        }
      }
    }
    const landing: NeutralTapLanding = { down: 'none', click: 'none' };
    (window as unknown as { __neutralTap?: NeutralTapLanding }).__neutralTap = landing;
    const where = (event: Event) =>
      header.contains(event.target as Node)
        ? 'header'
        : (event.target as Element).outerHTML.slice(0, 80);
    document.addEventListener(
      'pointerdown',
      (event) => {
        landing.down =
          event.pointerType === 'touch' ? where(event) : `${event.pointerType} on ${where(event)}`;
      },
      { capture: true, once: true },
    );
    document.addEventListener(
      'click',
      (event) => {
        landing.click = where(event);
      },
      { capture: true, once: true },
    );
    return { x, y };
  });
  await page.touchscreen.tap(point.x, point.y);
  await expect
    .poll(async () => (await neutralTapLanding(page))?.click, { timeout: 2_000 })
    .not.toBe('none');
  expect(await neutralTapLanding(page)).toEqual({ down: 'header', click: 'header' });
  // Let what the click would start apply before comparing: a tab switch puts
  // `.active` on its panel inside a view transition's update callback.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await waitForViewTransitionEnd(page);
  expect(await tapOutcome(page)).toEqual(before);
}

/** Adds an expanded and a folded YouTube playlist row after the five tracks. */
async function addYouTubePlaylists(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __MUSIXQUARE_GET_STATE__: (path: string) => unknown;
      __MUSIXQUARE_SET_STATE__: (path: string, value: unknown) => void;
    };
    w.__MUSIXQUARE_SET_STATE__('youtube.subItemsMap', {
      PL_edit_open: { ids: ['vopen000001', 'vopen000002'], titles: ['Open one', 'Open two'] },
    });
    const items = w.__MUSIXQUARE_GET_STATE__('playlist.items') as unknown[];
    w.__MUSIXQUARE_SET_STATE__('playlist.items', [
      ...items,
      {
        queueItemId: '00000000-0000-4000-8000-0000000000e1',
        type: 'youtube',
        name: 'Open list',
        title: 'Open list',
        videoId: 'vopen000001',
        playlistId: 'PL_edit_open',
        isExpanded: true,
      },
      {
        queueItemId: '00000000-0000-4000-8000-0000000000e2',
        type: 'youtube',
        name: 'Closed list',
        title: 'Closed list',
        videoId: 'vclosed0001',
        playlistId: 'PL_edit_closed',
        isExpanded: false,
      },
    ]);
  });
  await waitForPlaylistCount(page, FIXTURES.length + 2);
}

test.describe('Playlist edit mode (mouse)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // Owner direction (2026-10-27, UI audit items 4 and 10): the minus turns
  // blue on hover and on keyboard focus, and in edit mode a row hover keeps
  // the number (reordering is off) and lights the minus instead.
  test('the minus turns blue on hover and focus, and an edit-mode row hover keeps its number', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    expect(await hasHoverPointer(page)).toBe(true);
    const primary = await cssColor(page, 'var(--primary)');
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    const minusColor = (index: number) =>
      checks.nth(index).evaluate((button) => getComputedStyle(button).color);

    await page.mouse.move(0, 0);
    const resting = await minusColor(2);
    expect(resting).not.toBe(primary);
    await checks.nth(2).hover();
    await expect.poll(() => minusColor(2)).toBe(primary);
    await page.mouse.move(0, 0);
    await expect.poll(() => minusColor(2)).toBe(resting);

    await page.locator('#playlist-ui .track-name').nth(2).focus();
    await page.keyboard.press('Tab');
    await expect(checks.nth(2)).toBeFocused();
    expect(await checks.nth(2).evaluate((button) => button.matches(':focus-visible'))).toBe(true);
    await expect.poll(() => minusColor(2)).toBe(primary);
    await checks.nth(2).blur();

    // Outside edit mode a row hover trades the number for the grip.
    await page.locator('#playlist-ui .track-name').nth(3).hover();
    await expect.poll(() => rowLook(page, 3)).toEqual({ number: '0', grip: '1', minus: resting });

    await checks.nth(0).click();
    await expect(page.locator('.playlist-selection-bar')).toBeVisible();
    await page.locator('#playlist-ui .track-name').nth(3).hover();
    await expect.poll(() => rowLook(page, 3)).toEqual({ number: '1', grip: '0', minus: primary });
    expect(await rowLook(page, 2)).toEqual({ number: '1', grip: '0', minus: resting });

    await checks.nth(0).click();
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();
    await page.locator('#playlist-ui .track-name').nth(2).hover();
    await expect.poll(() => rowLook(page, 2)).toEqual({ number: '0', grip: '1', minus: resting });
  });

  test('check circles enter edit mode and paint joined blocks and lone pills', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    await expect(checks).toHaveCount(5);
    await expect(page.locator('#playlist-ui .pro-upload-cancel')).toHaveCount(0);

    // The check sits after the title, where the X was.
    const order = await page
      .locator('#playlist-ui .track-item')
      .first()
      .evaluate((row) => Array.from(row.children, (child) => child.className.split(' ')[0]));
    expect(order.at(-1)).toBe('btn-playlist-select');
    expect(order.at(-2)).toBe('track-name');

    for (const index of [0, 1, 3]) await checks.nth(index).click();
    await expect(page.locator('.playlist-selection-title')).toHaveText('3 selected');
    expect(await pressedStates(page)).toEqual(selected([0, 1, 3]));
    // Reorder stays off while editing.
    await expect(page.locator('.playlist-reorder-handle').first()).toBeDisabled();

    // Let the fill's color and shape transitions finish.
    await page.waitForTimeout(600);
    const fills = await selectionFills(page);
    const transparent = 'rgba(0, 0, 0, 0)';
    expect(fills[0]).toMatchObject({ radius: '28px 28px 0px 0px', top: '0px' });
    expect(fills[1]).toMatchObject({ radius: '0px 0px 28px 28px', top: '-8px' });
    expect(fills[3]).toMatchObject({ radius: '28px', top: '0px' });
    expect(fills[2]!.background).toBe(transparent);
    expect(fills[4]!.background).toBe(transparent);
    expect(fills[0]!.background).not.toBe(transparent);
    expect(fills[1]!.background).toBe(fills[0]!.background);
    expect(fills[3]!.background).toBe(fills[0]!.background);
    // Row 2's fill starts exactly where row 1 ends: one seamless block.
    expect(Math.abs(fills[1]!.entryTop - 8 - fills[0]!.entryBottom)).toBeLessThan(0.5);
    // The single pill's corners equal the block's: half the 56px row.
    expect(fills[3]!.entryBottom - fills[3]!.entryTop).toBeCloseTo(56, 0);

    // A selected row shows the language list's check in the brand blue and
    // hides its minus.
    const selectedLook = await checks.nth(0).evaluate((button) => ({
      color: getComputedStyle(button).color,
      minus: getComputedStyle(button.querySelector('.playlist-select-minus')!).opacity,
      mark: getComputedStyle(button.querySelector('.playlist-select-mark')!).opacity,
    }));
    expect(selectedLook).toEqual({
      color: await cssColor(page, 'var(--primary)'),
      minus: '0',
      mark: '1',
    });

    // The panel holds three circular icon buttons: move (the room has other
    // playlists), delete and close. They are named, not titled.
    const actions = page.locator('.playlist-selection-bar .playlist-selection-action');
    await expect(actions).toHaveCount(3);
    const actionLooks = await actions.evaluateAll((buttons) =>
      buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return {
          label: button.getAttribute('aria-label'),
          title: button.getAttribute('title'),
          text: button.textContent?.trim(),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          radius: style.borderRadius,
          background: style.backgroundColor,
          color: style.color,
          icon: !!button.querySelector('svg path'),
        };
      }),
    );
    expect(actionLooks).toEqual([
      {
        label: 'Move',
        title: null,
        text: '',
        width: 56,
        height: 56,
        radius: '999px',
        background: await cssColor(page, 'var(--primary-filled)'),
        color: 'rgb(255, 255, 255)',
        icon: true,
      },
      {
        label: 'Delete',
        title: null,
        text: '',
        width: 56,
        height: 56,
        radius: '999px',
        background: await cssColor(page, 'var(--danger-filled)'),
        color: 'rgb(255, 255, 255)',
        icon: true,
      },
      {
        label: 'Cancel',
        title: null,
        text: '',
        width: 56,
        height: 56,
        radius: '999px',
        background: await cssColor(page, 'var(--surface-2)'),
        color: await cssColor(page, 'var(--text-main)'),
        icon: true,
      },
    ]);

    await page.locator('[data-selection-action="cancel"]').click();
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();
    expect(await pressedStates(page)).toEqual(selected([]));
    await expect(page.locator('.playlist-reorder-handle').first()).toBeEnabled();
  });

  test('dragging along the check column selects and deselects ranges', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    const before = await readQueueSnapshot(page);
    const currentBefore = await currentQueueItemId(page);

    const drag = async (from: number, to: number) => {
      const start = await centerOf(checks.nth(from));
      const end = await centerOf(checks.nth(to));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (let step = 1; step <= 8; step += 1) {
        await page.mouse.move(start.x, start.y + ((end.y - start.y) * step) / 8);
      }
      await page.mouse.up();
    };

    await drag(0, 3);
    expect(await pressedStates(page)).toEqual(selected([0, 1, 2, 3]));
    await expect(page.locator('.playlist-selection-title')).toHaveText('4 selected');

    // Starting on a selected row deselects what the drag passes.
    await drag(1, 2);
    expect(await pressedStates(page)).toEqual(selected([0, 3]));

    // Nothing played and nothing moved.
    const afterDrag = await readQueueSnapshot(page);
    expect(afterDrag.items.map((item) => item.queueItemId)).toEqual(
      before.items.map((item) => item.queueItemId),
    );
    expect(await currentQueueItemId(page)).toBe(currentBefore);

    await page.locator('[data-selection-action="delete"]').click();
    await waitForPlaylistCount(page, 3);
    const after = await readQueueSnapshot(page);
    expect(after.items.map((item) => item.queueItemId)).toEqual(
      [1, 2, 4].map((index) => before.items[index]!.queueItemId),
    );
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();
  });

  test('a press that starts selecting gives way to the blue, and ending the mode fades the block whole', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    const firstRow = page.locator('#playlist-ui > .playlist-entry').first().locator('.track-item');
    const start = await centerOf(checks.nth(0));
    const end = await centerOf(checks.nth(2));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let step = 1; step <= 8; step += 1) {
      await page.mouse.move(start.x, start.y + ((end.y - start.y) * step) / 8);
    }
    // Still pressed: the first row is :active, but in selection mode its grey
    // press tint has faded so the selection fill shows.
    await expect(page.locator('.playlist-selection-title')).toHaveText('3 selected');
    await page.waitForTimeout(400);
    expect(await firstRow.evaluate((row) => getComputedStyle(row).backgroundColor)).toBe(
      'rgba(0, 0, 0, 0)',
    );
    await page.mouse.up();
    await page.waitForTimeout(500);

    // Cancel clears the three-row block as one shape, not as three pills.
    const layer = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
      return new Promise<{ pills: number; hiding: boolean }>((resolve) =>
        queueMicrotask(() =>
          resolve({
            pills: document.querySelector('.playlist-fill-morph')?.children.length ?? 0,
            hiding: document.getElementById('playlist-ui')!.classList.contains('is-fill-morphing'),
          }),
        ),
      );
    });
    expect(layer).toEqual({ pills: 1, hiding: true });
    await page.waitForFunction(() => !document.querySelector('.playlist-fill-morph'));
    const fills = await selectionFills(page);
    for (const fill of fills.slice(0, 3)) expect(fill.background).toBe('rgba(0, 0, 0, 0)');
  });

  test('in edit mode a title tap selects the row instead of playing it', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    const titles = page.locator('#playlist-ui .track-name');
    const currentBefore = await currentQueueItemId(page);

    await checks.nth(0).click();
    await titles.nth(2).click();
    expect(await pressedStates(page)).toEqual(selected([0, 2]));
    await titles.nth(0).click();
    expect(await pressedStates(page)).toEqual(selected([2]));
    // The number column is part of the row while picking. It takes no pointer
    // events then, so click its spot rather than the element.
    const number = await centerOf(page.locator('#playlist-ui .playlist-reorder-handle').nth(4));
    await page.mouse.click(number.x, number.y);
    expect(await pressedStates(page)).toEqual(selected([2, 4]));
    await page.mouse.click(number.x, number.y);
    expect(await pressedStates(page)).toEqual(selected([2]));
    expect(await currentQueueItemId(page)).toBe(currentBefore);

    // Deselecting the last row by its title ends edit mode, and titles play again.
    await titles.nth(2).click();
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();
    await titles.nth(3).click();
    await expect.poll(() => currentQueueItemId(page)).not.toBe(currentBefore);
  });

  // Owner decision O4 (2026-10-23): Delete tapped during a drop settle
  // finishes the settle at once, then deletes.
  test('Delete tapped while a dropped row settles deletes at once', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    // Wait until the first track is ready (the header loader is gone), so no
    // playlist render lands in the hold.
    await expect(page.locator('#main-header.loading')).toHaveCount(0, { timeout: 30_000 });
    const before = (await readQueueSnapshot(page)).items.map((item) => item.queueItemId);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    await checks.nth(0).click();
    await checks.nth(1).click();
    await page.waitForTimeout(400);

    // In edit mode a hold lifts the third row; drop it at the top.
    const start = await centerOf(page.locator('#playlist-ui .track-name').nth(2));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.waitForTimeout(900);
    await expect(page.locator('.playlist-reorder-ghost')).toBeVisible();
    await page.mouse.move(start.x, start.y - 64 * 2 - 16, { steps: 6 });
    await page.mouse.up();

    const result = await page.evaluate(() => {
      const list = document.getElementById('playlist-ui')!;
      const entries = () =>
        Array.from(list.querySelectorAll<HTMLElement>(':scope > .playlist-entry'));
      const ids = () => entries().map((entry) => entry.dataset.queueItemId);
      const settling = document.querySelector('.playlist-reorder-settle') !== null;
      const preview = ids();
      document.querySelector<HTMLButtonElement>('.playlist-selection-delete')!.click();
      return {
        settling,
        preview,
        rendered: ids(),
        stillSettling: document.querySelector('.playlist-reorder-settle') !== null,
        leaving: document.querySelectorAll('.playlist-exit-ghost').length,
        gliding: entries()
          .filter((entry) => entry.getAnimations().length > 0)
          .map((entry) => entry.dataset.queueItemId),
      };
    });
    expect(result.settling).toBe(true);
    expect(result.preview).toEqual([before[2], before[0], before[1], before[3], before[4]]);
    // The deleted rows leave the list at once, as copies sliding out.
    expect(result.stillSettling).toBe(false);
    expect(result.rendered).toEqual([before[2], before[3], before[4]]);
    expect(result.leaving).toBe(2);
    // The rows below them close the gap with a glide instead of a jump.
    expect(result.gliding).toEqual([before[3], before[4]]);
    await expect(page.locator('.playlist-exit-layer')).toHaveCount(0);
    expect((await readQueueSnapshot(page)).items.map((item) => item.queueItemId)).toEqual([
      before[2],
      before[3],
      before[4],
    ]);
  });

  test('edit mode folds YouTube playlists and restores each expansion', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    await addYouTubePlaylists(page);
    const subList = page.locator('#playlist-ui .sub-playlist');
    const toggles = page.locator('#playlist-ui .expand-toggle');
    await expect(subList).toHaveCount(1);
    await expect(subList).toBeVisible();
    await expect(toggles).toHaveCount(2);

    await page.locator('#playlist-ui .btn-playlist-select').first().click();
    await expect(subList).toBeHidden();
    await expect(toggles.nth(0)).toBeHidden();
    await expect(toggles.nth(1)).toBeHidden();

    await page.keyboard.press('Escape');
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();
    await expect(subList).toBeVisible();
    await expect(toggles.nth(0)).toHaveAttribute('aria-expanded', 'true');
    await expect(toggles.nth(1)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggles.nth(1)).toBeVisible();
  });

  // UI audit items 8 and 9 (2026-10-27): the minus draws with the chevron's
  // line weight and is about 9.2px long, shorter than the chevron beside it;
  // the check it turns into keeps its heavier selected-mark weight.
  test('the minus shares the chevron line weight, sits shorter, and turns into the heavier check', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    await addYouTubePlaylists(page);
    const row = page.locator('#playlist-ui .track-item').filter({
      has: page.locator('.expand-toggle'),
    });
    const icons = () =>
      row.first().evaluate((element) => {
        const chevron = element.querySelector('.expand-toggle svg path')!;
        const minus = element.querySelector('.btn-playlist-select .playlist-select-minus')!;
        const check = element.querySelector('.btn-playlist-select .playlist-select-mark')!;
        return {
          chevronStroke: getComputedStyle(chevron).strokeWidth,
          minusStroke: getComputedStyle(minus).strokeWidth,
          checkStroke: getComputedStyle(check).strokeWidth,
          chevronLength: chevron.getBoundingClientRect().width,
          minusLength: minus.getBoundingClientRect().width,
          minusOpacity: getComputedStyle(minus).opacity,
          checkOpacity: getComputedStyle(check).opacity,
        };
      });

    const resting = await icons();
    expect(resting).toMatchObject({
      chevronStroke: '1.8px',
      minusStroke: '1.8px',
      checkStroke: '2.4px',
      minusOpacity: '1',
      checkOpacity: '0',
    });
    // Butt ends: the path is the ink, 10 of 24 units at 22px.
    expect(resting.minusLength).toBeCloseTo((10 * 22) / 24, 1);
    expect(resting.minusLength).toBeLessThan(resting.chevronLength);

    await row.first().locator('.btn-playlist-select').click();
    await expect(row.first().locator('.btn-playlist-select')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect
      .poll(async () => {
        const { minusOpacity, checkOpacity, checkStroke } = await icons();
        return { minusOpacity, checkOpacity, checkStroke };
      })
      .toEqual({ minusOpacity: '0', checkOpacity: '1', checkStroke: '2.4px' });
  });
});

// A convertible in tablet posture (for example a Surface Laptop Studio in
// studio mode) reports no hover-capable input, yet its pen or mouse hovers.
// Chromium emulates that report with touch on a desktop viewport.
test.describe('Playlist row hover on a convertible in tablet posture', () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: true, isMobile: false });

  test('a moving mouse or pen hovers like a laptop, and a touch press ends it', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, false);
    expect(await page.evaluate(() => matchMedia('(any-hover: hover)').matches)).toBe(false);
    const primary = await cssColor(page, 'var(--primary)');
    const checks = page.locator('#playlist-ui .btn-playlist-select');

    await tapNeutral(page);
    expect(await hasHoverPointer(page)).toBe(false);
    // Arriving tracks show every grip for 2s (the reorder hint); wait it out.
    await expect.poll(() => rowLook(page, 2)).toMatchObject({ number: '1', grip: '0' });
    const resting = await rowLook(page, 2);
    expect(resting.minus).not.toBe(primary);

    await page.mouse.move(0, 0);
    await checks.nth(2).hover();
    expect(await hasHoverPointer(page)).toBe(true);
    await expect.poll(() => rowLook(page, 2)).toEqual({ number: '0', grip: '1', minus: primary });

    await tapNeutral(page);
    expect(await hasHoverPointer(page)).toBe(false);
    await expect.poll(() => rowLook(page, 2)).toEqual(resting);
  });
});

test.describe('Playlist delete slide-out', () => {
  // Short enough that the five tracks scroll under the tab header.
  test.use({ viewport: { width: 390, height: 520 } });

  for (const scrolled of [false, true]) {
    test(`deleted rows leave from exactly where they were${scrolled ? ' in a scrolled list' : ''}`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await openFiveTrackPlaylist(page, true);
      const checks = page.locator('#playlist-ui .btn-playlist-select');
      await checks.nth(2).click();
      await checks.nth(3).click();
      await page.waitForTimeout(600);
      if (scrolled) {
        await page
          .locator('#tab-playlist .tab-body')
          .evaluate((body) => body.scrollTo({ top: body.scrollHeight }));
        await page.waitForTimeout(200);
      }
      const result = await page.evaluate(() => {
        const body = document.querySelector<HTMLElement>('#tab-playlist .tab-body')!;
        // Read before deleting: the shorter list then clamps the scroll.
        const scrollTop = body.scrollTop;
        const rows = Array.from(
          document.querySelectorAll<HTMLElement>(
            '#playlist-ui > .playlist-entry.is-removal-selected',
          ),
          (entry) => entry.getBoundingClientRect().toJSON() as DOMRect,
        );
        document.querySelector<HTMLButtonElement>('.playlist-selection-delete')!.click();
        const ghosts = Array.from(
          document.querySelectorAll<HTMLElement>('.playlist-exit-ghost'),
          (ghost) => ghost.getBoundingClientRect().toJSON() as DOMRect,
        );
        return { scrollTop, rows, ghosts };
      });
      if (scrolled) expect(result.scrollTop).toBeGreaterThan(0);
      expect(result.ghosts).toHaveLength(2);
      result.ghosts.forEach((ghost, index) => {
        const row = result.rows[index]!;
        expect(Math.abs(ghost.top - row.top)).toBeLessThan(1);
        expect(Math.abs(ghost.left - row.left)).toBeLessThan(1);
        expect(Math.abs(ghost.width - row.width)).toBeLessThan(1);
      });
      await expect(page.locator('.playlist-exit-layer')).toHaveCount(0);
      await waitForPlaylistCount(page, 3);
    });
  }

  test('a joined block leaves in one piece and the rows below wait for it', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, true);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    for (const index of [1, 2, 4]) await checks.nth(index).click();
    await page.waitForTimeout(600);
    const result = await page.evaluate(async () => {
      const list = document.getElementById('playlist-ui')!;
      const survivorId = list.querySelectorAll<HTMLElement>(':scope > .playlist-entry')[3]!.dataset
        .queueItemId!;
      const top = () =>
        list
          .querySelector<HTMLElement>(
            `:scope > .playlist-entry[data-queue-item-id="${survivorId}"]`,
          )
          ?.getBoundingClientRect().top ?? NaN;
      const body = document.querySelector<HTMLElement>('#tab-playlist .tab-body')!;
      const before = top();
      const scrollBefore = body.scrollTop;
      document.querySelector<HTMLButtonElement>('[data-selection-action="delete"]')!.click();
      const runs = Array.from(
        document.querySelectorAll('.playlist-exit-layer > .playlist-exit-run'),
        (run) => run.querySelectorAll('.playlist-exit-ghost').length,
      );
      await new Promise((resolve) => setTimeout(resolve, 120));
      const waiting = top();
      await new Promise((resolve) => setTimeout(resolve, 700));
      // The shorter list fits the window, so it also loses its scroll position.
      const moved = before + scrollBefore - (top() + body.scrollTop);
      return { runs, before, waiting, moved };
    });
    // Rows 2 and 3 leave as one run, row 5 as another.
    expect(result.runs).toEqual([2, 1]);
    // The surviving row 4 holds its place while the copies fade, then moves up.
    expect(Math.abs(result.waiting - result.before)).toBeLessThan(1);
    expect(result.moved).toBeGreaterThan(100);
    await expect(page.locator('.playlist-exit-layer')).toHaveCount(0);
  });

  test("the current row's icon slot is one fixed 16px cell", async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, true);
    const cells = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>('#playlist-ui .track-type-slot'),
        (slot) => {
          const style = getComputedStyle(slot);
          const box = slot.getBoundingClientRect();
          const title = slot.nextElementSibling!.getBoundingClientRect();
          const handle = slot
            .closest('.track-item')!
            .querySelector('.track-leading')!
            .getBoundingClientRect();
          const center = (selector: string) => {
            const icon = slot.querySelector(selector)?.getBoundingClientRect();
            return icon
              ? [
                  +(icon.left + icon.width / 2 - box.left).toFixed(1),
                  +(icon.top + icon.height / 2 - box.top).toFixed(1),
                ]
              : null;
          };
          const size = (selector: string) => {
            const icon = slot.querySelector(selector);
            if (!icon) return null;
            const iconStyle = getComputedStyle(icon);
            return [iconStyle.width, iconStyle.height];
          };
          const loading = slot.querySelector('.track-playback-loading-indicator');
          const loadingStyle = loading ? getComputedStyle(loading) : null;
          // The ring's drawn size: its own box, or a smaller ring in an even box.
          const ringSize = parseFloat(
            loadingStyle?.getPropertyValue('--material-elastic-ring-size') ||
              (loadingStyle?.getPropertyValue('--material-elastic-size') ?? ''),
          );
          // Its line: the stroke its ring mask draws.
          const ringStroke = Number(
            loadingStyle
              ?.getPropertyValue('--material-elastic-mask')
              .match(/stroke-width='([\d.]+)'/u)?.[1],
          );
          const round = (value: number) => Math.round(value * 100) / 100;
          return {
            titleGap: Math.max(title.left - box.right, box.left - title.right),
            handleGap: Math.max(box.left - handle.right, handle.left - box.right),
            handleWidth: handle.width,
            current: slot.classList.contains('playlist-current-leading'),
            tracks: `${style.gridTemplateRows}/${style.gridTemplateColumns}`,
            type: center('.type-icon'),
            playing: center('.track-playing-indicator'),
            sizes: {
              playing: size('.track-playing-indicator'),
              paused: size('.track-paused-indicator'),
            },
            pausePath:
              slot.querySelector('.track-paused-indicator path')?.getAttribute('d') ?? null,
            ring: loading
              ? {
                  outer: round(((36 + ringStroke) * ringSize) / 44),
                  line: round((ringStroke * ringSize) / 44),
                }
              : null,
          };
        },
      ),
    );
    expect(cells[0]!.current).toBe(true);
    for (const cell of cells) {
      expect(cell.titleGap).toBeCloseTo(12, 1);
      expect(cell.handleGap).toBeCloseTo(2, 1);
      expect(cell.handleWidth).toBe(44);
      expect(cell.tracks).toBe('16px/16px');
      expect(cell.type).toEqual([8, 8]);
    }
    // The larger playing bars centre on the same point, overflowing evenly.
    expect(cells[0]!.playing).toEqual([8, 8]);
    // Owner decision 2026-10-31: the current row's pause bars draw wider in an
    // 18px box, the play triangle in a 20px box, and the loading ring at 13px
    // outside with a 2px line (the selected row's text weight).
    expect(cells[0]!.sizes).toEqual({ playing: ['20px', '20px'], paused: ['18px', '18px'] });
    expect(cells[0]!.pausePath).toBe('M5.5 19h4.5V5H5.5v14zm8.5-14v14h4.5V5H14z');
    expect(cells[0]!.ring).toEqual({ outer: 13, line: 2 });
  });

  test('blocks bridge and split as whole pills, then hand back to the rows', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, true);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    await checks.nth(0).click();
    await checks.nth(2).click();
    // The morph loads after the list mounts.
    await page.waitForTimeout(800);

    // The layer is built once the click's task ends; read it right after.
    const sample = async (row: number) => {
      await page.evaluate((index) => {
        document
          .querySelectorAll<HTMLButtonElement>('#playlist-ui .btn-playlist-select')
          [index]!.click();
      }, row);
      return page.evaluate(() => {
        const list = document.getElementById('playlist-ui')!;
        const layer = document.querySelector<HTMLElement>('.playlist-fill-morph');
        return {
          before: layer?.nextElementSibling === list,
          pills: layer?.children.length ?? 0,
          alpha: Number(layer?.style.opacity ?? 0),
          hiding: list.classList.contains('is-fill-morphing'),
        };
      });
    };
    const settled = () =>
      page.waitForFunction(
        () =>
          !document.querySelector('.playlist-fill-morph') &&
          !document.getElementById('playlist-ui')!.classList.contains('is-fill-morphing'),
      );

    // Rows 1 and 3 reach for row 2 as two pills becoming one block.
    const bridge = await sample(1);
    expect(bridge).toMatchObject({ before: true, pills: 2, hiding: true });
    expect(bridge.alpha).toBeGreaterThan(0);
    expect(bridge.alpha).toBeLessThan(1);
    await settled();
    let fills = await selectionFills(page);
    expect(fills[0]).toMatchObject({ radius: '28px 28px 0px 0px', top: '0px' });
    expect(fills[1]).toMatchObject({ radius: '0px', top: '-8px' });
    expect(fills[2]).toMatchObject({ radius: '0px 0px 28px 28px', top: '-8px' });

    // Deselecting row 2 pinches the block back into rows 1 and 3.
    const split = await sample(1);
    expect(split).toMatchObject({ before: true, pills: 2, hiding: true });
    await settled();
    fills = await selectionFills(page);
    expect(fills[0]).toMatchObject({ radius: '28px', top: '0px' });
    expect(fills[2]).toMatchObject({ radius: '28px', top: '0px' });
    expect(fills[1]!.background).toBe('rgba(0, 0, 0, 0)');
  });

  test('the pills shrink away where they were and the header crossfades', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, true);
    await page.locator('#playlist-ui .btn-playlist-select').nth(1).click();
    await page.waitForTimeout(600);
    const frames = await page.evaluate(async () => {
      const bar = document.querySelector<HTMLElement>('.playlist-selection-bar')!;
      const header = document.querySelector<HTMLElement>('#tab-playlist .tab-header')!;
      const center = () => {
        const rect = bar.getBoundingClientRect();
        return rect.top + rect.height / 2;
      };
      const before = { center: center(), header: header.getBoundingClientRect().height };
      document.querySelector<HTMLButtonElement>('[data-selection-action="cancel"]')!.click();
      const copies = header.querySelectorAll('.playlist-header-fade > *').length;
      const samples: { center: number; opacity: number; header: number }[] = [];
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const step = () => {
          if (!bar.hidden) {
            samples.push({
              center: center(),
              opacity: Number(getComputedStyle(bar).opacity),
              header: header.getBoundingClientRect().height,
            });
          }
          if (performance.now() - start < 260) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
      return { before, copies, samples, hidden: bar.hidden };
    });
    // The count title and its toggle fade out as copies over the restored
    // playlist title and icon actions; the header keeps its height.
    expect(frames.copies).toBe(2);
    expect(frames.samples.length).toBeGreaterThan(3);
    for (const sample of frames.samples) {
      // Shrinking about its centre: no slide toward the bottom of the screen.
      expect(Math.abs(sample.center - frames.before.center)).toBeLessThan(1);
      expect(sample.header).toBeCloseTo(frames.before.header, 0);
    }
    expect(frames.samples.at(-1)!.opacity).toBeLessThan(0.5);
    expect(frames.hidden).toBe(true);
    await expect(page.locator('.playlist-header-fade')).toHaveCount(0);
  });
});

test.describe('Playlist edit mode (touch)', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });

  async function touch(
    cdp: CDPSession,
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: Point[],
  ): Promise<void> {
    await cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((point, index) => ({
        ...point,
        id: index + 1,
        radiusX: 1,
        radiusY: 1,
        force: 1,
      })),
    });
  }

  /** Moves the contact(s) in steps, then rests before lifting like a finger. */
  async function swipe(
    page: Page,
    cdp: CDPSession,
    from: number,
    to: number,
    at: (y: number) => Point[],
  ): Promise<void> {
    await touch(cdp, 'touchStart', at(from));
    for (let step = 1; step <= 10; step += 1) {
      await touch(cdp, 'touchMove', at(from + ((to - from) * step) / 10));
    }
    // Synthetic contacts that lift while still moving read as a fling, and
    // Chromium then swallows the next tap as the fling's stop.
    await page.waitForTimeout(250);
    await touch(cdp, 'touchMove', at(to));
    await touch(cdp, 'touchEnd', []);
  }

  test('a tapped minus keeps no hover look on a phone', async ({ page }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, true);
    const primary = await cssColor(page, 'var(--primary)');
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    const minusColor = () => checks.nth(1).evaluate((button) => getComputedStyle(button).color);
    const resting = await minusColor();
    expect(resting).not.toBe(primary);

    // The setup helpers click with a mouse; from here on only touch is used.
    const minus = await centerOf(checks.nth(1));
    await page.touchscreen.tap(minus.x, minus.y);
    expect(await pressedStates(page)).toEqual(selected([1]));
    await page.touchscreen.tap(minus.x, minus.y);
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();
    expect(await hasHoverPointer(page)).toBe(false);
    // Chromium's touch emulation does not latch :hover after a tap (polled for
    // the full expect timeout, 2026-10-27), so this test cannot show the gate
    // overriding a latched hover. src/ui/__tests__/hover-pointer.test.ts holds
    // that property: a touch press clears the flag and isHovered() ignores a
    // latched :hover, and every :hover rule sits under the flag.
    await expect.poll(minusColor).toBe(resting);
    // Arriving tracks show every grip for 2s (the reorder hint); a tap never does.
    await expect.poll(() => rowLook(page, 1)).toMatchObject({ number: '1', grip: '0' });
  });

  test('a check-column swipe and a two-finger pan select ranges without scrolling', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await openFiveTrackPlaylist(page, true);
    const cdp = await page.context().newCDPSession(page);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    const scroller = page.locator('#tab-playlist .tab-body');
    const scrollTop = () => scroller.evaluate((element) => element.scrollTop);
    const currentBefore = await currentQueueItemId(page);

    // One finger along the check column.
    const start = await centerOf(checks.nth(0));
    const end = await centerOf(checks.nth(3));
    const scrollBefore = await scrollTop();
    await swipe(page, cdp, start.y, end.y, (y) => [{ x: start.x, y }]);
    expect(await pressedStates(page)).toEqual(selected([0, 1, 2, 3]));
    expect(await scrollTop()).toBe(scrollBefore);
    await expect(page.locator('.playlist-selection-bar')).toBeVisible();

    const cancel = await centerOf(page.locator('[data-selection-action="cancel"]'));
    await touch(cdp, 'touchStart', [cancel]);
    await touch(cdp, 'touchEnd', []);
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();

    // Two fingers on the row bodies, moving down together.
    const titles = page.locator('#playlist-ui .track-name');
    const from = await centerOf(titles.nth(1));
    const to = await centerOf(titles.nth(3));
    await swipe(page, cdp, from.y, to.y, (y) => [
      { x: from.x - 40, y },
      { x: from.x + 40, y },
    ]);
    expect(await pressedStates(page)).toEqual(selected([1, 2, 3]));
    expect(await scrollTop()).toBe(scrollBefore);
    await expect(page.locator('.playlist-selection-title')).toHaveText('3 selected');
    // Neither gesture played a row.
    expect(await currentQueueItemId(page)).toBe(currentBefore);

    await touch(cdp, 'touchStart', [cancel]);
    await touch(cdp, 'touchEnd', []);
    await expect(page.locator('.playlist-selection-bar')).toBeHidden();
  });
});

// The selection bar sits in flow after the last track and adds its own room
// to the scroll range: 16 px of margin and 70 px of bar.
const LONG_LIST = Array.from(
  { length: 14 },
  (_, index) => (['test01', 'test02', 'test03'] as const)[index % 3]!,
);

async function openLongPlaylistAtItsEnd(page: Page, phone: boolean): Promise<void> {
  await injectPeerServer(page);
  await setupHostAndStart(page);
  await uploadFixtures(page, LONG_LIST);
  await waitForPlaylistCount(page, LONG_LIST.length);
  await waitForViewTransitionEnd(page);
  if (phone) await navigateToTab(page, 'playlist');
  await page.waitForTimeout(800);
  await scrollPlaylistToItsEnd(page);
  await page.waitForTimeout(300);
}

/** A phone playlist of `count` tracks, at its top, with the second track selected. */
async function selectInPlaylistOf(page: Page, count: number): Promise<void> {
  await injectPeerServer(page);
  await setupHostAndStart(page);
  await uploadFixtures(page, LONG_LIST.slice(0, count));
  await waitForPlaylistCount(page, count);
  await waitForViewTransitionEnd(page);
  await navigateToTab(page, 'playlist');
  await page.waitForTimeout(800);
  const minus = await centerOf(page.locator('#playlist-ui .btn-playlist-select').nth(1));
  await page.touchscreen.tap(minus.x, minus.y);
  await expect(page.locator('.playlist-selection-bar')).toBeVisible();
}

/** Shows a one-line toast. */
async function showToastBesideBar(page: Page) {
  await page.evaluate(() => {
    const runtime = window as unknown as {
      __MUSIXQUARE_BUS__: { emit(type: string, ...args: unknown[]): void };
    };
    runtime.__MUSIXQUARE_BUS__.emit('ui:show-toast', 'Added 1 track');
  });
}

/**
 * Where the toast rests against the bar, read from its own bottom offset once
 * neither moves: the toast eases its offset and the bar slides in.
 */
async function toastBesideBar(page: Page) {
  await page.waitForFunction(() =>
    ['.toast', '.playlist-selection-bar'].every(
      (selector) => document.querySelector(selector)!.getAnimations().length === 0,
    ),
  );
  return page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>('.bottom-nav')!.getBoundingClientRect();
    const bar = document
      .querySelector<HTMLElement>('.playlist-selection-bar')!
      .getBoundingClientRect();
    const toast = document.querySelector<HTMLElement>('.toast')!;
    const bottom = Number.parseFloat(getComputedStyle(toast).bottom);
    const toastBottomEdge = window.innerHeight - bottom;
    return {
      bottom: Math.round(bottom),
      barAboveNav: Math.round(nav.top - bar.bottom),
      toastAboveBar: Math.round(bar.top - toastBottomEdge),
      toastBelowBar: Math.round(toastBottomEdge - toast.offsetHeight - bar.bottom),
    };
  });
}

async function scrollPlaylistToItsEnd(page: Page): Promise<void> {
  await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('#tab-playlist .tab-body')!;
    body.scrollTop = body.scrollHeight;
  });
}

interface RoomFrame {
  scrollTop: number;
  max: number;
  barHidden: boolean;
}

/** The body's scroll range each frame for `ms`, starting right after `act`. */
async function roomFrames(page: Page, act: () => Promise<void>, ms: number) {
  await page.evaluate((duration) => {
    const body = document.querySelector<HTMLElement>('#tab-playlist .tab-body')!;
    const bar = document.querySelector<HTMLElement>('.playlist-selection-bar')!;
    const frames: RoomFrame[] = [];
    (window as unknown as { __roomFrames: RoomFrame[] }).__roomFrames = frames;
    const start = performance.now();
    const step = () => {
      frames.push({
        scrollTop: body.scrollTop,
        max: body.scrollHeight - body.clientHeight,
        barHidden: Boolean(bar.hidden),
      });
      if (performance.now() - start < duration) requestAnimationFrame(step);
    };
    step();
  }, ms);
  await act();
  await page.waitForTimeout(ms + 100);
  return page.evaluate(() => (window as unknown as { __roomFrames: RoomFrame[] }).__roomFrames);
}

/** The last track's bottom and the resting bar's top, in viewport pixels. */
async function lastTrackAndBar(page: Page) {
  return page.evaluate(() => {
    const entries = document.querySelectorAll<HTMLElement>('#playlist-ui > .playlist-entry');
    const bar = document.querySelector<HTMLElement>('.playlist-selection-bar')!;
    return {
      lastBottom: entries[entries.length - 1]!.getBoundingClientRect().bottom,
      barTop: bar.hidden ? null : bar.getBoundingClientRect().top,
    };
  });
}

/** The frame where the room went, with the one before it. */
function roomGoing(frames: RoomFrame[]) {
  const index = frames.findIndex(
    (frame, at) => at > 0 && frame.barHidden && !frames[at - 1]!.barHidden,
  );
  expect(index).toBeGreaterThan(0);
  return { before: frames[index - 1]!, after: frames[index]! };
}

/** The list rose over several frames, into the room the bar takes. */
function expectRiseIntoRoom(frames: RoomFrame[], atEnd: number): void {
  const settled = frames.at(-1)!.scrollTop;
  expect(settled).toBeGreaterThan(atEnd + 40);
  expect(frames.some((frame) => frame.scrollTop > atEnd + 1 && frame.scrollTop < settled - 1)).toBe(
    true,
  );
}

test.describe('Selection bar room (phone)', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });

  test('selecting the last track brings it up above the bar, and Cancel closes the room without a jump', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openLongPlaylistAtItsEnd(page, true);
    const atEnd = await page.locator('#tab-playlist .tab-body').evaluate((body) => body.scrollTop);
    const minus = await centerOf(page.locator('#playlist-ui .btn-playlist-select').last());
    const arrival = await roomFrames(page, () => page.touchscreen.tap(minus.x, minus.y), 500);
    expectRiseIntoRoom(arrival, atEnd);
    const shown = await lastTrackAndBar(page);
    // The bar's own top margin apart, as at the end of the list.
    expect(shown.barTop! - shown.lastBottom).toBeGreaterThanOrEqual(15);

    // The user scrolls to the end of the room, then cancels.
    await scrollPlaylistToItsEnd(page);
    await page.waitForTimeout(200);
    const cancel = await centerOf(page.locator('[data-selection-action="cancel"]'));
    const leaving = await roomFrames(page, () => page.touchscreen.tap(cancel.x, cancel.y), 700);
    const { before, after } = roomGoing(leaving);
    // The list was already out of the room when it went: nothing was clamped.
    expect(before.scrollTop).toBeLessThanOrEqual(after.max + 1);
    expect(after.scrollTop).toBeCloseTo(atEnd, 0);
  });

  test('a toast keeps 16 px above the floating bar', async ({ page }) => {
    test.setTimeout(120_000);
    await openLongPlaylistAtItsEnd(page, true);
    // Back at the top, the bar floats at its sticky place above the nav.
    await page.locator('#tab-playlist .tab-body').evaluate((body) => {
      body.scrollTop = 0;
    });
    await page.waitForTimeout(200);
    const minus = await centerOf(page.locator('#playlist-ui .btn-playlist-select').nth(1));
    await page.touchscreen.tap(minus.x, minus.y);
    await expect(page.locator('.playlist-selection-bar')).toBeVisible();
    // The toast's resting bottom edge, from its own bottom offset, against the
    // bar's top edge. The offset eases in, so poll until it settles.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const nav = document.querySelector<HTMLElement>('.bottom-nav')!.getBoundingClientRect();
          const bar = document
            .querySelector<HTMLElement>('.playlist-selection-bar')!
            .getBoundingClientRect();
          const toast = document.querySelector<HTMLElement>('.toast')!;
          const toastEdge = window.innerHeight - Number.parseFloat(getComputedStyle(toast).bottom);
          return {
            barAboveNav: Math.round(nav.top - bar.bottom),
            toastAboveBar: Math.round(bar.top - toastEdge),
          };
        }),
      )
      .toEqual({ barAboveNav: 14, toastAboveBar: 16 });
  });

  test('on a short list a toast stays at its usual place while the bar is clear of it', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Six tracks: the bar ends 70 px above the toast's usual place.
    await selectInPlaylistOf(page, 6);
    await showToastBesideBar(page);
    await expect.poll(() => toastBesideBar(page).then(({ bottom }) => bottom)).toBe(110);
    expect((await toastBesideBar(page)).toastBelowBar).toBeGreaterThanOrEqual(16);
  });

  test('on a list just short of the screen a toast moves 16 px above the bar', async ({ page }) => {
    test.setTimeout(120_000);
    // Seven tracks: the bar ends 5 px above the toast's usual place.
    await selectInPlaylistOf(page, 7);
    await showToastBesideBar(page);
    await expect
      .poll(() => toastBesideBar(page).then(({ toastAboveBar }) => toastAboveBar))
      .toBe(16);
  });

  test('at the end of a long list a toast follows the bar up, 16 px apart', async ({ page }) => {
    test.setTimeout(120_000);
    await openLongPlaylistAtItsEnd(page, true);
    const minus = await centerOf(page.locator('#playlist-ui .btn-playlist-select').nth(1));
    await page.touchscreen.tap(minus.x, minus.y);
    await expect(page.locator('.playlist-selection-bar')).toBeVisible();
    await scrollPlaylistToItsEnd(page);
    await showToastBesideBar(page);
    // At the end the bar rests on the list's own end, 24 px above the nav.
    await expect
      .poll(() =>
        toastBesideBar(page).then(({ barAboveNav, toastAboveBar }) => ({
          barAboveNav,
          toastAboveBar,
        })),
      )
      .toEqual({ barAboveNav: 24, toastAboveBar: 16 });
  });

  test('Delete at the end of the room closes it as the survivors close up, without a jump', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openLongPlaylistAtItsEnd(page, true);
    const checks = page.locator('#playlist-ui .btn-playlist-select');
    for (const index of [LONG_LIST.length - 2, LONG_LIST.length - 1]) {
      const point = await centerOf(checks.nth(index));
      await page.touchscreen.tap(point.x, point.y);
      await page.waitForTimeout(400);
    }
    await scrollPlaylistToItsEnd(page);
    await page.waitForTimeout(200);
    const remove = await centerOf(page.locator('[data-selection-action="delete"]'));
    const frames = await roomFrames(page, () => page.touchscreen.tap(remove.x, remove.y), 900);
    const { before, after } = roomGoing(frames);
    expect(before.scrollTop).toBeLessThanOrEqual(after.max + 1);
    // Both tracks are gone, and the survivors end where the list ends.
    await expect(page.locator('#playlist-ui > .playlist-entry')).toHaveCount(LONG_LIST.length - 2);
    const end = await page.locator('#tab-playlist .tab-body').evaluate((body) => ({
      scrollTop: body.scrollTop,
      max: body.scrollHeight - body.clientHeight,
    }));
    expect(end.scrollTop).toBeCloseTo(end.max, 0);
  });
});

test.describe('Selection bar room (wide desktop)', () => {
  // At 2560 by 1280 or more the dashboard renders the body 1.2 times larger:
  // rects grow with it, while scroll positions and sizes stay in its CSS pixels.
  test.use({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });

  test('on the scaled dashboard the last track rises above the bar and Cancel closes the room without a jump', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openLongPlaylistAtItsEnd(page, false);
    const scale = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--desktop-ui-scale')),
    );
    expect(scale).toBe(1.2);
    const atEnd = await page.locator('#tab-playlist .tab-body').evaluate((body) => body.scrollTop);
    const minus = await centerOf(page.locator('#playlist-ui .btn-playlist-select').last());
    const arrival = await roomFrames(page, () => page.mouse.click(minus.x, minus.y), 500);
    expectRiseIntoRoom(arrival, atEnd);
    const shown = await lastTrackAndBar(page);
    expect(shown.barTop! - shown.lastBottom).toBeGreaterThanOrEqual(15 * scale);

    await scrollPlaylistToItsEnd(page);
    await page.waitForTimeout(200);
    const cancel = await centerOf(page.locator('[data-selection-action="cancel"]'));
    const leaving = await roomFrames(page, () => page.mouse.click(cancel.x, cancel.y), 700);
    const { before, after } = roomGoing(leaving);
    expect(before.scrollTop).toBeLessThanOrEqual(after.max + 1);
    expect(after.scrollTop).toBeCloseTo(atEnd, 0);
  });
});
