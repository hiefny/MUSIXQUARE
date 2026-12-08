import { expect, test, type Page } from '@playwright/test';
import { APP_DICTIONARIES } from '../src/i18n/catalogs.ts';
import { E2E_APP_ORIGIN } from './config.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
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
// they are cut in Tamil, Malayalam, Kannada and German. These runs upload a
// real batch of 120 files in a PRO room whose API answers come from routes
// (room 000001): the first eleven files are empty and fail at once, so the
// twelfth shows "12/120" while its reservation and then its completion wait.

type UploadKey = 'pro.upload.batch_progress' | 'pro.upload.confirming';
type Language = keyof typeof APP_DICTIONARIES;

const SIDEBAR = { width: 844, height: 390 };
const EMPTY_FILES = 11;
const BATCH_FILES = 120;

function uploadStatus(language: Language, key: UploadKey): string {
  return APP_DICTIONARIES[language][key]!.replace('{{current}}', String(EMPTY_FILES + 1)).replace(
    '{{total}}',
    String(BATCH_FILES),
  );
}

interface UploadGates {
  releaseReservation: () => void;
  releaseCompletion: () => void;
  calls: { reservations: number; puts: number; completes: number };
}

async function openUploadingRoom(page: Page, language: Language): Promise<UploadGates> {
  await page.setViewportSize(SIDEBAR);
  // The text changes in place, so each status is measured where it settles.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await injectPeerServer(page);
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
  await page.locator('#file-input').setInputFiles(
    Array.from({ length: BATCH_FILES }, (_, index) => ({
      name: `upload-${String(index + 1).padStart(3, '0')}.wav`,
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(index < EMPTY_FILES ? 0 : 4, 1),
    })),
  );
  return { releaseReservation, releaseCompletion, calls };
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
  /** Whether the visible words run into a count drawn beside them. */
  wordsOverlapCount: boolean;
}

/**
 * Where the status's count shows: the count at the end of the status text,
 * and the copy the count layout draws at the end of the last line when the
 * status is cut (src/ui/toast.ts). A copy shows when every box of it lies
 * inside both the status box and its text element, whose clamp hides lines
 * past the second.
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
    const overlaps = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 &&
      b.left < a.right - 0.5 &&
      a.top < b.bottom - 0.5 &&
      b.top < a.bottom - 0.5;

    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('[aria-hidden="true"]')) continue;
      textNodes.push(node as Text);
    }
    const readerText = textNodes.map((node) => node.data).join('');
    const range = document.createRange();
    const rectsOf = (start: number, end: number): DOMRect[] => {
      const rects: DOMRect[] = [];
      let seen = 0;
      for (const node of textNodes) {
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

    let countsShown = 0;
    let wordsOverlapCount = false;
    const match = /(\p{Nd}+\/\p{Nd}+)$/u.exec(readerText);
    if (match) {
      const inline = rectsOf(match.index, readerText.length);
      if (inline.length > 0 && inline.every(inside)) countsShown += 1;
      const drawn = content.querySelector<HTMLElement>('.header-loading-text-count');
      if (drawn && drawn.dataset.count?.trim() === match[1]) {
        const rect = drawn.getBoundingClientRect();
        if (inside(rect)) countsShown += 1;
        wordsOverlapCount = rectsOf(0, match.index)
          .filter(inside)
          .some((words) => overlaps(words, rect));
      }
    }
    return {
      text: content.textContent ?? '',
      readerText,
      plainText:
        content.childNodes.length === 1 &&
        content.firstChild?.nodeType === Node.TEXT_NODE &&
        !content.hasAttribute('data-status-count'),
      countsShown,
      wordsOverlapCount,
    };
  });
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
    const barId = await backendId('#header-progress-bg');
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

const CUT_SIDEBAR_STATUSES: [Language, UploadKey[]][] = [
  ['ta', ['pro.upload.batch_progress', 'pro.upload.confirming']],
  ['ml', ['pro.upload.batch_progress', 'pro.upload.confirming']],
  ['kn', ['pro.upload.confirming']],
  ['de', ['pro.upload.confirming']],
];

for (const [language, cutKeys] of CUT_SIDEBAR_STATUSES) {
  test(`keeps the whole upload count at the end of a cut ${language} status in the landscape sidebar`, async ({
    page,
  }, testInfo) => {
    const { releaseReservation, releaseCompletion, calls } = await openUploadingRoom(
      page,
      language,
    );
    const status = page.locator('#header-loading-text');
    try {
      for (const key of ['pro.upload.batch_progress', 'pro.upload.confirming'] as const) {
        const expected = uploadStatus(language, key);
        if (key === 'pro.upload.batch_progress') {
          await expect.poll(() => calls.reservations).toBe(1);
        } else {
          releaseReservation();
          await expect.poll(() => calls.completes).toBe(1);
        }
        await expect(status).toHaveText(expected);
        // The status shows in the sidebar's wordmark rail.
        await expect(page.locator('#main-header')).toHaveClass(/\bloading\b/);
        await expect(status).toHaveCSS('opacity', '1');
        await status.screenshot({ path: testInfo.outputPath(`${language}-${key}.png`) });
        const view = await statusView(page);
        const label = `${language} ${key}${cutKeys.includes(key) ? ' (cut)' : ''}`;
        expect(view.text, `${label}: the DOM keeps the whole status`).toBe(expected);
        expect(view.readerText, `${label}: a reader gets the whole status`).toBe(expected);
        expect(view.countsShown, `${label}: one whole count shows`).toBe(1);
        expect(view.wordsOverlapCount, `${label}: the words end before the count`).toBe(false);
        await expect
          .poll(() => accessibleStatus(page), { message: `${label}: accessibility tree` })
          .toEqual({ barName: expected, statusText: expected });
      }
    } finally {
      releaseReservation();
      releaseCompletion();
    }
  });
}

test('leaves a fitting upload status in the landscape sidebar exactly as it was (en)', async ({
  page,
}) => {
  const { releaseReservation, releaseCompletion, calls } = await openUploadingRoom(page, 'en');
  const status = page.locator('#header-loading-text');
  try {
    for (const key of ['pro.upload.batch_progress', 'pro.upload.confirming'] as const) {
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
      await expect
        .poll(() => accessibleStatus(page))
        .toEqual({ barName: expected, statusText: expected });
    }
  } finally {
    releaseReservation();
    releaseCompletion();
  }
});

test('decides again when the phone turns or the account pill changes width while the status shows (ta)', async ({
  page,
}) => {
  const { releaseReservation, releaseCompletion, calls } = await openUploadingRoom(page, 'ta');
  const status = page.locator('#header-loading-text');
  // Every error the page reports, a "ResizeObserver loop" one included.
  await page.evaluate(() => {
    const errors: string[] = [];
    (window as unknown as { __statusCountErrors: string[] }).__statusCountErrors = errors;
    window.addEventListener('error', (event) => errors.push(String(event.message)));
  });
  try {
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
      expect(view.wordsOverlapCount, `${label}: the words end before the count`).toBe(false);
    };
    const views: [string, { width: number; height: number }, boolean][] = [
      ['sidebar', SIDEBAR, true],
      ['narrow phone held upright', { width: 360, height: 780 }, true],
      ['sidebar again', SIDEBAR, true],
      ['phone held upright', { width: 390, height: 844 }, false],
    ];
    for (const [label, viewport, cut] of views) {
      await page.setViewportSize(viewport);
      await check(label, cut);
    }

    // On the 390px phone the account pill's text grows, as when an account
    // name comes in, which narrows the status box until the status is cut,
    // and shrinks back.
    const roleText = page.locator('#role-text');
    const role = (await roleText.textContent()) ?? '';
    for (const [label, cut] of [
      ['A long account name here', true],
      [role, false],
    ] as const) {
      await roleText.evaluate((node, value) => {
        node.textContent = value;
      }, label);
      await check(`account pill "${label}"`, cut);
    }
    expect(
      await page.evaluate(
        () => (window as unknown as { __statusCountErrors: string[] }).__statusCountErrors,
      ),
      'no size report waits for a later frame',
    ).toEqual([]);
  } finally {
    releaseReservation();
    releaseCompletion();
  }
});
