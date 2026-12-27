import { expect, test, type Locator, type Page } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { useAnonymousAccountSession } from './helpers/context-factory.ts';
import { injectPeerServer } from './helpers/peer-server.ts';

/**
 * The phone setup scroll area (owner decision 2026-11-04). Under 720px the
 * visible step area, which is the element that scrolls, and the actions bar
 * under it span the screen, and the side spacing sits inside them: 56px in
 * the step area and 84px in the actions bar, where the card's and the view's
 * 28px insets used to put the content. A contained step area's scrollbar is
 * drawn at the right edge of .setup-mobile-view (src/ui/custom-scrollbar.ts),
 * so it sits at the screen edge, its bar 2px in, and a scroll that starts in
 * a side margin lands on the step area. No box inside the step areas or the
 * actions bar moves. Under 360px the actions bar may stay 28px clear of both
 * screen edges and takes that room only for a label that needs it. From 720px
 * the two-column panel keeps its own 28px.
 */

type Step = 'welcome' | 'join' | 'host';

const STEP_AREAS: Readonly<Record<Step, string>> = {
  welcome: '#setup-welcome-area',
  join: '#setup-join-area',
  host: '#setup-code-area',
};

// Windows under 720px wide so short that every step overflows and draws its
// bar, upright and sideways. The steps give up their empty space and QR size
// first, so real phones mostly fit without scrolling.
const PHONE_VIEWPORTS = [
  { width: 320, height: 330 },
  { width: 667, height: 240 },
] as const;
// Small phones, for the checks that need no overflow.
const SMALL_PHONE_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 390, height: 600 },
  { width: 320, height: 568 },
  { width: 667, height: 375 },
] as const;
// The two-column layout from 720px: a phone held sideways and a tablet.
const PANEL_VIEWPORTS = [
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
] as const;

const AREA_INSET = 56;
const ACTIONS_INSET = 84;
/** What the actions bar leaves free at each side under 360px for short labels. */
const actionsGap = (width: number): number => (width < 360 ? 28 : 0);
const PANEL_INSET = 28;
/** A contained track is 8px wide at right: 0; its bar sits inside a 2px border. */
const TRACK_WIDTH = 8;
const BAR_INSET = 2;
/** How far from each screen edge the side margins are probed, clear of the track. */
const MARGIN_PROBE = 20;

/**
 * The phone insets before this change, put back for a moment to compare
 * every box: the card's and the view's 28px each, none on the step areas,
 * the actions bar's own 28px. That bar always filled its view, as the shorter
 * one under 360px must look to do.
 */
const EARLIER_PHONE_INSETS = `
  #setup-overlay .setup-card.full-screen,
  #setup-overlay .setup-mobile-view {
    padding-left: 28px !important;
    padding-right: 28px !important;
  }
  #setup-overlay .setup-mobile-view > div:not(.ob-actions):not(.cscroll-track) {
    padding-left: 0 !important;
    padding-right: 0 !important;
  }
  #setup-overlay .setup-mobile-view > .ob-actions {
    min-width: 100% !important;
    padding-left: 28px !important;
    padding-right: 28px !important;
  }
`;

interface Edges {
  left: number;
  right: number;
  paddingLeft: number;
  paddingRight: number;
}

interface SetupLayout {
  width: number;
  card: Edges;
  view: Edges;
  area: Edges;
  actions: Edges;
  /** The outer edges of the visible action buttons together. */
  buttons: { left: number; right: number };
  scrolls: { area: boolean; view: boolean };
  /** The distinct right edges and widths of the view's scrollbar tracks. */
  tracks: { rights: number[]; widths: number[] };
  /** The right edge of the drawn bar's paint, when the step area overflows. */
  barRight: number | null;
  /** Whether a point in the left and in the right side margin hits the step area. */
  marginHits: boolean[];
  /** The boxes inside the step areas and the actions bar that the earlier insets move. */
  moved: string[] | null;
}

interface ReadOptions {
  earlierInsets: string | null;
  marginProbe: number;
}

type TransitionWindow = Window & { __SETUP_SCROLL_EDGE_TRANSITIONS__?: Set<Promise<void>> };

function readSetupLayout(area: Element, { earlierInsets, marginProbe }: ReadOptions): SetupLayout {
  const round = (value: number): number => Math.round(value * 100) / 100;
  const px = (value: string): number => Number.parseFloat(value) || 0;
  const edges = (element: Element): Edges => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      left: round(rect.left),
      right: round(rect.right),
      paddingLeft: round(px(style.paddingLeft)),
      paddingRight: round(px(style.paddingRight)),
    };
  };
  const view = area.parentElement!;
  const card = view.parentElement!;
  const actions = view.querySelector(':scope > .ob-actions')!;
  const width = document.documentElement.clientWidth;

  const buttons = [...actions.querySelectorAll('button')]
    .filter((button) => button.getClientRects().length > 0)
    .map((button) => button.getBoundingClientRect());
  const tracks = [...view.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.classList.contains('cscroll-track'),
  );
  const bar = tracks
    .find((track) => px(track.style.height) > 0)
    ?.querySelector('.cscroll-thumb-visual');

  const areaRect = area.getBoundingClientRect();
  const middle = areaRect.top + areaRect.height / 2;
  const marginHits = [marginProbe, width - marginProbe].map((x) => {
    const hit = document.elementFromPoint(x, middle);
    return hit !== null && area.contains(hit);
  });

  let moved: string[] | null = null;
  if (earlierInsets !== null) {
    const boxes = [...view.querySelectorAll(':scope > div:not(.cscroll-track) *')];
    const read = () => boxes.map((box) => box.getBoundingClientRect());
    const label = (element: Element): string =>
      element.id
        ? `#${element.id}`
        : [element.tagName.toLowerCase(), ...element.classList].join('.');
    // Transitions off, so both reads see settled boxes and nothing animates back.
    const still = document.createElement('style');
    still.textContent = '#setup-overlay, #setup-overlay * { transition: none !important; }';
    const earlier = document.createElement('style');
    earlier.textContent = earlierInsets;
    document.head.append(still);
    const now = read();
    document.head.append(earlier);
    const then = read();
    earlier.remove();
    view.getBoundingClientRect();
    still.remove();
    moved = boxes.flatMap((box, index) => {
      const a = now[index]!;
      const b = then[index]!;
      const shift = Math.max(
        Math.abs(a.left - b.left),
        Math.abs(a.top - b.top),
        Math.abs(a.width - b.width),
        Math.abs(a.height - b.height),
      );
      return shift > 0.01 ? [`${label(box)} ${round(shift)}px`] : [];
    });
  }

  return {
    width,
    card: edges(card),
    view: edges(view),
    area: edges(area),
    actions: edges(actions),
    buttons: {
      left: round(Math.min(...buttons.map((rect) => rect.left))),
      right: round(Math.max(...buttons.map((rect) => rect.right))),
    },
    scrolls: {
      area: area.scrollHeight > area.clientHeight + 1,
      view: view.scrollHeight > view.clientHeight + 1,
    },
    tracks: {
      rights: [...new Set(tracks.map((track) => round(track.getBoundingClientRect().right)))],
      widths: [...new Set(tracks.map((track) => round(track.getBoundingClientRect().width)))],
    },
    barRight: bar
      ? round(bar.getBoundingClientRect().right - px(getComputedStyle(bar).borderRightWidth))
      : null,
    marginHits,
    moved,
  };
}

async function openSetup(
  page: Page,
  viewport: { width: number; height: number },
  path = '/',
): Promise<void> {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    // Setup steps change inside a view transition (src/ui/dom.ts), and while
    // one runs a hit test reaches only the root. Observe each one without
    // skipping or changing it, so a check can wait for it to finish.
    const pending = new Set<Promise<void>>();
    (window as TransitionWindow).__SETUP_SCROLL_EDGE_TRANSITIONS__ = pending;
    if (!document.startViewTransition) return;
    const original = document.startViewTransition.bind(document);
    document.startViewTransition = (...args) => {
      const transition = original(...args);
      pending.add(transition.finished);
      void transition.finished.then(
        () => pending.delete(transition.finished),
        () => pending.delete(transition.finished),
      );
      return transition;
    };
  });
  await injectPeerServer(page);
  await useAnonymousAccountSession(page);
  // Browser Insights rejects preview origins in WebKit (setup-carousel-autoplay.test.ts).
  await page.route('https://static.cloudflareinsights.com/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto(path);
  await waitForBootstrapReady(page);
  await expect(page.locator('#btn-setup-host')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/** Waits for the view transitions started so far to finish. */
async function settleViewTransitions(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const pending = (window as TransitionWindow).__SETUP_SCROLL_EDGE_TRANSITIONS__;
    await Promise.all([...(pending ?? [])].map((finished) => finished.catch(() => {})));
  });
}

/** Opens a step from the start screen. */
async function enterStep(page: Page, step: Step): Promise<Locator> {
  if (step === 'join') await page.locator('#btn-setup-guest').click();
  if (step === 'host') await page.locator('#btn-setup-host').click();
  const area = page.locator(STEP_AREAS[step]);
  await expect(area).toBeVisible();
  if (step === 'join') {
    // While the player still loads the button says Please wait..., which is wider.
    await expect(page.locator('#btn-setup-confirm')).toBeEnabled({ timeout: 20_000 });
  }
  if (step === 'host') {
    // The room code and its QR give the step its final height.
    await expect(page.locator('#setup-code')).toHaveValue(/^\d{6}$/u, { timeout: 20_000 });
    await expect(page.locator('#setup-host-qr svg')).toBeVisible();
  }
  await settleViewTransitions(page);
  return area;
}

/** Goes back to the start screen from a step. */
async function leaveStep(page: Page, step: Step): Promise<void> {
  if (step === 'welcome') return;
  await page.locator('#btn-setup-back').click();
  await expect(page.locator(STEP_AREAS.welcome)).toBeVisible();
  await settleViewTransitions(page);
}

/** Waits until the step area overflows and its own contained track is laid out. */
async function waitForDrawnTrack(area: Locator): Promise<void> {
  await expect
    .poll(() =>
      area.evaluate((element) => {
        const drawn = [...element.parentElement!.children].filter(
          (child): child is HTMLElement =>
            child instanceof HTMLElement &&
            child.classList.contains('cscroll-track-contained') &&
            Number.parseFloat(child.style.height) > 0,
        );
        return (
          element.scrollHeight > element.clientHeight + 1 &&
          drawn.length === 1 &&
          Math.abs(Number.parseFloat(drawn[0]!.style.height) - element.clientHeight) < 1
        );
      }),
    )
    .toBe(true);
}

/** A mouse wheel in the left side margin scrolls the step area. */
async function expectMarginWheelScrolls(page: Page, area: Locator): Promise<void> {
  const box = await area.boundingBox();
  if (!box) throw new Error('The step area has no box');
  await area.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.mouse.move(MARGIN_PROBE, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => area.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await area.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.mouse.move(0, 0);
}

test.describe('phone setup scroll area', () => {
  for (const { width, height } of PHONE_VIEWPORTS) {
    test(`spans the step area and the actions across ${width}x${height}, the bar at the edge and every box in place`, async ({
      page,
      browserName,
    }) => {
      await openSetup(page, { width, height });
      // The WebKit lane opens no PeerJS room (component-cascade.test.ts), so
      // it checks the two steps that need none.
      const steps: Step[] =
        browserName === 'webkit' ? ['welcome', 'join'] : ['welcome', 'join', 'host'];
      for (const step of steps) {
        const area = await enterStep(page, step);
        await waitForDrawnTrack(area);
        const layout = await area.evaluate(readSetupLayout, {
          earlierInsets: EARLIER_PHONE_INSETS,
          marginProbe: MARGIN_PROBE,
        });
        expect(layout, `${step} at ${width}x${height}`).toEqual({
          width,
          card: { left: 0, right: width, paddingLeft: 0, paddingRight: 0 },
          view: { left: 0, right: width, paddingLeft: 0, paddingRight: 0 },
          area: { left: 0, right: width, paddingLeft: AREA_INSET, paddingRight: AREA_INSET },
          actions: {
            left: actionsGap(width),
            right: width - actionsGap(width),
            paddingLeft: ACTIONS_INSET - actionsGap(width),
            paddingRight: ACTIONS_INSET - actionsGap(width),
          },
          buttons: { left: ACTIONS_INSET, right: width - ACTIONS_INSET },
          scrolls: { area: true, view: false },
          tracks: { rights: [width], widths: [TRACK_WIDTH] },
          barRight: width - BAR_INSET,
          marginHits: [true, true],
          moved: [],
        });
        if (browserName === 'chromium') await expectMarginWheelScrolls(page, area);
        await leaveStep(page, step);
      }
    });
  }

  test('shows all six invite digits before and after dismissing the landscape keyboard', async ({
    page,
    browserName,
  }) => {
    await openSetup(page, { width: 874, height: 402 });
    // Desktop engines have no hardware inset. Supply the right inset observed on the phone.
    const root = page.locator('html');
    await root.evaluate((el) => el.style.setProperty('--safe-right', '62px'));
    const area = await enterStep(page, 'join');
    const input = area.locator('#setup-join-code');
    const clear = area.locator('button[aria-controls="setup-join-code"]');
    await expect(page.locator('#setup-overlay .setup-mobile-view')).toHaveCSS(
      'padding-right',
      '62px',
    );
    await expect(input).toHaveCSS('font-size', '32px');
    await input.focus();

    // Playwright has no OS keyboard. Deliver its visual-viewport resize to the app.
    const setVisualHeight = (height: number) =>
      page.evaluate((height) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, 'height', { configurable: true, value: height });
        viewport.dispatchEvent(new Event('resize'));
      }, height);
    await setVisualHeight(174);
    if (browserName === 'webkit') await expect(root).toHaveClass(/\bkeyboard-open\b/);
    await input.pressSequentially('123456');
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    // The last digit closes a phone's keyboard; tapping the field opens it again.
    if (browserName === 'webkit') {
      await expect(input).not.toBeFocused();
      await input.focus();
    }
    await expect(input).toBeFocused();
    await expect(clear).toBeVisible();
    await expect(clear).toHaveCSS('width', '44px');
    await expect(clear).toHaveCSS('height', '44px');

    const expectAllDigitsVisible = async (state: string) => {
      await expect(input).toHaveValue('123456');
      const scroll = await input.evaluate((el) => ({
        offset: el.scrollLeft,
        overflow: Math.max(0, el.scrollWidth - el.clientWidth),
      }));
      expect.soft(scroll, state).toEqual({ offset: 0, overflow: 0 });
      const textRight = await input.evaluate(
        (el) => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight),
      );
      const button = (await clear.boundingBox())!;
      expect(button.x, state + ': clear target covers digits').toBeGreaterThanOrEqual(textRight);
      expect(
        button.x + button.width,
        state + ': clear target outside safe area',
      ).toBeLessThanOrEqual(874 - 62);
    };
    await expectAllDigitsVisible('with the caret at the end');
    await setVisualHeight(402);
    await input.blur();
    await expect(root).not.toHaveClass(/\bkeyboard-open\b/);
    await expect(input).not.toBeFocused();
    await expectAllDigitsVisible('after blur');
    await clear.click();
    await expect(input).toHaveValue('');
  });

  for (const { width, height } of PANEL_VIEWPORTS) {
    test(`keeps the two-column panel's own 28px at ${width}x${height}`, async ({ page }) => {
      await openSetup(page, { width, height });
      for (const step of ['welcome', 'join'] as const) {
        const area = await enterStep(page, step);
        const layout = await area.evaluate(readSetupLayout, {
          earlierInsets: null,
          marginProbe: MARGIN_PROBE,
        });
        const panelLeft = layout.view.left;
        expect(layout, `${step} at ${width}x${height}`).toMatchObject({
          width,
          card: { paddingLeft: 0, paddingRight: 0 },
          view: { right: width, paddingLeft: 0, paddingRight: 0 },
          area: {
            left: panelLeft,
            right: width,
            paddingLeft: PANEL_INSET,
            paddingRight: PANEL_INSET,
          },
          actions: {
            left: panelLeft,
            right: width,
            paddingLeft: PANEL_INSET,
            paddingRight: PANEL_INSET,
          },
          buttons: { left: panelLeft + PANEL_INSET, right: width - PANEL_INSET },
          tracks: { rights: [width], widths: [TRACK_WIDTH] },
        });
        await leaveStep(page, step);
      }
    });
  }
});

/**
 * The phone start screen's language button (owner decision 2026-11-17): the
 * 44px button sits centred on the greeting title at the top of the welcome
 * area, its pill 7.6px above the title and its keyboard focus outline 11.6px,
 * while both scroll boxes there (.setup-mobile-view and the welcome area)
 * clipped at their top edge, so the top of the hover pill and the outline was
 * cut off and that strip of the button took no taps. Both clip edges sit 16px
 * higher, in the card's empty top padding, and the content keeps its place.
 */
test.describe('phone start screen language button', () => {
  for (const viewport of SMALL_PHONE_VIEWPORTS) {
    test(`shows the whole button and keeps the content in place at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await openSetup(page, viewport);
      await settleViewTransitions(page);
      const read = await page.evaluate(() => {
        const round = (value: number): number => Math.round(value * 100) / 100;
        const button = document.querySelector('#setup-welcome-header .setup-language-button')!;
        const heading = button.closest('h2')!;
        const area = document.getElementById('setup-welcome-area')!;
        const view = area.parentElement!;
        const card = view.parentElement!;
        const box = button.getBoundingClientRect();
        const cardBox = card.getBoundingClientRect();
        const cardStyle = getComputedStyle(card);
        const actions = view.querySelector(':scope > .ob-actions')!.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + 1);
        return {
          // How far above the button each clip edge sits (the outline needs 4px).
          areaClear: round(box.top - area.getBoundingClientRect().top),
          viewClear: round(box.top - view.getBoundingClientRect().top),
          topHitsButton: hit !== null && button.contains(hit),
          // The title starts where the card's padding ends, and the view still
          // reaches the card's bottom padding, with the actions at its end.
          titleTop: round(heading.getBoundingClientRect().top),
          cardContentTop: round(cardBox.top + Number.parseFloat(cardStyle.paddingTop)),
          viewBottom: round(view.getBoundingClientRect().bottom),
          cardContentBottom: round(cardBox.bottom - Number.parseFloat(cardStyle.paddingBottom)),
          actionsBottom: round(actions.bottom),
        };
      });
      const label = `${viewport.width}x${viewport.height}`;
      expect(read.areaClear, label).toBeGreaterThanOrEqual(4);
      expect(read.viewClear, label).toBeGreaterThanOrEqual(4);
      expect(read.topHitsButton, label).toBe(true);
      expect(read.titleTop, label).toBe(read.cardContentTop);
      expect(read.viewBottom, label).toBe(read.cardContentBottom);
      expect(read.actionsBottom, label).toBe(read.cardContentBottom);
    });
  }

  // Long translations need more height than small phones have there.
  for (const language of ['de', 'el', 'hu', 'ml', 'ru', 'ta']) {
    test(`shows the slides' text whole or not at all on small phones in ${language}`, async ({
      page,
    }) => {
      await openSetup(page, { width: 375, height: 667 }, `/${language}/`);
      for (const { width, height } of [
        { width: 375, height: 667 },
        // Measured again from the fitted slides.
        { width: 375, height: 668 },
        { width: 375, height: 553 },
        { width: 360, height: 560 },
        { width: 320, height: 568 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize({ width, height });
        // The slides are fitted in the frame that lays the new size out. A size
        // read too early there would show itself a few frames later.
        await page.evaluate(async () => {
          for (let frame = 0; frame < 6; frame++) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
        });
        await expect
          .poll(
            () =>
              page.evaluate(() => {
                const area = document.getElementById('setup-welcome-area')!;
                const { bottom } = area.getBoundingClientRect();
                const isCut = (element: Element | Range): boolean =>
                  Math.round(element.getBoundingClientRect().bottom - bottom) > 0;
                const isTextCut = [...area.querySelectorAll('.ob-desc')].some((text) => {
                  const range = document.createRange();
                  range.selectNodeContents(text);
                  return isCut(range);
                });
                const isLeftOut = area.classList.contains('has-no-text-room');
                const problems: string[] = [];
                if ([...area.querySelectorAll('.ob-title')].some(isCut)) problems.push('title cut');
                if (isTextCut && !isLeftOut) problems.push('text cut');
                // With this much height every language keeps its text and the dots.
                if (window.innerHeight >= 667 && isLeftOut) problems.push('text left out');
                if (window.innerHeight >= 667 && isCut(area.querySelector('.ob-dots')!))
                  problems.push('dots cut');
                // An ordinary phone shows the slides as they are.
                if (window.innerHeight >= 844 && area.matches('.is-wide, .is-tight'))
                  problems.push('fitted');
                return problems;
              }),
            `${width}x${height}`,
          )
          .toEqual([]);
      }
    });
  }

  // The app's fonts arrive after the slides were first fitted to the device's
  // own font, and WebKit does not announce them.
  for (const { language, width, height } of [
    { language: 'ru', width: 320, height: 568 },
    { language: 'te', width: 320, height: 568 },
    { language: 'de', width: 375, height: 553 },
    { language: 'ml', width: 375, height: 553 },
  ]) {
    test(`fits the slides to the app's own font on a first visit at ${width}x${height} in ${language}`, async ({
      page,
    }) => {
      await openSetup(page, { width, height }, `/${language}/`);
      await page.evaluate(() => document.fonts.ready);
      const readFit = () =>
        page.evaluate(async () => {
          for (let frame = 0; frame < 6; frame++) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          const { classList } = document.getElementById('setup-welcome-area')!;
          return ['is-wide', 'is-tight', 'has-no-text-room'].filter((name) =>
            classList.contains(name),
          );
        });
      const loaded = await readFit();
      // Leaving the step and coming back always fits the slides again.
      await page.evaluate(async () => {
        const area = document.getElementById('setup-welcome-area')!;
        const display = area.style.display;
        area.style.display = 'none';
        for (let frame = 0; frame < 3; frame++) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        area.style.display = display;
      });
      expect(loaded).toEqual(await readFit());
    });
  }

  // Every step clips where the welcome step does (owner decision the same
  // day), so scrolled content leaves the screen at the same line on each.
  for (const viewport of SMALL_PHONE_VIEWPORTS) {
    for (const step of ['welcome', 'join', 'host'] as const) {
      test(`clips the ${step} step 16px above its title at ${viewport.width}x${viewport.height}`, async ({
        page,
        browserName,
      }) => {
        test.skip(
          browserName === 'webkit' && step === 'host',
          'The WebKit lane opens no PeerJS room (component-cascade.test.ts)',
        );
        await openSetup(page, viewport);
        const area = await enterStep(page, step);
        const read = await area.evaluate((element) => {
          const round = (value: number): number => Math.round(value * 100) / 100;
          const view = element.parentElement!;
          const card = view.parentElement!;
          return {
            areaTop: round(element.getBoundingClientRect().top),
            viewTop: round(view.getBoundingClientRect().top),
            titleTop: round(element.querySelector('h2')!.getBoundingClientRect().top),
            cardContentTop: round(
              card.getBoundingClientRect().top +
                Number.parseFloat(getComputedStyle(card).paddingTop),
            ),
          };
        });
        const label = `${step} at ${viewport.width}x${viewport.height}`;
        expect(read.titleTop, label).toBe(read.cardContentTop);
        expect(read.areaTop, label).toBe(read.cardContentTop - 16);
        expect(read.viewTop, label).toBe(read.cardContentTop - 16);
      });
    }
  }
});
