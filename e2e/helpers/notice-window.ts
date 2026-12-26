/**
 * The windows that stand alone (the missing page, the maintenance page, the
 * sign-in window, the offline page, and index.html's start failure and
 * no-script notices) look like the app's own dialog. The unit test
 * (src/ui/__tests__/notice-window.test.ts) compares their rules with the
 * dialog's; this checks what only a browser knows: where the box stands, and
 * that its text and its one button keep the dialog's edges.
 */
import { expect, type Page } from '@playwright/test';

export const NOTICE_VIEWPORTS = [
  { name: 'mobile portrait', width: 390, height: 844 },
  { name: 'desktop', width: 1_440, height: 900 },
  { name: 'short landscape', width: 844, height: 390 },
] as const;

/** The selectors of one window's box, title, message and button. */
export interface NoticeParts {
  readonly box: string;
  readonly title: string;
  readonly message: string;
  readonly action: string;
}

/** The parts as public/notice-window.css names them. */
export const NOTICE_PARTS: NoticeParts = {
  box: '.notice',
  title: '.notice-title',
  message: '.notice-message',
  action: '.notice-action',
};

const TOLERANCE_PX = 1;
/** The room around the box, its largest width and the dialog's side padding. */
const PAGE_PADDING_PX = 24;
const BOX_MAX_WIDTH_PX = 380;
const BOX_PADDING_PX = 32;
/** The room under the button, tighter on a short screen as in the app's dialog. */
const BOX_BOTTOM_PADDING_PX = 30;
const SHORT_SCREEN_PX = 480;
const SHORT_BOX_BOTTOM_PADDING_PX = 22;

export async function expectNoticeWindow(
  page: Page,
  viewport: { readonly width: number; readonly height: number },
  parts: NoticeParts = NOTICE_PARTS,
): Promise<void> {
  const geometry = await page.evaluate(({ box, title, message, action }) => {
    const find = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`Missing part of the notice window: ${selector}`);
      return element;
    };
    const edges = ({ left, right, top, bottom }: DOMRect) => ({ left, right, top, bottom });
    const text = (selector: string) => {
      const range = document.createRange();
      range.selectNodeContents(find(selector));
      return edges(range.getBoundingClientRect());
    };
    return {
      rtl: getComputedStyle(find(box)).direction === 'rtl',
      box: edges(find(box).getBoundingClientRect()),
      title: text(title),
      message: text(message),
      action: edges(find(action).getBoundingClientRect()),
      label: text(action),
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    };
  }, parts);

  const { box, title, message, action, label } = geometry;
  const near = (actual: number, wanted: number, name: string) =>
    expect(Math.abs(actual - wanted), name).toBeLessThanOrEqual(TOLERANCE_PX);

  // One box in the middle of the page, and nothing to scroll.
  const width = Math.min(BOX_MAX_WIDTH_PX, viewport.width - 2 * PAGE_PADDING_PX);
  near(box.right - box.left, width, 'box width');
  near((box.left + box.right) / 2, viewport.width / 2, 'box centre across');
  near((box.top + box.bottom) / 2, viewport.height / 2, 'box centre down');
  expect(box.top, 'room above the box').toBeGreaterThanOrEqual(PAGE_PADDING_PX - TOLERANCE_PX);
  expect(geometry.scrollWidth, 'page width').toBeLessThanOrEqual(viewport.width + TOLERANCE_PX);
  expect(geometry.scrollHeight, 'page height').toBeLessThanOrEqual(viewport.height + TOLERANCE_PX);

  // Title and message start where the button starts, at the reading edge.
  const start = geometry.rtl ? 'right' : 'left';
  const inner = geometry.rtl ? box.right - BOX_PADDING_PX : box.left + BOX_PADDING_PX;
  near(title[start], inner, 'title start');
  near(message[start], inner, 'message start');
  near(action.left, box.left + BOX_PADDING_PX, 'button left edge');
  near(action.right, box.right - BOX_PADDING_PX, 'button right edge');

  // No word runs out past the button's edges, and the label stays inside it.
  for (const [name, text] of Object.entries({ title, message, label })) {
    expect(text.left, `${name} left edge`).toBeGreaterThanOrEqual(action.left - TOLERANCE_PX);
    expect(text.right, `${name} right edge`).toBeLessThanOrEqual(action.right + TOLERANCE_PX);
  }

  // They stand one under the other, inside the box.
  expect(title.top, 'title top').toBeGreaterThan(box.top);
  expect(message.top, 'message below the title').toBeGreaterThanOrEqual(title.bottom);
  expect(action.top, 'button below the message').toBeGreaterThanOrEqual(message.bottom);
  near(
    box.bottom - action.bottom,
    viewport.height <= SHORT_SCREEN_PX ? SHORT_BOX_BOTTOM_PADDING_PX : BOX_BOTTOM_PADDING_PX,
    'room below the button',
  );
}
