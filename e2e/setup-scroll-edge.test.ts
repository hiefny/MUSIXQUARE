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
 * actions bar moves. Under 360px the sides give way first, down to 28px, and
 * what is between them keeps its width (owner decision 2026-12-30). The
 * actions bar stays clear of both screen edges there and takes that room only
 * for a label that needs it. From 720px the two-column panel keeps its own
 * 28px.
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
  { width: 240, height: 290 },
  { width: 320, height: 290 },
  { width: 360, height: 290 },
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

/** The sides of a step, 248px apart under 360px until 28px are left at each. */
const areaInset = (width: number): number => Math.max(28, Math.min(56, (width - 248) / 2));
/** The sides of its actions, 192px apart there. */
const actionsInset = (width: number): number => Math.max(28, Math.min(84, (width - 192) / 2));
/** What the actions bar leaves free at each side under 360px for short labels. */
const actionsGap = (width: number): number =>
  width < 360 ? actionsInset(width) - areaInset(width) : 0;
const PANEL_INSET = 28;
/** A contained track is 8px wide at right: 0; its bar sits inside a 2px border. */
const TRACK_WIDTH = 8;
const BAR_INSET = 2;
/** How far from each screen edge the side margins are probed, clear of the track. */
const MARGIN_PROBE = 20;

/**
 * The phone insets before this change, put back for a moment to compare
 * every box: the card's and the view's 28px each, none on the step areas,
 * the actions bar's own 28px. Under 360px the boxes are wider than they were
 * then, so nothing is compared there.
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
  // The step's words can need letters whose font files are still on their way.
  await page.evaluate(async () => {
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  });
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
          earlierInsets: width < 360 ? null : EARLIER_PHONE_INSETS,
          marginProbe: MARGIN_PROBE,
        });
        const side = areaInset(width);
        const gap = actionsGap(width);
        const actions = actionsInset(width);
        expect(layout, `${step} at ${width}x${height}`).toEqual({
          width,
          card: { left: 0, right: width, paddingLeft: 0, paddingRight: 0 },
          view: { left: 0, right: width, paddingLeft: 0, paddingRight: 0 },
          area: { left: 0, right: width, paddingLeft: side, paddingRight: side },
          actions: {
            left: gap,
            right: width - gap,
            paddingLeft: actions - gap,
            paddingRight: actions - gap,
          },
          buttons: { left: actions, right: width - actions },
          scrolls: { area: true, view: false },
          tracks: { rights: [width], widths: [TRACK_WIDTH] },
          barRight: width - BAR_INSET,
          marginHits: [true, true],
          moved: width < 360 ? null : [],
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
 * Phones narrower than 360px (owner decision 2026-12-30): the sides give way
 * before a title, a text or a button's label takes another line.
 */
test.describe('start screens on the narrowest phones', () => {
  for (const { width, height, languages } of [
    { width: 223, height: 450, languages: ['ko', 'hi', 'fr'] },
    { width: 240, height: 440, languages: ['ko', 'vi', 'es'] },
    { width: 280, height: 653, languages: ['ko', 'de', 'el'] },
  ]) {
    test(`keeps the titles and the buttons on one line at ${width}x${height}`, async ({ page }) => {
      await openSetup(page, { width, height });
      for (const language of languages) {
        await page.goto(`/${language}/`);
        await waitForBootstrapReady(page);
        await expect(page.locator('#btn-setup-host')).toBeVisible();
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        for (const step of ['welcome', 'join'] as const) {
          const area = await enterStep(page, step);
          const lines = await area.evaluate((element) => {
            const linesOf = (part: Element): number => {
              const text = document.createRange();
              text.selectNodeContents(part);
              const middles = [...text.getClientRects()]
                .filter((box) => box.width > 1)
                .map((box) => (box.top + box.bottom) / 2)
                .sort((a, b) => a - b);
              // Letters of two fonts stand a pixel or two apart on one line.
              return middles.filter((middle, i) => i === 0 || middle - middles[i - 1]! > 8).length;
            };
            const buttons = [...element.parentElement!.querySelectorAll('.ob-actions button')];
            return {
              title: linesOf(
                element.querySelector('.setup-header-text h1, .setup-header-text h2')!,
              ),
              labels: buttons
                .filter((button) => button.getClientRects().length > 0 && button.textContent.trim())
                .map(linesOf),
              sideways: element.scrollWidth - element.clientWidth,
            };
          });
          expect(lines, `${step} in ${language}`).toEqual({
            title: 1,
            labels: step === 'welcome' ? [1, 1] : [1],
            sideways: 0,
          });
          await leaveStep(page, step);
        }
      }
    });
  }
});

/**
 * The join screen on a phone held upright (owner decisions 2026-12-30). The
 * code stands 57px under the camera's box and comes up to 20px on a low screen;
 * then the box gets smaller. A narrow screen 480px high or less has no room
 * for it: there the camera is a round button before the code, and the open
 * camera takes the place of both. On every screen a tap on the picture leaves
 * it open, and the X on its corner closes it.
 */
test.describe('phone join screen', () => {
  interface JoinScreen {
    /** The free space from the title's last line to the first box, and from the line under the field to the buttons. */
    above: number;
    below: number;
    /** From the camera's drawn box down to the field. */
    between: number;
    camera: { left: number; right: number; width: number; height: number; middle: number };
    field: { left: number; right: number; middle: number };
    overflow: { down: number; sideways: number };
  }

  const readJoinScreen = (page: Page): Promise<JoinScreen> =>
    page.evaluate(() => {
      const round = (value: number): number => Math.round(value * 10) / 10;
      const area = document.getElementById('setup-join-area')!;
      const title = area.querySelector('.setup-header-text')!.getBoundingClientRect();
      const camera = document.getElementById('btn-setup-qr-scan')!.getBoundingClientRect();
      const input = document.getElementById('setup-join-code')!;
      const field = input.getBoundingClientRect();
      const line = document.getElementById('setup-guest-hint')!.getBoundingClientRect();
      const button = document.getElementById('btn-setup-confirm')!.getBoundingClientRect();
      // A 16px line leaves about 5px free under its letters.
      const lineSpacing = 5;
      // The digits stand above the field's underline.
      const underline = Number.parseFloat(getComputedStyle(input).borderBottomWidth);
      return {
        above: round(Math.min(camera.top, field.top) - title.bottom + lineSpacing),
        below: round(button.top - line.bottom),
        between: round(field.top - camera.bottom),
        camera: {
          left: round(camera.left),
          right: round(camera.right),
          width: round(camera.width),
          height: round(camera.height),
          middle: round((camera.top + camera.bottom) / 2),
        },
        field: {
          left: round(field.left),
          right: round(field.right),
          middle: round((field.top + field.bottom - underline) / 2),
        },
        overflow: {
          down: area.scrollHeight - area.clientHeight,
          sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        },
      };
    });

  /** The camera view opens, waits for the camera and never gets one. */
  async function holdCamera(page: Page): Promise<void> {
    await page.addInitScript(() => {
      const getUserMedia = () => new Promise<MediaStream>(() => {});
      if (typeof MediaDevices === 'function') {
        Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {
          configurable: true,
          writable: true,
          value: getUserMedia,
        });
      } else {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia },
        });
      }
    });
  }

  for (const { width, height, between, smallest } of [
    { width: 390, height: 844, between: 57.5, smallest: 180 },
    { width: 390, height: 550, between: 20, smallest: 160 },
    { width: 390, height: 481, between: 20, smallest: 94 },
  ]) {
    test(`leaves ${between}px from the camera to the code at ${width}x${height}`, async ({
      page,
    }) => {
      await openSetup(page, { width, height });
      await enterStep(page, 'join');
      const screen = await readJoinScreen(page);
      expect(Math.abs(screen.between - between), JSON.stringify(screen)).toBeLessThanOrEqual(1);
      expect(screen.camera.width).toBeGreaterThanOrEqual(smallest);
      expect(Math.abs(screen.camera.width - screen.camera.height)).toBeLessThanOrEqual(1);
      expect(screen.overflow).toEqual({ down: 0, sideways: 0 });
      // The block stands in the middle of the free space by what is visible.
      expect(Math.abs(screen.above - screen.below), JSON.stringify(screen)).toBeLessThanOrEqual(2);
    });
  }

  for (const { width, height } of [
    { width: 390, height: 844 },
    { width: 390, height: 500 },
    { width: 390, height: 420 },
    { width: 667, height: 375 },
    { width: 1440, height: 900 },
  ]) {
    test(`keeps the camera and the code in place over an error of two lines at ${width}x${height}`, async ({
      page,
    }) => {
      await openSetup(page, { width, height }, '/ko/');
      const area = await enterStep(page, 'join');
      const readPlaces = () =>
        page.evaluate(() =>
          ['btn-setup-qr-scan', 'setup-join-code', 'btn-setup-confirm'].map((id) => {
            const { left, top, width, height } = document
              .getElementById(id)!
              .getBoundingClientRect();
            return [left, top, width, height];
          }),
        );
      const places = await readPlaces();
      await area.evaluate((element) => {
        const error = element.querySelector<HTMLElement>('#setup-guest-error')!;
        error.textContent = '방을 찾을 수 없어요\n코드를 다시 확인해 주세요';
        error.hidden = false;
        element.querySelector<HTMLElement>('#setup-guest-hint')!.hidden = true;
      });
      expect(await readPlaces()).toEqual(places);
      // Both lines stand whole between the field and the buttons.
      const { lines, over, under } = await area.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element.querySelector('#setup-guest-error')!);
        const boxes = [...text.getClientRects()].filter((box) => box.width > 1);
        const field = document.getElementById('setup-join-code')!.getBoundingClientRect();
        const button = document.getElementById('btn-setup-confirm')!.getBoundingClientRect();
        return {
          lines: new Set(boxes.map((box) => Math.round(box.top))).size,
          over: Math.min(...boxes.map((box) => box.top)) - field.bottom,
          under:
            Math.min(button.top, element.getBoundingClientRect().bottom) -
            Math.max(...boxes.map((box) => box.bottom)),
        };
      });
      expect(lines).toBe(2);
      expect(over).toBeGreaterThanOrEqual(8);
      expect(under).toBeGreaterThanOrEqual(0);
    });
  }

  for (const { width, height, language } of [
    { width: 390, height: 480, language: 'ko' },
    { width: 320, height: 400, language: 'ko' },
    { width: 280, height: 400, language: 'ko' },
    // One of the longest texts, and a right-to-left one: the code runs from the
    // left there too, so the button stays before its first digit.
    { width: 320, height: 400, language: 'ta' },
    { width: 280, height: 400, language: 'ar' },
    { width: 360, height: 420, language: 'ar' },
  ]) {
    test(`draws the camera as a round button before the code at ${width}x${height} in ${language}`, async ({
      page,
    }) => {
      await openSetup(page, { width, height }, `/${language}/`);
      await enterStep(page, 'join');
      const { camera, field, overflow } = await readJoinScreen(page);
      expect(camera).toMatchObject({ width: 48, height: 48 });
      const button = page.locator('#btn-setup-qr-scan');
      await expect(button).toHaveCSS('border-radius', '50%');
      // As quiet as the digits' placeholder.
      expect(await button.evaluate((element) => getComputedStyle(element).color)).toBe(
        await page
          .locator('#setup-join-code')
          .evaluate((element) => getComputedStyle(element, '::placeholder').color),
      );
      const gap = field.left - camera.right;
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(gap).toBeLessThanOrEqual(16);
      expect(Math.abs(camera.middle - field.middle)).toBeLessThanOrEqual(1);
      expect(overflow).toEqual({ down: 0, sideways: 0 });

      // Six digits stand whole between the button and the clear button.
      const input = page.locator('#setup-join-code');
      await input.fill('123456');
      const scroll = await input.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(scroll).toBeLessThanOrEqual(0);
      const clear = (await page
        .locator('button[aria-controls="setup-join-code"]:visible')
        .boundingBox())!;
      expect(clear.x).toBeGreaterThan(camera.right);
      expect(clear.x + clear.width).toBeLessThanOrEqual(width);
    });
  }

  // The smallest boxes: a long text on a low screen, a zoomed phone, and a small
  // one held sideways.
  for (const { width, height, language } of [
    { width: 390, height: 481, language: 'ta' },
    { width: 240, height: 440, language: 'ta' },
    { width: 667, height: 240, language: 'ko' },
  ]) {
    test(`keeps the icon in the middle of the camera's box at ${width}x${height}`, async ({
      page,
    }) => {
      await openSetup(page, { width, height }, `/${language}/`);
      await enterStep(page, 'join');
      const { box, off } = await page.locator('#btn-setup-qr-scan').evaluate((button) => {
        const outer = button.getBoundingClientRect();
        // The icon, and the spinner that takes its place.
        const off = [...button.children].map((part) => {
          const inner = part.getBoundingClientRect();
          return Math.max(
            Math.abs(inner.left + inner.right - outer.left - outer.right) / 2,
            Math.abs(inner.top + inner.bottom - outer.top - outer.bottom) / 2,
          );
        });
        return { box: outer.width, off };
      });
      // The spinner's 42px do not fit between the paddings of such a box.
      expect(box).toBeLessThan(86);
      expect(off).toHaveLength(2);
      expect(Math.max(...off), JSON.stringify(off)).toBeLessThanOrEqual(0.5);
    });
  }

  // A page zoomed that far has no room for the clear button beside the round
  // button and six digits.
  test('keeps the camera above a code that shows six digits on a zoomed phone', async ({
    page,
  }) => {
    await openSetup(page, { width: 240, height: 440 }, '/ko/');
    await enterStep(page, 'join');
    const { between, overflow } = await readJoinScreen(page);
    expect(between).toBeGreaterThanOrEqual(8);
    expect(overflow).toEqual({ down: 0, sideways: 0 });
    const input = page.locator('#setup-join-code');
    await input.fill('123456');
    expect(
      await input.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(0);
  });

  /** The open camera and its X, where a finger finds them. */
  const readCamera = (page: Page) =>
    page.locator('#setup-qr-camera').evaluate(async (element) => {
      const round = (value: number): number => Math.round(value * 10) / 10 || 0;
      const x = document.getElementById('btn-setup-qr-close')!;
      // It appears growing a little.
      await Promise.all(x.getAnimations().map((animation) => animation.finished));
      const picture = element.getBoundingClientRect();
      const close = x.getBoundingClientRect();
      // Side by side, the title and the camera have a column of their own.
      const area = element.closest('#setup-join-area, #desktop-diagram-area')!;
      const title = (
        area.querySelector('.setup-header-text') ?? document.getElementById('desktop-step-header')!
      ).getBoundingClientRect();
      return {
        width: round(picture.width),
        height: round(picture.height),
        // The X stands on the picture's upper corner at the end of the line.
        corner: [
          round(
            (close.left + close.right) / 2 -
              (document.documentElement.dir === 'rtl' ? picture.left : picture.right),
          ),
          round((close.top + close.bottom) / 2 - picture.top),
        ],
        close: { width: round(close.width), height: round(close.height) },
        visible: close.left >= 0 && close.right <= innerWidth && close.top >= title.bottom,
        inside: picture.bottom <= area.getBoundingClientRect().bottom,
        overflow: area.scrollHeight - area.clientHeight,
      };
    });

  /** A tap on the picture, as if to focus it, leaves the camera on; the X closes it. */
  async function closeWithTheX(page: Page): Promise<void> {
    const camera = page.locator('#setup-qr-camera');
    const box = (await camera.boundingBox())!;
    for (const part of [0.25, 0.5, 0.75]) {
      await page.mouse.click(box.x + box.width * part, box.y + box.height * part);
      await expect(camera).toBeVisible();
    }
    await page.locator('#btn-setup-qr-close').click();
    await expect(camera).toBeHidden();
    await expect(page.locator('#btn-setup-qr-scan')).toBeVisible();
    await expect(page.locator('#btn-setup-qr-scan')).toBeFocused();
  }

  test('opens the camera in the place of the code on the lowest screens and gives the code back', async ({
    page,
  }) => {
    await holdCamera(page);
    await openSetup(page, { width: 390, height: 420 });
    const area = await enterStep(page, 'join');
    const button = page.locator('#btn-setup-qr-scan');
    const camera = page.locator('#setup-qr-camera');
    const input = page.locator('#setup-join-code');

    await button.click();
    await expect(camera).toBeVisible();
    await expect(input).toBeHidden();
    const open = await readCamera(page);
    expect(open).toMatchObject({
      corner: [0, 0],
      close: { width: 48, height: 48 },
      visible: true,
      inside: true,
      overflow: 0,
    });
    expect(open.width).toBeGreaterThanOrEqual(200);
    expect(Math.abs(open.width - open.height)).toBeLessThanOrEqual(1);

    // Start without a code names what is missing, where it can be typed.
    await page.locator('#btn-setup-confirm').click();
    await expect(camera).toBeHidden();
    await expect(input).toBeFocused();
    await expect(area.locator('#setup-guest-error')).toBeVisible();

    await button.click();
    await expect(input).toBeHidden();
    await closeWithTheX(page);
    await expect(input).toBeVisible();
  });

  // In-app browsers make the page shorter for the keyboard.
  test('keeps a code field that is typed in under the open camera on a page that gets low', async ({
    page,
  }) => {
    await holdCamera(page);
    await openSetup(page, { width: 360, height: 740 });
    await enterStep(page, 'join');
    await page.locator('#btn-setup-qr-scan').click();
    const camera = page.locator('#setup-qr-camera');
    const input = page.locator('#setup-join-code');
    await expect(camera).toBeVisible();
    await input.click();
    await page.setViewportSize({ width: 360, height: 420 });
    await page.keyboard.type('123');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('123');
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect(camera).toBeVisible();

    // The X stays under the finger that takes the focus off the field.
    const x = page.locator('#btn-setup-qr-close');
    const at = (await x.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await expect(input).not.toBeFocused();
    await expect(input).toBeVisible();
    await page.mouse.up();
    await expect(camera).toBeHidden();
    await expect(input).toHaveValue('123');
    await expect(page.locator('#btn-setup-qr-scan')).toHaveCSS('width', '48px');
  });

  for (const { width, height, language } of [
    { width: 390, height: 844, language: 'ko' },
    { width: 667, height: 375, language: 'ko' },
    { width: 1440, height: 900, language: 'ko' },
    { width: 390, height: 844, language: 'ar' },
  ]) {
    test(`keeps the code beside the open camera and closes it with the X at ${width}x${height} in ${language}`, async ({
      page,
    }) => {
      await holdCamera(page);
      await openSetup(page, { width, height }, `/${language}/`);
      await enterStep(page, 'join');
      await page.locator('#btn-setup-qr-scan').click();
      await expect(page.locator('#setup-qr-camera')).toBeVisible();
      await expect(page.locator('#setup-join-code')).toBeVisible();
      expect(await readCamera(page)).toMatchObject({
        corner: [0, 0],
        close: { width: 48, height: 48 },
        visible: true,
        overflow: 0,
      });
      await closeWithTheX(page);
    });
  }

  test('keeps the camera open while the screen gets higher and lower, and shows the code where it fits', async ({
    page,
  }) => {
    await holdCamera(page);
    await openSetup(page, { width: 390, height: 420 });
    await enterStep(page, 'join');
    await page.locator('#btn-setup-qr-scan').click();
    const camera = page.locator('#setup-qr-camera');
    const input = page.locator('#setup-join-code');
    await expect(input).toBeHidden();
    for (const [width, height] of [
      [390, 844],
      [390, 420],
      [1440, 900],
      [390, 420],
      [390, 600],
    ] as const) {
      await page.setViewportSize({ width, height });
      if (height > 480) await expect(input).toBeVisible();
      else await expect(input).toBeHidden();
      await expect(camera).toBeVisible();
      await expect
        .poll(() => readCamera(page))
        .toMatchObject({ corner: [0, 0], visible: true, inside: true, overflow: 0 });
    }
    await closeWithTheX(page);
  });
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
