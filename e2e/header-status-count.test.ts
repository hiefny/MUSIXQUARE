import { expect, test, type Page } from '@playwright/test';
import { APP_DICTIONARIES } from '../src/i18n/catalogs.ts';
import { E2E_APP_ORIGIN } from './config.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { installLocalYouTube } from './helpers/youtube-source.ts';
import {
  PRO_ROOM_CODE,
  OWNER_RECOVERY_CLAIM,
  PRESENCE_INCARNATION_ID,
  PRO_SIGNALING_ORIGIN,
  ownerSnapshot,
  fulfillProJson,
  heartbeatReply,
  setProPlaylist,
} from './helpers/pro-room-fixture.ts';

// A header status that ends in a count keeps the count whole when the status
// would be cut (owner decision 2026-12-08): the words take the ellipsis and
// the count stays at the end. A status that fits stays exactly as it was. The
// PRO upload statuses are the statuses with a count; in the landscape sidebar
// they can be cut in Tamil, Malayalam, Kannada and German, and on a 390px phone
// zoomed to 175% in Hebrew. These runs upload a real batch of 120 files in a
// PRO room whose API answers come from routes (room 000001): the room refuses the
// first eleven files at once, so the twelfth shows "12/120" while its
// reservation and then its completion wait. The WebKit lane runs this file
// too: its clamp drew its own ellipsis under a right-to-left count.

// The batch status shows first; the confirming one once the file is sent.
const UPLOAD_KEYS = ['pro.upload.batch_progress', 'pro.upload.confirming'] as const;
type UploadKey = (typeof UPLOAD_KEYS)[number];
type Language = keyof typeof APP_DICTIONARIES;
interface Viewport {
  width: number;
  height: number;
}

const SIDEBAR: Viewport = { width: 844, height: 390 };
// A 390px phone zoomed to 175%: 390 / 1.75 = 223 CSS px.
const ZOOMED_PHONE: Viewport = { width: 223, height: 482 };
const REFUSED_FILES = 11;
const BATCH_FILES = 120;

function uploadStatus(
  language: Language,
  key: UploadKey,
  current = REFUSED_FILES + 1,
  total = BATCH_FILES,
): string {
  return APP_DICTIONARIES[language][key]!.replace('{{current}}', String(current)).replace(
    '{{total}}',
    String(total),
  );
}

interface UploadGates {
  releaseReservation: () => void;
  releaseCompletion: () => void;
  calls: { reservations: number; puts: number; completes: number };
}

/**
 * Opens the PRO owner room in `language` at `viewport`. The room's first
 * upload reservation and first completion wait until released.
 */
async function openRoom(
  page: Page,
  language: Language,
  viewport: Viewport = SIDEBAR,
): Promise<UploadGates> {
  test.skip(
    !(await page.evaluate(() => typeof AudioContext === 'function')),
    "This browser build has no Web Audio, which the room needs (Playwright's WebKit on Windows).",
  );
  await page.setViewportSize(viewport);
  // The text changes in place, so each status is measured where it settles.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await injectPeerServer(page);
  await installLocalYouTube(page);
  await page.addInitScript(
    ({ signalingUrl, language }) => {
      (window as unknown as Record<string, unknown>).__MUSIXQUARE_TRANSPORT__ = {
        provider: 'cloudflare',
        signalingUrl,
      };
      try {
        localStorage.setItem('musixquare-lang', language);
      } catch {
        // Opaque documents have no storage.
      }
    },
    { signalingUrl: `${PRO_SIGNALING_ORIGIN}/api/rooms`, language },
  );
  await page.routeWebSocket(
    (url) => url.pathname.includes('/api/pro-rooms/'),
    (socket) => {
      socket.onMessage((raw) => {
        if (typeof raw !== 'string') return;
        const frame = JSON.parse(raw) as Record<string, unknown>;
        if (frame.type === 'pro-clock') {
          socket.send(JSON.stringify({ ...frame, serverTimeMs: Date.now() }));
        }
      });
    },
  );
  const snapshot = ownerSnapshot();
  setProPlaylist(snapshot, [
    {
      queueItemId: '11111111-1111-4111-8111-111111111111',
      name: 'Existing track',
      source: { kind: 'youtube', videoId: 'dQw4w9WgXcQ' },
    },
  ]);
  const asset = {
    kind: 'pro-r2',
    assetId: 'asset_upload_00001',
    version: 1,
    byteLength: 4,
    mime: 'audio/wav',
  };
  const calls = { reservations: 0, puts: 0, completes: 0 };
  let releaseReservation!: () => void;
  const reservationGate = new Promise<void>((resolve) => {
    releaseReservation = resolve;
  });
  let releaseCompletion!: () => void;
  const completionGate = new Promise<void>((resolve) => {
    releaseCompletion = resolve;
  });
  await page.route('**/test-upload', async (route) => {
    calls.puts += 1;
    await route.fulfill({ status: 200, body: '' });
  });
  await page.route('**/api/pro-room/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname.endsWith('/bootstrap')) {
      await fulfillProJson(page, route, {
        roomCode: PRO_ROOM_CODE,
        status: 'pin_required',
        passwordRequired: true,
      });
    } else if (pathname.endsWith('/owner-recovery') || pathname.endsWith('/snapshot')) {
      await fulfillProJson(page, route, { snapshot });
    } else if (pathname.endsWith('/signaling-tickets')) {
      await fulfillProJson(page, route, {
        ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}`,
        expiresAtMs: Date.now() + 60_000,
        role: 'member',
        coordinatorEpoch: 2,
        presenceIncarnationId: PRESENCE_INCARNATION_ID,
        ticketSequence: 1,
        pendingPlaybackTransition: null,
      });
    } else if (pathname.endsWith('/presence/heartbeat')) {
      await fulfillProJson(page, route, heartbeatReply(snapshot));
    } else if (pathname.endsWith('/media/reservations')) {
      calls.reservations += 1;
      if (calls.reservations === 1) await reservationGate;
      await fulfillProJson(page, route, {
        reservation: {
          assetId: asset.assetId,
          version: 1,
          byteLength: 4,
          expiresAtMs: Date.now() + 600_000,
          upload: {
            method: 'PUT',
            url: `${E2E_APP_ORIGIN}/test-upload`,
            headers: { 'content-type': 'audio/wav' },
          },
        },
        quota: snapshot.quota,
      });
    } else if (pathname.endsWith('/complete')) {
      calls.completes += 1;
      if (calls.completes === 1) await completionGate;
      await fulfillProJson(page, route, { asset, quota: snapshot.quota });
    } else if (pathname.endsWith('/snapshot/compact')) {
      const body = request.postDataJSON() as { upserts: unknown[] };
      setProPlaylist(snapshot, [...(snapshot.playlist as unknown[]), ...body.upserts]);
      snapshot.revision = Number(snapshot.revision) + 1;
      snapshot.playlistRevision = Number(snapshot.playlistRevision) + 1;
      await fulfillProJson(page, route, { snapshot });
    } else {
      await fulfillProJson(page, route, { error: 'TEST_ADJUNCT_UNAVAILABLE' }, 503);
    }
  });
  await page.goto(`/${PRO_ROOM_CODE}#pro-recovery=${OWNER_RECOVERY_CLAIM}`);
  await page.locator('#btn-setup-confirm:not([disabled])').click();
  await expect(page.locator('#setup-overlay')).not.toHaveClass(/active/);
  await expect(page.locator('#main-header')).not.toHaveClass(/\bloading\b/);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return { releaseReservation, releaseCompletion, calls };
}

/** Uploads the batch of 120 files. The room has no space for the first eleven. */
async function uploadBatch(page: Page): Promise<void> {
  let refused = 0;
  await page.route(
    (url) => url.pathname.endsWith('/media/reservations'),
    async (route) => {
      if (refused >= REFUSED_FILES) {
        await route.fallback();
        return;
      }
      refused += 1;
      await fulfillProJson(page, route, { error: 'ROOM_QUOTA_EXCEEDED' }, 409);
    },
  );
  await page.locator('#file-input').setInputFiles(
    Array.from({ length: BATCH_FILES }, (_, index) => ({
      name: `upload-${String(index + 1).padStart(3, '0')}.wav`,
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(4, 1),
    })),
  );
}

interface StatusView {
  /** The status element's text, as the DOM holds it. */
  text: string;
  /** The text a reader gets: the status's text outside aria-hidden parts. */
  readerText: string;
  /** Whether the status's text element holds only its text, as before. */
  plainText: boolean;
  /** How many whole copies of the count show inside the visible status box. */
  countsShown: number;
}

/**
 * Where the status's count shows: the count at the end of the text that
 * shows, and the count the count layout draws at the end of the second line
 * when the status is cut (src/ui/toast.ts). A count shows when every box of
 * it lies inside both the status box and its text element, whose clamp hides
 * lines past the second. A visually hidden copy of the status shows nothing.
 */
async function statusView(page: Page): Promise<StatusView> {
  return page.locator('#header-loading-text').evaluate((box) => {
    const content = box.querySelector<HTMLElement>(':scope > .header-loading-text-content')!;
    const boxRect = box.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const visible = {
      left: Math.max(boxRect.left, contentRect.left),
      right: Math.min(boxRect.right, contentRect.right),
      top: Math.max(boxRect.top, contentRect.top),
      bottom: Math.min(boxRect.bottom, contentRect.bottom),
    };
    const inside = (rect: DOMRect) =>
      rect.width > 0 &&
      rect.left >= visible.left - 0.5 &&
      rect.right <= visible.right + 0.5 &&
      rect.top >= visible.top - 0.5 &&
      rect.bottom <= visible.bottom + 0.5;

    const readerNodes: Text[] = [];
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('[aria-hidden="true"]')) continue;
      readerNodes.push(node as Text);
    }
    const readerText = readerNodes.map((node) => node.data).join('');
    const shownNodes = readerNodes.filter((node) => !node.parentElement?.closest('.sr-only'));
    const shownText = shownNodes.map((node) => node.data).join('');
    const range = document.createRange();
    const rectsOf = (start: number, end: number): DOMRect[] => {
      const rects: DOMRect[] = [];
      let seen = 0;
      for (const node of shownNodes) {
        const from = Math.max(start - seen, 0);
        const to = Math.min(end - seen, node.data.length);
        if (from < to) {
          range.setStart(node, from);
          range.setEnd(node, to);
          rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
        }
        seen += node.data.length;
      }
      return rects;
    };

    const COUNT = /(\p{Nd}+\/\p{Nd}+)$/u;
    let countsShown = 0;
    const inline = COUNT.exec(shownText);
    if (inline) {
      const rects = rectsOf(inline.index, shownText.length);
      if (rects.length > 0 && rects.every(inside)) countsShown += 1;
    }
    const count = COUNT.exec(readerText)?.[1];
    const drawn = content.querySelector<HTMLElement>('.header-loading-text-count');
    if (count && drawn?.dataset.count?.trim() === count && inside(drawn.getBoundingClientRect())) {
      countsShown += 1;
    }
    return {
      text: content.textContent ?? '',
      readerText,
      plainText:
        content.childNodes.length === 1 &&
        content.firstChild?.nodeType === Node.TEXT_NODE &&
        !content.hasAttribute('data-status-count'),
      countsShown,
    };
  });
}

type Clip = { x: number; y: number; width: number; height: number };

/** A screenshot of `clip` once two in a row match. */
async function settledScreenshot(page: Page, clip: Clip): Promise<Buffer> {
  let previous = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const next = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
    if (next.equals(previous)) return next;
    previous = next;
  }
  throw new Error('The header status kept changing');
}

/**
 * How many pixels of the words paint over the count that the count layout
 * draws: with the count hidden, the pixels in its box that change when the
 * words hide too. The box takes the space before the count; a pixel at either
 * side is left out, where the last letter before the box may fringe it. No
 * drawn count, no pixels.
 */
async function wordsInkUnderCount(page: Page): Promise<number> {
  const content = page.locator('#header-loading-text > .header-loading-text-content');
  const drawn = content.locator(':scope > .header-loading-text-count');
  if ((await drawn.count()) === 0) return 0;
  // The layout can decide again between the two calls; then no count is drawn.
  const box = await drawn.boundingBox();
  if (!box) return 0;
  const left = Math.ceil(box.x) + 1;
  const top = Math.floor(box.y);
  const clip = {
    x: left,
    y: top,
    width: Math.floor(box.x + box.width) - 1 - left,
    height: Math.ceil(box.y + box.height) - top,
  };
  const hide = (parts: string[]) =>
    content.evaluate((node, parts) => {
      for (const part of ['count', 'words']) {
        const style = node.querySelector<HTMLElement>(
          `:scope > .header-loading-text-${part}`,
        )!.style;
        if (parts.includes(part)) style.setProperty('visibility', 'hidden');
        else style.removeProperty('visibility');
      }
    }, parts);
  try {
    await hide(['count']);
    const words = await settledScreenshot(page, clip);
    await hide(['count', 'words']);
    const none = await settledScreenshot(page, clip);
    return await page.evaluate(
      async ([withWords, without]) => {
        const decode = async (base64: string) => {
          const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext('2d')!;
          context.drawImage(bitmap, 0, 0);
          return context.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const [shown, hidden] = await Promise.all([decode(withWords), decode(without)]);
        let pixels = 0;
        for (let index = 0; index < shown.length; index += 4) {
          const change = Math.max(
            Math.abs(shown[index]! - hidden[index]!),
            Math.abs(shown[index + 1]! - hidden[index + 1]!),
            Math.abs(shown[index + 2]! - hidden[index + 2]!),
          );
          // Clear ink, not the faint fringe of a letter beside the box.
          if (change >= 64) pixels += 1;
        }
        return pixels;
      },
      [words.toString('base64'), none.toString('base64')] as const,
    );
  } finally {
    await hide([]);
  }
}

/**
 * Chromium's accessibility tree: the name of the header progress bar, which
 * the status box names (aria-labelledby), and the status box's own text.
 */
async function accessibleStatus(page: Page): Promise<{ barName: string; statusText: string }> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('Accessibility.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const backendId = async (selector: string) => {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { node } = await cdp.send('DOM.describeNode', { nodeId });
      return node.backendNodeId;
    };
    const barId = await backendId('#header-progress');
    const statusId = await backendId('#header-loading-text');
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const bar = nodes.find((node) => node.backendDOMNodeId === barId);
    const status = nodes.find((node) => node.backendDOMNodeId === statusId);
    const texts: string[] = [];
    const walk = (nodeId: string) => {
      const node = byId.get(nodeId);
      if (!node) return;
      if (node.role?.value === 'StaticText') {
        texts.push(String(node.name?.value ?? ''));
        return;
      }
      for (const child of node.childIds ?? []) walk(child);
    };
    if (status) walk(status.nodeId);
    return { barName: String(bar?.name?.value ?? ''), statusText: texts.join('') };
  } finally {
    await cdp.detach();
  }
}

/** Every error the page reports from now on, a "ResizeObserver loop" one included. */
async function collectPageErrors(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const errors: string[] = [];
    (window as unknown as { __statusCountErrors: string[] }).__statusCountErrors = errors;
    window.addEventListener('error', (event) => errors.push(String(event.message)));
  });
  return () =>
    page.evaluate(
      () => (window as unknown as { __statusCountErrors: string[] }).__statusCountErrors,
    );
}

/** Waits until the size reports of the next two frames have come in. */
async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

const IN_SIDEBAR = 'in the landscape sidebar';
// Each language, the statuses cut where it runs, and where that is.
const CUT_STATUSES: [Language, readonly UploadKey[], Viewport, string][] = [
  ['ta', UPLOAD_KEYS, SIDEBAR, IN_SIDEBAR],
  ['ml', UPLOAD_KEYS, SIDEBAR, IN_SIDEBAR],
  ['kn', ['pro.upload.confirming'], SIDEBAR, IN_SIDEBAR],
  ['de', ['pro.upload.confirming'], SIDEBAR, IN_SIDEBAR],
  // Right to left: the count ends the second line on the left. Hebrew, not
  // Arabic: letters of an Arabic first line reach down into the count's box
  // in both engines, with or without an ellipsis there.
  ['he', ['pro.upload.confirming'], ZOOMED_PHONE, 'on a 390px phone zoomed to 175%'],
];

for (const [language, cutKeys, viewport, where] of CUT_STATUSES) {
  test(`keeps the whole upload count at the end of a cut ${language} status ${where}`, async ({
    page,
    browserName,
  }, testInfo) => {
    const { releaseReservation, releaseCompletion, calls } = await openRoom(
      page,
      language,
      viewport,
    );
    const status = page.locator('#header-loading-text');
    try {
      await uploadBatch(page);
      for (const key of UPLOAD_KEYS) {
        const expected = uploadStatus(language, key);
        if (key === 'pro.upload.batch_progress') {
          await expect.poll(() => calls.reservations).toBe(1);
        } else {
          releaseReservation();
          await expect.poll(() => calls.completes).toBe(1);
        }
        await expect(status).toHaveText(expected);
        // The status shows in the header.
        await expect(page.locator('#main-header')).toHaveClass(/\bloading\b/);
        await expect(status).toHaveCSS('opacity', '1');
        const check = async (cut: boolean, size: string) => {
          const label = `${language} ${key} ${size}`;
          await expect
            .poll(async () => (await statusView(page)).plainText, {
              message: `${label}: the count layout only when cut`,
            })
            .toBe(!cut);
          await status.screenshot({ path: testInfo.outputPath(`${language}-${key}-${size}.png`) });
          const view = await statusView(page);
          expect(view.text, `${label}: the DOM keeps the whole status`).toBe(expected);
          expect(view.readerText, `${label}: a reader gets the whole status`).toBe(expected);
          expect(view.countsShown, `${label}: one whole count shows`).toBe(1);
          expect(
            await wordsInkUnderCount(page),
            `${label}: no word or ellipsis under the count`,
          ).toBe(0);
          if (browserName === 'chromium') {
            await expect
              .poll(() => accessibleStatus(page), { message: `${label}: accessibility tree` })
              .toEqual({ barName: expected, statusText: expected });
          }
        };
        if (language === 'de' && cutKeys.includes(key)) {
          // At the real 155px width the last word and count just fit on
          // some platforms. Measure the unclamped text independently, then
          // exercise both layouts well away from that line break.
          const overflows = await status.evaluate((box, text) => {
            const probe = document.createElement('div');
            probe.style.cssText = 'position:absolute;visibility:hidden;width:100%';
            probe.textContent = text;
            box.append(probe);
            const lines =
              probe.getBoundingClientRect().height /
              Number.parseFloat(getComputedStyle(probe).lineHeight);
            probe.remove();
            return lines > 2;
          }, expected);
          await check(overflows, 'sidebar');
          await status.evaluate((box) => {
            box.style.maxWidth = '128px';
          });
          await check(true, 'narrow');
          await status.evaluate((box) => {
            box.style.removeProperty('max-width');
          });
          await page.setViewportSize({ width: 1440, height: 900 });
          await check(false, 'wide');
        } else {
          await check(cutKeys.includes(key), 'default');
        }
      }
    } finally {
      releaseReservation();
      releaseCompletion();
    }
  });
}

test('leaves a fitting upload status in the landscape sidebar exactly as it was (en)', async ({
  page,
  browserName,
}) => {
  const { releaseReservation, releaseCompletion, calls } = await openRoom(page, 'en');
  const status = page.locator('#header-loading-text');
  try {
    await uploadBatch(page);
    for (const key of UPLOAD_KEYS) {
      const expected = uploadStatus('en', key);
      if (key === 'pro.upload.batch_progress') {
        await expect.poll(() => calls.reservations).toBe(1);
      } else {
        releaseReservation();
        await expect.poll(() => calls.completes).toBe(1);
      }
      await expect(status).toHaveText(expected);
      await expect(status).toHaveCSS('opacity', '1');
      const view = await statusView(page);
      expect(view.plainText, `${key}: the status's text element holds only its text`).toBe(true);
      expect(view.text).toBe(expected);
      expect(view.countsShown).toBe(1);
      // Today's rendering: the same text written straight into the element
      // lays out exactly where the status shows it.
      const rects = await status.evaluate((box, text) => {
        const content = box.querySelector<HTMLElement>(':scope > .header-loading-text-content')!;
        const read = () => {
          const range = document.createRange();
          range.selectNodeContents(content);
          return [content.getBoundingClientRect(), ...range.getClientRects()].map((rect) =>
            [rect.left, rect.top, rect.width, rect.height].map((value) => Math.round(value * 100)),
          );
        };
        const shown = read();
        content.textContent = text;
        return { shown, today: read() };
      }, expected);
      expect(rects.shown).toEqual(rects.today);
      if (browserName === 'chromium') {
        await expect
          .poll(() => accessibleStatus(page))
          .toEqual({ barName: expected, statusText: expected });
      }
    }
  } finally {
    releaseReservation();
    releaseCompletion();
  }
});

test('decides again when the phone turns or the account pill changes width while the status shows (ta)', async ({
  page,
}) => {
  const { releaseReservation, releaseCompletion, calls } = await openRoom(page, 'ta');
  const status = page.locator('#header-loading-text');
  const pageErrors = await collectPageErrors(page);
  try {
    await uploadBatch(page);
    // Tamil: cut in the sidebar's rail, two whole lines on a 390px phone, cut
    // on a 360px one.
    const expected = uploadStatus('ta', 'pro.upload.batch_progress');
    await expect.poll(() => calls.reservations).toBe(1);
    await expect(status).toHaveText(expected);
    await expect(status).toHaveCSS('opacity', '1');
    const check = async (label: string, cut: boolean) => {
      await expect
        .poll(async () => (await statusView(page)).plainText, { message: `${label}: layout` })
        .toBe(!cut);
      const view = await statusView(page);
      expect(view.text, `${label}: the DOM keeps the whole status`).toBe(expected);
      expect(view.countsShown, `${label}: one whole count shows`).toBe(1);
      expect(await wordsInkUnderCount(page), `${label}: no word or ellipsis under the count`).toBe(
        0,
      );
    };
    const views: [string, Viewport, boolean][] = [
      ['sidebar', SIDEBAR, true],
      ['narrow phone held upright', { width: 360, height: 780 }, true],
      ['sidebar again', SIDEBAR, true],
      ['phone held upright', { width: 390, height: 844 }, false],
    ];
    for (const [label, viewport, cut] of views) {
      await page.setViewportSize(viewport);
      await check(label, cut);
    }

    // The app can refresh #role-text during an upload. Exercise both
    // ResizeObservers by growing the real pill to its CSS maximum, as a
    // long name does, without editing the status or its published inset.
    const badge = page.locator('#role-badge');
    const widths = () =>
      page.evaluate(() => ({
        pill: document.getElementById('role-badge')!.offsetWidth,
        status: document.getElementById('header-loading-text')!.offsetWidth,
      }));
    const initial = await widths();
    await badge.evaluate((node) => {
      node.style.width = '100vw';
    });
    await expect.poll(async () => (await widths()).pill).toBeGreaterThan(initial.pill);
    await expect.poll(async () => (await widths()).status).toBeLessThan(initial.status);
    await check('wide account pill', true);
    await badge.evaluate((node) => {
      node.style.removeProperty('width');
    });
    await expect.poll(widths).toEqual(initial);
    await check('original account pill', false);
    expect(await pageErrors(), 'no size report waits for a later frame').toEqual([]);
  } finally {
    releaseReservation();
    releaseCompletion();
  }
});

test('decides again when the same status shows after the window changed while it was hidden (ta)', async ({
  page,
}) => {
  const { releaseReservation, releaseCompletion, calls } = await openRoom(page, 'ta');
  // One file. Its first reservation fails once released; the reservation of
  // its retry waits at the room's gate.
  let failReservation!: () => void;
  const failure = new Promise<void>((resolve) => {
    failReservation = resolve;
  });
  let reservations = 0;
  await page.route(
    (url) => url.pathname.endsWith('/media/reservations'),
    async (route) => {
      reservations += 1;
      if (reservations > 1) {
        await route.fallback();
        return;
      }
      await failure;
      await fulfillProJson(page, route, { error: 'TEST_RESERVATION_UNAVAILABLE' }, 503);
    },
  );
  const status = page.locator('#header-loading-text');
  const header = page.locator('#main-header');
  const pageErrors = await collectPageErrors(page);
  const expected = uploadStatus('ta', 'pro.upload.batch_progress', 1, 1);
  try {
    await page.locator('#file-input').setInputFiles({
      name: 'upload-001.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(4, 1),
    });
    await expect.poll(() => reservations).toBe(1);
    await expect(status).toHaveText(expected);
    await expect(status).toHaveCSS('opacity', '1');
    await expect
      .poll(async () => (await statusView(page)).plainText, { message: 'cut in the sidebar' })
      .toBe(false);

    // The upload fails: the status leaves, keeping its text, and the failure
    // dialog offers Retry. The window then grows, as a desktop browser
    // window maximised or a tablet turned, while no status shows.
    failReservation();
    const retry = page.locator('#btn-dialog-ok');
    await expect(retry).toHaveText(APP_DICTIONARIES.ta['common.retry']!);
    await expect(header).not.toHaveClass(/\bloading\b/);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Retry shows the same status again, which now fits the wide header.
    await retry.click();
    await expect.poll(() => calls.reservations).toBe(1);
    await expect(header).toHaveClass(/\bloading\b/);
    await expect(status).toHaveText(expected);
    await expect(status).toHaveCSS('opacity', '1');
    await nextFrames(page);
    const view = await statusView(page);
    expect(view.plainText, 'the status fits the wide header: its plain text').toBe(true);
    expect(view.text).toBe(expected);
    expect(view.countsShown, 'one whole count shows').toBe(1);
    expect(await pageErrors(), 'no size report waits for a later frame').toEqual([]);
  } finally {
    failReservation();
    releaseReservation();
    releaseCompletion();
  }
});
