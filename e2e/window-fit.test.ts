/**
 * A window on a small screen (owner decisions 2026-12-30). It stays the same
 * card for as long as the screen has room for all of it, 12px from the top and
 * bottom. On a lower screen it goes to the edges: a rectangle whose buttons
 * reach the bottom and both sides without a gap. From there on the spaces
 * inside it and its buttons give up height together, and only what is missing,
 * so nothing jumps while a browser window gets lower. Its text scrolls only
 * once they are at their smallest. A narrow screen gives a window its two
 * sides.
 *
 * src/ui/dialog-fit.ts shapes the windows of the app. The ones that stand alone
 * (404, maintenance, a failed start) have no such script and do it in CSS.
 */
import { expect, test, type Page } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { navigateToTab } from './helpers/wait.ts';

const TALLEST_SCREEN = 640;
const LOWEST_SCREEN = 144;
const STEP = 16;
/** The room a card leaves above and below itself on a low screen. */
const EDGES = 2 * 12;
/** The parts' sizes, and what they are at the smallest. */
const PILL = { full: 56, smallest: 44 };
const CARD = { width: 380, sideRoom: 24, end: 30, side: 32, radius: 32 };

interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Size extends Edges {
  screen: { width: number; height: number };
  radius: number;
  /** From the top of the window to its title's text box. */
  title: number;
  pills: (Edges & { radius: number; cut: boolean })[];
  /** A line under the buttons of a card. */
  line: Edges | null;
  /** What the window's text hides, 0 while all of it shows. */
  hiddenText: number;
}

interface Parts {
  box: string;
  title: string;
  /** What scrolls when the window is at its smallest. */
  text: string;
  pills: string;
  line?: string;
}

const LEAVE: Parts = {
  box: '#dialog-overlay .dialog',
  title: '#dialog-title',
  text: '#dialog-message',
  pills: '#dialog-overlay .adaptive-action-group > button:not([hidden])',
};
const LANGUAGE: Parts = {
  box: '#language-dialog-overlay .dialog',
  title: '#language-dialog-title',
  text: '#language-list',
  pills: '#btn-language-dialog-done',
  line: '#language-dialog-overlay .language-translate-link',
};
const NOTICE: Parts = {
  box: '.notice',
  title: '.notice-title',
  text: '.notice',
  pills: '.notice-action',
};

/** The window on a screen of this size, once it stands still there. */
async function sizeOn(page: Page, width: number, height: number, parts: Parts): Promise<Size> {
  await page.setViewportSize({ width, height });
  return page.evaluate(
    async ({ width, height, parts }) => {
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      while (innerWidth !== width || innerHeight !== height) await frame();
      // One for the resize report, one for a report the window gave itself.
      for (let count = 0; count < 3; count += 1) await frame();
      const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
      const edges = (element: Element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      const radius = (element: Element) =>
        Number.parseFloat(getComputedStyle(element).borderTopLeftRadius);
      const [box, text] = [find(parts.box), find(parts.text)];
      return {
        screen: { width, height },
        ...edges(box),
        radius: radius(box),
        title: edges(find(parts.title)).top - edges(box).top,
        pills: [...document.querySelectorAll<HTMLElement>(parts.pills)].map((pill) => ({
          ...edges(pill),
          radius: radius(pill),
          cut: pill.scrollWidth > pill.clientWidth + 1 || pill.scrollHeight > pill.clientHeight + 1,
        })),
        line: parts.line ? edges(find(parts.line)) : null,
        hiddenText: text.scrollHeight - text.clientHeight,
      };
    },
    { width, height, parts },
  );
}

const near = (actual: number, wanted: number, what: string, by = 0.75) =>
  expect(Math.abs(actual - wanted), `${what}: ${actual}, not ${wanted}`).toBeLessThanOrEqual(by);

/** The rows of the window's buttons from the top down, each from left to right. */
function rowsOf({ pills }: Size): Size['pills'][] {
  const rows: Size['pills'][] = [];
  for (const pill of [...pills].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0]!.top - pill.top) < 1) row.push(pill);
    else rows.push([pill]);
  }
  return rows;
}

const heightOf = ({ top, bottom }: Edges) => bottom - top;

function expectCard(size: Size, at: string): void {
  const { screen, line } = size;
  near(size.right - size.left, Math.min(CARD.width, screen.width - 2 * CARD.sideRoom), at);
  near(size.radius, CARD.radius, `${at}, corners`);
  near(size.top + size.bottom, screen.height, `${at}, centred`, 1);
  expect(size.top, `${at}, room above`).toBeGreaterThanOrEqual(EDGES / 2 - 0.5);
  if (line) expect(heightOf(line), `${at}, visible line`).toBeGreaterThan(0);
  const last = line ?? size.pills.reduce((a, b) => (a.bottom > b.bottom ? a : b));
  near(size.bottom - last.bottom, CARD.end, `${at}, space below`);
  for (const pill of size.pills) {
    near(heightOf(pill), PILL.full, `${at}, full button`);
    expect(pill.radius, `${at}, pill`).toBeGreaterThan(PILL.full / 2);
    expect(pill.left - size.left, at).toBeGreaterThanOrEqual(CARD.side - 1);
    expect(size.right - pill.right, at).toBeGreaterThanOrEqual(CARD.side - 1);
  }
}

/** A rectangle whose buttons are attached to its bottom, its sides and each other. */
function expectRectangle(size: Size, at: string, sides: { across: boolean; down: boolean }): void {
  const { screen, line } = size;
  if (sides.down) {
    near(size.top, 0, `${at}, top`);
    near(size.bottom, screen.height, `${at}, bottom`);
  } else {
    near(size.top + size.bottom, screen.height, `${at}, centred`, 1);
  }
  const width = sides.across ? screen.width : Math.min(CARD.width, screen.width - 48);
  near(size.right - size.left, width, `${at}, width`);
  near(size.left + size.right, screen.width, `${at}, centred across`, 1);
  expect(size.radius, `${at}, corners`).toBe(0);
  const rows = rowsOf(size);
  near(rows.at(-1)![0]!.bottom, size.bottom, `${at}, nothing under the buttons`);
  rows.forEach((row, index) => {
    near(row[0]!.left, size.left, `${at}, left edge`);
    near(row.at(-1)!.right, size.right, `${at}, right edge`);
    if (index > 0) near(row[0]!.top, rows[index - 1]![0]!.bottom, `${at}, rows`);
    row.reduce((before, pill) => {
      near(pill.left, before.right, `${at}, buttons`);
      return pill;
    });
    for (const pill of row) {
      expect(pill.radius, `${at}, corners of a button`).toBe(0);
      expect(pill.cut, `${at}, whole label`).toBe(false);
      expect(heightOf(pill), at).toBeGreaterThanOrEqual(PILL.smallest - 0.5);
    }
  });
  if (line) {
    expect(heightOf(line), `${at}, visible line`).toBeGreaterThan(0);
    expect(line.bottom, `${at}, line over the buttons`).toBeLessThan(rows[0]![0]!.top);
  }
}

/** From a high screen to a low one: the card, the rectangle, its smallest. */
async function expectEvenFit(page: Page, parts: Parts, cardHeight?: number): Promise<Size[]> {
  const all: Size[] = [];
  for (let height = TALLEST_SCREEN; height >= LOWEST_SCREEN; height -= STEP) {
    all.push(await sizeOn(page, 844, height, parts));
  }
  const full = all[0]!;
  const wanted = cardHeight ?? heightOf(full);
  expect(wanted, 'the first screen has room for all of it').toBeLessThan(TALLEST_SCREEN - EDGES);
  let shapes = '';
  for (const [index, size] of all.entries()) {
    const at = `on a screen ${size.screen.height}px high`;
    const isCard = size.radius > 0;
    shapes += isCard ? 'c' : 'r';
    if (isCard) {
      expectCard(size, at);
      near(heightOf(size), heightOf(full), `${at}, full height`);
    } else {
      expect(wanted, `${at}, no room for the card`).toBeGreaterThan(size.screen.height - EDGES - 2);
      expectRectangle(size, at, { across: false, down: true });
    }
    const pill = heightOf(size.pills[0]!);
    if (size.hiddenText > full.hiddenText + 1) {
      near(pill, PILL.smallest, `${at}, before its text scrolls`);
    }
    const before = all[index - 1];
    if (!before) continue;
    const last = heightOf(before.pills[0]!);
    expect(pill, `${at}, never larger again`).toBeLessThanOrEqual(last + 0.1);
    expect(size.title, `${at}, title`).toBeLessThanOrEqual(before.title + 0.1);
  }
  expect(shapes).toMatch(/^c+r+$/u);
  near(heightOf(all.at(-1)!.pills[0]!), PILL.smallest, 'smallest button');
  return all;
}

/** What the page reports as an error, such as a ResizeObserver loop. */
async function collectErrors(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const errors: string[] = [];
    (window as unknown as { __errors: string[] }).__errors = errors;
    addEventListener('error', (event) => {
      if (event.message) errors.push(event.message);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __errors: string[] }).__errors);
}

async function openApp(page: Page, language: string): Promise<void> {
  await page.addInitScript((lang) => localStorage.setItem('musixquare-lang', lang), language);
  await injectPeerServer(page);
  await page.goto('/');
  await waitForBootstrapReady(page);
}

async function openLeaveQuestion(page: Page, language = 'ko'): Promise<void> {
  await openApp(page, language);
  // No room: WebKit has no WebRTC here.
  await page.evaluate(() => {
    (
      window as unknown as { __MUSIXQUARE_SET_STATE__: (path: string, value: unknown) => void }
    ).__MUSIXQUARE_SET_STATE__('network.appRole', 'host');
    document.getElementById('setup-overlay')!.classList.remove('active');
  });
  await navigateToTab(page, 'connect');
  const overlay = page.locator('#dialog-overlay');
  const isShown = () => overlay.evaluate((element) => element.classList.contains('show'));
  // The role starts to load what answers this button. A press before that does
  // nothing, so press until it does.
  await expect(async () => {
    if (!(await isShown())) {
      await page.locator('.leave-session-btn:visible').first().click({ timeout: 2_000 });
    }
    await expect(overlay).toHaveClass(/show/, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await entranceOver(page, LEAVE);
}

/** Its entrance moves the window until it is over. */
async function entranceOver(page: Page, { box }: Parts): Promise<void> {
  await page.locator(box).evaluate(async (panel) => {
    await Promise.allSettled(panel.getAnimations().map((motion) => motion.finished));
  });
}

test.describe('a window on a small screen', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 844, height: TALLEST_SCREEN });
    // Without motion every screen shows at once where a window ends up.
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('the question before leaving a room keeps its size, then fills the height', async ({
    page,
  }) => {
    const errors = await collectErrors(page);
    await openLeaveQuestion(page);
    const all = await expectEvenFit(page, LEAVE);
    // Its two attached buttons are one half each.
    const low = all.at(-1)!;
    expect(rowsOf(low)).toHaveLength(1);
    for (const pill of low.pills) near(pill.right - pill.left, CARD.width / 2, 'half');
    expect(await errors()).toEqual([]);
  });

  test('buttons below each other on the card stay so at the edges', async ({ page }) => {
    await openLeaveQuestion(page);
    // Too long for one line of the card, and short enough for one at the edges.
    await page.locator(LEAVE.pills).evaluateAll((pills) => {
      pills.forEach((pill, index) => {
        pill.textContent = ['남아서 계속 듣기', '방을 닫고 나가기'][index]!;
      });
    });
    for (const size of await expectEvenFit(page, LEAVE)) {
      expect(rowsOf(size), `on a screen ${size.screen.height}px high`).toHaveLength(2);
    }
    // On the way one of them would jump beside the other where both have room.
    const free = await page.locator('#dialog-overlay .adaptive-action-group').evaluate((row) => {
      row.classList.remove('is-stacked');
      const pills = [...row.querySelectorAll<HTMLElement>('button:not([hidden])')];
      return new Set(pills.map((pill) => pill.offsetTop)).size;
    });
    expect(free).toBe(1);
  });

  for (const language of ['ko', 'ar']) {
    test(`a narrow screen gives a window both sides (${language})`, async ({ page }) => {
      await openLeaveQuestion(page, language);
      expectCard(await sizeOn(page, 360, 640, LEAVE), '360px wide');
      expectRectangle(await sizeOn(page, 359, 640, LEAVE), '359px wide', {
        across: true,
        down: false,
      });
      const small = await sizeOn(page, 320, 480, LEAVE);
      expectRectangle(small, '320px wide', { across: true, down: false });
      near(heightOf(small.pills[0]!), PILL.full, 'a full button');
      // A phone's window that fills the height leaves no strips beside it.
      expectRectangle(await sizeOn(page, 390, 240, LEAVE), 'a low phone', {
        across: true,
        down: true,
      });
      expectRectangle(await sizeOn(page, 481, 240, LEAVE), 'a wider screen', {
        across: false,
        down: true,
      });
    });
  }

  test('an open window glides to the edges and back', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const errors = await collectErrors(page);
    await openLeaveQuestion(page);
    // The way as the page paints it: how far the edges are, and what it shows.
    const record = async (height: number, end: number) => {
      await page.evaluate(
        ({ parts, end }) => {
          const overlay = document.querySelector<HTMLElement>('#dialog-overlay')!;
          const seen: { dock: number; top: number; gap: number; radius: number }[] = [];
          const done = new Promise((resolve) => {
            const look = () => {
              const panel = document.querySelector(parts.box)!;
              const pills = [...document.querySelectorAll(parts.pills)].map((pill) =>
                pill.getBoundingClientRect(),
              );
              const dock = Number(overlay.style.getPropertyValue('--dialog-dock-y'));
              seen.push({
                dock,
                top: panel.getBoundingClientRect().top,
                gap:
                  Math.max(pills[0]!.left, pills[1]!.left) -
                  Math.min(pills[0]!.right, pills[1]!.right),
                radius: Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius),
              });
              if (dock === end && seen.some((one) => one.dock !== end)) resolve(seen);
              else requestAnimationFrame(look);
            };
            requestAnimationFrame(look);
          });
          (window as unknown as { __way: Promise<unknown> }).__way = done;
        },
        { parts: LEAVE, end },
      );
      await page.setViewportSize({ width: 844, height });
      return page.evaluate(
        () =>
          (window as unknown as { __way: Promise<unknown> }).__way as Promise<
            { dock: number; top: number; gap: number; radius: number }[]
          >,
      );
    };
    const there = await record(220, 1);
    const back = await record(TALLEST_SCREEN, 0);
    for (const [way, sign] of [
      [there, 1],
      [back, -1],
    ] as const) {
      // A slow machine paints few steps of it, but some.
      expect(way.filter(({ dock }) => dock > 0 && dock < 1).length).toBeGreaterThan(0);
      way.reduce((before, after) => {
        // Everything moves one way, together.
        expect(sign * (after.dock - before.dock)).toBeGreaterThanOrEqual(0);
        return after;
      });
      for (const { dock, gap, radius } of way) {
        near(radius, CARD.radius * (1 - dock), 'corners', 0.1);
        near(gap, 10 * (1 - dock), 'space between the buttons', 0.6);
      }
    }
    expectRectangle(
      await sizeOn(page, 844, 220, LEAVE).then(async () => {
        await expect
          .poll(() =>
            page
              .locator('#dialog-overlay')
              .evaluate((overlay: HTMLElement) =>
                overlay.style.getPropertyValue('--dialog-dock-y'),
              ),
          )
          .toBe('1');
        return sizeOn(page, 844, 220, LEAVE);
      }),
      'after the way',
      { across: false, down: true },
    );
    expect(await errors()).toEqual([]);
  });

  test('a phone turned upright has the button rows of its own card on the whole way', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openLeaveQuestion(page);
    // Both fit in one row on the card of a wide screen, not on a phone's.
    await page.locator(LEAVE.pills).evaluateAll((pills) => {
      pills.forEach((pill, index) => {
        pill.textContent = ['계속 듣고 있기', '방에서 나가기'][index]!;
      });
    });
    expect(rowsOf(await sizeOn(page, 844, TALLEST_SCREEN, LEAVE))).toHaveLength(1);
    await page.setViewportSize({ width: 844, height: 220 });
    const dock = () =>
      page
        .locator('#dialog-overlay')
        .evaluate((overlay: HTMLElement) => overlay.style.getPropertyValue('--dialog-dock-y'));
    await expect.poll(dock).toBe('1');
    expect(rowsOf(await sizeOn(page, 844, 220, LEAVE))).toHaveLength(1);
    await page.evaluate((pills) => {
      const overlay = document.querySelector<HTMLElement>('#dialog-overlay')!;
      const seen: number[] = [];
      (window as unknown as { __way: Promise<number[]> }).__way = new Promise((resolve) => {
        const look = () => {
          const left = Number(overlay.style.getPropertyValue('--dialog-dock-y'));
          const tops = [...document.querySelectorAll<HTMLElement>(pills)].map(
            (pill) => pill.offsetTop,
          );
          if (left < 1) seen.push(new Set(tops).size);
          if (left === 0) resolve(seen);
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
    }, LEAVE.pills);
    await page.setViewportSize({ width: 390, height: 844 });
    const rows = await page.evaluate(
      () => (window as unknown as { __way: Promise<number[]> }).__way,
    );
    expect(rows.length).toBeGreaterThan(1);
    expect([...new Set(rows)]).toEqual([2]);
  });

  test('the language window keeps its list until its buttons are at their smallest', async ({
    page,
  }) => {
    const errors = await collectErrors(page);
    await openApp(page, 'ko');
    await page.locator('[data-setup-language-trigger]:visible').first().click();
    await expect(page.locator('#language-dialog-overlay')).toHaveClass(/show/);
    await entranceOver(page, LANGUAGE);
    const all = await expectEvenFit(page, LANGUAGE);
    // The list always scrolls: it keeps its height while the rest can give any.
    for (const size of all) {
      if (heightOf(size.pills[0]!) > PILL.smallest + 0.1) {
        expect(size.hiddenText, `${size.screen.height}`).toBeLessThanOrEqual(
          all[0]!.hiddenText + 1,
        );
      }
    }
    expect(await errors()).toEqual([]);
  });

  test("a phone's home bar gets the colour of the buttons, not their labels", async ({
    page,
    browserName,
  }) => {
    await openLeaveQuestion(page);
    const devtools =
      browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined;
    const setInsets = async (insets: Record<'top' | 'right' | 'bottom' | 'left', number>) => {
      if (devtools) return devtools.send('Emulation.setSafeAreaInsetsOverride', { insets });
      // WebKit has no such command: the lengths that the sheets read from them.
      return page.evaluate((insets) => {
        const { style } = document.documentElement;
        for (const [side, length] of Object.entries(insets)) {
          style.setProperty(`--safe-${side}`, `${length}px`);
        }
      }, insets);
    };
    const insets = { top: 0, right: 47, bottom: 21, left: 47 };
    await setInsets(insets);
    const size = await sizeOn(page, 844, 230, LEAVE);
    expectRectangle(size, 'over a home bar', { across: false, down: true });
    const [label] = await page.locator('#btn-dialog-ok').evaluateAll((buttons) =>
      buttons.map((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const { top, bottom } = range.getBoundingClientRect();
        return { top, bottom };
      }),
    );
    const pill = size.pills[0]!;
    // The label stands in the middle of the button's part over the bar.
    near(
      (label!.top + label!.bottom) / 2,
      (pill.top + size.bottom - insets.bottom) / 2,
      'label',
      1,
    );
    // A window at both sides of a phone keeps its words clear of a notch on top.
    await setInsets({ top: 47, right: 0, bottom: 34, left: 0 });
    const upright = await sizeOn(page, 390, 300, LEAVE);
    expectRectangle(upright, 'under a notch', { across: true, down: true });
    expect(upright.title).toBeGreaterThanOrEqual(47 + 12);
  });

  for (const forcedColors of ['none', 'active'] as const) {
    test(`the keyboard ring stays inside an attached button (forced colours: ${forcedColors})`, async ({
      page,
    }) => {
      await page.emulateMedia({ forcedColors, reducedMotion: 'reduce' });
      await openApp(page, 'ko');
      await page.locator('[data-setup-language-trigger]:visible').first().click();
      await expect(page.locator('#language-dialog-overlay')).toHaveClass(/show/);
      const { left, right, radius } = await sizeOn(page, 340, 640, LANGUAGE);
      expect({ left, right, radius }).toEqual({ left: 0, right: 340, radius: 0 });
      const done = page.locator(LANGUAGE.pills);
      await done.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(done).toBeFocused();
      const ring = await done.evaluate((button) => {
        const { outlineStyle, outlineWidth, outlineOffset, outlineColor, backgroundColor } =
          getComputedStyle(button);
        const reach = Number.parseFloat(outlineWidth) + Number.parseFloat(outlineOffset);
        return { outlineStyle, reach, visible: outlineColor !== backgroundColor };
      });
      expect(ring).toMatchObject({ outlineStyle: 'solid', visible: true });
      // Outside the button the window and the screen would cut it off.
      expect(ring.reach).toBeLessThan(0);
    });
  }

  test('a pressed attached button leaves no gap', async ({ page }) => {
    await openLeaveQuestion(page);
    const pressed = async (width: number, height: number) => {
      const size = await sizeOn(page, width, height, LEAVE);
      const seen: number[] = [];
      for (const pill of size.pills) {
        await page.mouse.move((pill.left + pill.right) / 2, (pill.top + pill.bottom) / 2);
        await page.mouse.down();
        // Its press takes 0.2 s.
        await page.waitForTimeout(300);
        const held = await sizeOn(page, width, height, LEAVE);
        const now = held.pills.find(
          (one) => Math.abs(one.left + one.right - pill.left - pill.right) < 2,
        )!;
        seen.push(now.right - now.left - (pill.right - pill.left));
        await page.mouse.move(width / 2, 4);
        await page.mouse.up();
      }
      return seen;
    };
    // The pills of a card answer a press by getting a little smaller.
    for (const change of await pressed(390, 640)) expect(change).toBeLessThan(-1);
    expect(await pressed(340, 640)).toEqual([0, 0]);
    expect(await pressed(844, 220)).toEqual([0, 0]);
  });

  test('a window outside the app does the same without a script', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? '').origin;
    // In Korean the text keeps its two lines; the English one takes three.
    await page.route(`${origin}/ko/no-such-page`, async (route) => {
      const response = await route.fetch({ url: `${origin}/404.html` });
      await route.fulfill({ response, status: 404 });
    });
    await page.goto('/ko/no-such-page');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(page.locator('.notice-action')).toBeVisible();
    // It goes to the edges where one line of text would not fit any more, and
    // gives up its spaces before that where its text has more lines.
    expectCard(await sizeOn(page, 844, 640, NOTICE), 'a high screen');
    expectCard(await sizeOn(page, 360, 640, NOTICE), 'a phone');
    expectRectangle(await sizeOn(page, 359, 640, NOTICE), 'a narrow phone', {
      across: true,
      down: false,
    });
    let last = Number.POSITIVE_INFINITY;
    for (let height = 224; height >= 160; height -= STEP) {
      const size = await sizeOn(page, 844, height, NOTICE);
      expectRectangle(size, `${height}px high`, { across: false, down: true });
      expect(heightOf(size.pills[0]!)).toBeLessThanOrEqual(last + 0.1);
      last = heightOf(size.pills[0]!);
    }
    near(last, PILL.smallest, 'smallest button', 2);
  });
});
