/**
 * E2E: Chat System Tests
 *
 * Tests bidirectional chat between host and guest:
 * - Host sends message → guest receives
 * - Guest replies → host receives
 * - Chat drawer UI interaction
 */
import { test, expect } from '@playwright/test';
import type { DataConnection } from '../src/types/index.ts';
import {
  createHostGuestContexts,
  cleanupContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import { connectHostAndGuest, setupHostAndStart } from './helpers/setup-flow.ts';
import { openChatDrawer, sendChat, waitForChatMessage } from './helpers/wait.ts';

let pair: HostGuestPair;

test.describe('Chat System', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });

  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  test('host sends chat message and guest receives it', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openChatDrawer(pair.hostPage);

    await sendChat(pair.hostPage, 'Hello from host!');

    await waitForChatMessage(pair.hostPage, 'Hello from host!');

    await openChatDrawer(pair.guestPage);
    await waitForChatMessage(pair.guestPage, 'Hello from host!');
  });

  test('guest sends reply and host receives it', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openChatDrawer(pair.hostPage);
    await openChatDrawer(pair.guestPage);

    await sendChat(pair.guestPage, 'Reply from guest!');

    await waitForChatMessage(pair.guestPage, 'Reply from guest!');

    await waitForChatMessage(pair.hostPage, 'Reply from guest!');
  });

  test('known local send refusals retain ordinary and whisper drafts for an exact retry', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await openChatDrawer(pair.guestPage);
    for (const draft of ['Retained ordinary draft', '/w #0 Retained private draft']) {
      await pair.guestPage.locator('#chat-input').fill(draft);
      const before = await pair.guestPage.locator('.chat-bubble.mine').count();
      const rejected = await pair.guestPage.evaluate(() => {
        const getState = (
          window as unknown as {
            __MUSIXQUARE_GET_STATE__: (path: string) => DataConnection;
          }
        ).__MUSIXQUARE_GET_STATE__;
        const connection = getState('network.hostConn');
        const original = connection.send;
        let refusals = 0;
        connection.send = () => {
          refusals += 1;
          throw new DOMException('Controlled local send refusal', 'InvalidStateError');
        };
        try {
          document.getElementById('btn-chat-send')!.click();
        } finally {
          connection.send = original;
        }
        return refusals;
      });
      expect(rejected).toBe(1);
      await expect(pair.guestPage.locator('#chat-input')).toHaveText(draft);
      await expect(pair.guestPage.locator('.chat-bubble.mine')).toHaveCount(before);
      const text = draft.replace('/w #0 ', '');
      await expect(pair.hostPage.locator('#chat-messages')).not.toContainText(text);
      await pair.guestPage.locator('#btn-chat-send').click();
      await expect(pair.guestPage.locator('#chat-input')).toBeEmpty();
      await expect(pair.guestPage.locator('.chat-bubble.mine')).toHaveCount(before + 1);
      await waitForChatMessage(pair.hostPage, text);
    }
  });

  test('bidirectional chat exchange', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openChatDrawer(pair.hostPage);
    await openChatDrawer(pair.guestPage);

    await sendChat(pair.hostPage, 'Message 1 from host');
    await waitForChatMessage(pair.guestPage, 'Message 1 from host');

    await sendChat(pair.guestPage, 'Message 2 from guest');
    await waitForChatMessage(pair.hostPage, 'Message 2 from guest');

    await sendChat(pair.hostPage, 'Message 3 from host');
    await waitForChatMessage(pair.guestPage, 'Message 3 from host');

    const hostMessages = await pair.hostPage.evaluate(() => {
      const container = document.getElementById('chat-messages');
      return container?.textContent || '';
    });
    expect(hostMessages).toContain('Message 1 from host');
    expect(hostMessages).toContain('Message 2 from guest');
    expect(hostMessages).toContain('Message 3 from host');
  });

  test('the closed chat line shows a short message whole beside free room', async () => {
    const { hostPage: host, guestPage: guest } = pair;
    await connectHostAndGuest(host, guest);
    const messages = ['thanks', 'hello!', '좋아요', '감사합니다', 'good song', 'one more please'];
    for (const width of [320, 390]) {
      await host.setViewportSize({ width, height: 844 });
      const cut = await host.evaluate((texts) => {
        const bus = (
          window as unknown as {
            __MUSIXQUARE_BUS__: { emit(name: string, ...args: unknown[]): void };
          }
        ).__MUSIXQUARE_BUS__;
        return ['Minsu', 'DJ', '지은', 'Guest2'].flatMap((sender) =>
          texts.filter((text) => {
            bus.emit('chat:message-rendered', sender, text, false);
            const message = document.querySelector<HTMLElement>('.chat-preview-message')!;
            return message.scrollWidth > message.clientWidth;
          }),
        );
      }, messages);
      expect(cut, `${width}px`).toEqual([]);
    }
  });

  test('the date of a new day stands between two lines as wide as the settings dividers', async () => {
    const page = pair.hostPage;
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupHostAndStart(page);
    await openChatDrawer(page);
    await page.clock.setFixedTime(new Date('2026-12-31T12:00:00'));
    await sendChat(page, 'Last one this year');
    await waitForChatMessage(page, 'Last one this year');
    await page.clock.setFixedTime(new Date('2027-01-01T12:00:00'));
    await sendChat(page, 'Happy new year');
    await expect(page.locator('.chat-date')).toHaveText('Friday, January 1');

    const measure = () =>
      page.locator('.chat-date').evaluate(async (date) => {
        // A new message slides in.
        const moving = date.parentElement!.getAnimations({ subtree: true });
        await Promise.all(moving.map((animation) => animation.finished.catch(() => {})));
        const inset = (element: Element, panel: Element) => {
          const [inner, outer] = [element, panel].map((item) => item.getBoundingClientRect());
          return [inner!.left - outer!.left, outer!.right - inner!.right].map(Math.round);
        };
        const row = date.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(date);
        const words = range.getBoundingClientRect();
        const lines = ['::before', '::after'].map((side) => getComputedStyle(date, side));
        const [first, second] = lines.map((line) => parseFloat(line.width));
        return {
          above: Math.round(row.top - date.previousElementSibling!.getBoundingClientRect().bottom),
          below: Math.round(date.nextElementSibling!.getBoundingClientRect().top - row.bottom),
          inset: inset(date, date.parentElement!),
          between: [words.left - row.left - first!, row.right - words.right - second!].map(
            Math.round,
          ),
          // A box without height is centered on the words.
          lines: lines.map(
            (line) => `${line.height} ${line.borderTopWidth} ${line.borderTopColor}`,
          ),
          shortest: Math.min(first!, second!),
        };
      });

    const divider = await page.locator('#theme-section').evaluate(async (section) => {
      // The settings slide in when the room opens.
      const moving = section.getAnimations();
      await Promise.all(moving.map((animation) => animation.finished.catch(() => {})));
      const style = getComputedStyle(section);
      const [line, column] = [section, document.getElementById('tab-settings')!].map((element) =>
        element.getBoundingClientRect(),
      );
      return {
        inset: [line!.left - column!.left, column!.right - line!.right].map(Math.round),
        line: `0px ${style.borderBottomWidth} ${style.borderBottomColor}`,
      };
    });
    const desktop = await measure();
    expect(desktop).toMatchObject({
      above: 24,
      below: 12,
      inset: divider.inset,
      between: [12, 12],
    });
    expect(desktop.lines).toEqual([divider.line, divider.line]);

    // On a small phone a long date still leaves a line on each side of it.
    await page.setViewportSize({ width: 320, height: 700 });
    await openChatDrawer(page);
    const before = await page.locator('.chat-date').evaluate((date) => date.clientHeight);
    await page.locator('.chat-date').evaluate((date: HTMLElement) => {
      date.textContent = 'segunda-feira, 11 de dezembro';
      // As in the browsers of older TVs, which have no flex gaps.
      date.style.gap = '0';
    });
    const phone = await measure();
    expect(phone).toMatchObject({ above: 24, below: 12, inset: [24, 24], between: [12, 12] });
    expect(phone.shortest).toBeGreaterThan(20);
    expect(await page.locator('.chat-date').evaluate((date) => date.clientHeight)).toBe(before);
  });

  // Chromium on a computer has no Punjabi names for months and days.
  test('the date of a new day has its Punjabi names in every browser', async () => {
    const page = pair.hostPage;
    await setupHostAndStart(page);
    await page.locator('#btn-language-select').click();
    await page.locator('.language-option[data-lang="pa"]').click();
    await page.locator('#btn-language-dialog-done').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pa-IN');
    await openChatDrawer(page);
    await page.clock.setFixedTime(new Date('2026-12-31T12:00:00'));
    await sendChat(page, 'Last one this year');
    await waitForChatMessage(page, 'Last one this year');
    await page.clock.setFixedTime(new Date('2027-01-01T12:00:00'));
    await sendChat(page, 'Happy new year');
    await expect(page.locator('.chat-date')).toHaveText('ਸ਼ੁੱਕਰਵਾਰ, 1 ਜਨਵਰੀ');
  });

  for (const language of ['he', 'en']) {
    test(`${language} chat remains inside its drawer after sending mixed-direction text`, async ({}, testInfo) => {
      const { hostPage: host, guestPage: guest } = pair;
      await connectHostAndGuest(host, guest);
      await guest.locator('#btn-language-select').click();
      await guest.locator(`.language-option[data-lang="${language}"]`).click();
      await guest.locator('#btn-language-dialog-done').click();
      await openChatDrawer(host);
      await openChatDrawer(guest);
      const received = 'שלום חברים, מוזיקה טובה היום 🎵';
      const sent = 'مرحبا שלום — hello!';
      await sendChat(host, received);
      await waitForChatMessage(guest, received);
      await sendChat(guest, sent);
      await waitForChatMessage(host, sent);
      await expect(guest.locator('#chat-input')).toBeFocused();
      await expect
        .poll(() =>
          guest.locator('#chat-drawer').evaluate((drawer) => {
            const bounds = drawer.getBoundingClientRect();
            const content = [
              document.getElementById('chat-input')!,
              ...drawer.querySelectorAll('.chat-text'),
            ];
            return Math.max(
              ...content.map((element) => {
                const rect = element.getBoundingClientRect();
                return Math.max(bounds.left - rect.left, rect.right - bounds.right, 0);
              }),
            );
          }),
        )
        .toBeLessThanOrEqual(1);
      expect(await guest.locator('#chat-drawer').evaluate((drawer) => drawer.scrollLeft)).toBe(0);
      await guest.screenshot({
        path: testInfo.outputPath(`chat-${language}-after-send.png`),
        animations: 'disabled',
      });
    });
  }
});
