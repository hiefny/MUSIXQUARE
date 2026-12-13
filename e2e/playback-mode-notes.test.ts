import { expect, test } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';

const portrait = { width: 393, height: 852 };
test.use({ viewport: portrait, locale: 'ko-KR', reducedMotion: 'reduce', serviceWorkers: 'block' });

test('playback notices share typography and only stacked YouTube settings clear a divider', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('musixquare-lang', 'ko'));
  await page.goto('/');
  await waitForBootstrapReady(page);

  // Exercise the built room layout without an external player or a capture permission prompt.
  await page.evaluate(() => {
    document.getElementById('setup-overlay')?.classList.remove('active');
    document.body.classList.remove('overlay-open');
    document.body.classList.add('mode-youtube');
    document.querySelectorAll('.tab-content').forEach((tab) => {
      tab.classList.toggle('active', tab.id === 'tab-settings');
    });
    // Match the placeholders created by connect.ts and demo/mode.ts before a QR is ready.
    const desktop = document.querySelector('#desktop-qr-container .qr-placeholder')!;
    desktop.setAttribute('data-i18n', 'connect.generating_qr');
    desktop.textContent = 'QR 코드 생성 중...';
    const demo = document.createElement('p');
    demo.className = 'demo-session-qr-placeholder';
    demo.textContent = '세션을 먼저 시작하세요';
    document.getElementById('demo-session-qr')!.replaceChildren(demo);
  });
  const note = page.locator('#youtube-settings-note');
  const panel = page.locator('#settings-subtab-panel-audio');
  const sharing = page.locator('#system-audio-playlist-note');
  await expect(note).toHaveCSS('display', 'flex');
  await expect(sharing).toHaveCSS('display', 'none');
  for (const label of [
    note,
    sharing,
    page.locator('#youtube-sync-loading-overlay [data-i18n="toast.yt_sync_start"]'),
    page.locator('#qr-container .qr-placeholder'),
    page.locator('#desktop-qr-container .qr-placeholder'),
    page.locator('#demo-session-qr .demo-session-qr-placeholder'),
  ]) {
    await expect(label).toHaveCSS('font-size', '14px');
  }
  for (const message of [note, sharing]) {
    await expect(message).toHaveCSS('padding-left', '32px');
    await expect(message).toHaveCSS('padding-right', '32px');
  }

  for (const viewport of [portrait, { width: 852, height: 393 }]) {
    await page.setViewportSize(viewport);
    await expect(panel).toHaveCSS('padding-top', '40px');
    // WebKit can switch the width breakpoint before the app updates its viewport height.
    await expect
      .poll(() =>
        page.locator('#tab-settings').evaluate((tab) => tab.getBoundingClientRect().bottom),
      )
      .toBeCloseTo(viewport.height, 0);
    const gap = await note.evaluate(async (element) => {
      const tab = document.getElementById('tab-settings')!;
      const body = tab.querySelector<HTMLElement>('.tab-body')!;
      const scroller = getComputedStyle(body).overflowY === 'visible' ? tab : body;
      const divider = document.getElementById('settings-sync-section')!;
      await document.fonts.ready;
      // Keep the divider below the sticky midpoint, just as the note scrolls into view.
      scroller.scrollTop +=
        divider.getBoundingClientRect().bottom -
        scroller.getBoundingClientRect().top -
        scroller.clientHeight * 0.62;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      // The sticky anchor itself has zero height. Measure the painted lines.
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      const bottom = divider.getBoundingClientRect().bottom;
      const lineCounts = ['역할\u00a0설정', '음향\u00a0효과'].map((phrase) => {
        const start = element.textContent.indexOf(phrase);
        if (start < 0) return 0;
        range.setStart(element.firstChild!, start);
        range.setEnd(element.firstChild!, start + phrase.length);
        return range.getClientRects().length;
      });
      return {
        lineCounts,
        visible: text.height > 0 && text.bottom <= scroller.getBoundingClientRect().bottom,
        clearance: text.top - bottom,
        offset: element.getBoundingClientRect().top - bottom,
      };
    });
    expect(gap.visible).toBe(true);
    expect(gap.lineCounts).toEqual([1, 1]);
    expect(gap.offset).toBeCloseTo(40, 0);
    expect(gap.clearance).toBeGreaterThan(0);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(panel).toHaveCSS('padding-top', '0px');
  await page.setViewportSize(portrait);
  await page.evaluate(() => document.body.classList.replace('mode-youtube', 'mode-system-audio'));
  await expect(panel).toHaveCSS('padding-top', '0px');
  await expect(note).toHaveCSS('display', 'none');
  await expect(sharing).toHaveCSS('display', 'flex');
});
