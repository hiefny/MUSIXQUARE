/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../i18n/index.ts', () => ({ t: vi.fn((key: string) => key) }));
vi.mock('../toast.ts', () => ({ showToast: vi.fn() }));
vi.mock('../../youtube/oembed.ts', () => ({ fetchOEmbedTitle: vi.fn(async () => null) }));

let renderer: typeof import('../chat-render.ts');
let dialog: typeof import('../dialog.ts');
let bus: typeof import('../../core/events.ts').bus;
let clearAllManagedTimers: typeof import('../../core/timers.ts').clearAllManagedTimers;
const service = (id: string) => ({ source: 'service' as const, id });
const banner = () => document.getElementById('chat-pinned-notice')!;
const noticeText = () => document.getElementById('chat-pinned-notice-text')!.textContent;
const noticeTime = () => document.getElementById('chat-pinned-notice-time')!.textContent;
const overlay = () => document.getElementById('dialog-overlay')!;
const dialogMessage = () => document.getElementById('dialog-message')!;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  document.body.innerHTML = `
    <div id="chat-drawer"></div>
    <div id="chat-messages"></div>
    <div id="chat-pinned-notice" hidden>
      <button id="btn-chat-notice-open" type="button">
        <span id="chat-pinned-notice-label"></span>
        <span id="chat-pinned-notice-time"></span>
        <span id="chat-pinned-notice-text"></span>
      </button>
      <button id="btn-chat-notice-close" type="button">Close</button>
    </div>
    <div id="dialog-overlay" aria-hidden="true">
      <div class="dialog-box" role="dialog">
        <h2 id="dialog-title"></h2>
        <p id="dialog-message"></p>
        <div class="dialog-actions adaptive-action-group">
          <button id="btn-dialog-secondary"></button>
          <button id="btn-dialog-ok"></button>
        </div>
      </div>
    </div>`;
  ({ bus } = await import('../../core/events.ts'));
  renderer = await import('../chat-render.ts');
  dialog = await import('../dialog.ts');
  ({ clearAllManagedTimers } = await import('../../core/timers.ts'));
});

afterEach(async () => {
  renderer.clearPinnedNotice();
  dialog.closeDialog('close');
  await vi.runOnlyPendingTimersAsync();
  clearAllManagedTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('pinned notice ownership and full-text dialog', () => {
  it('masks a room notice everywhere it shows while the filter is on, not a service notice', async () => {
    const { setState } = await import('../../core/state.ts');
    const { bus } = await import('../../core/events.ts');
    const rendered = vi.fn();
    bus.on('chat:message-rendered', rendered);
    const bannerText = () => document.getElementById('chat-pinned-notice-text')!.textContent;

    renderer.addNoticeChatMessage('HOST', '야 시발 뭐야');
    expect(bannerText()).toBe('야 시발 뭐야');

    setState('network.filterEnabled', true);
    renderer.addNoticeChatMessage('HOST', '야 시발 뭐야');
    expect(bannerText()).toBe('야 ** 뭐야');
    expect(rendered).toHaveBeenLastCalledWith(
      'HOST',
      '야 ** 뭐야',
      false,
      'notice',
      undefined,
      false,
    );
    renderer.showPinnedNotice();
    expect(dialogMessage().textContent).toBe('야 ** 뭐야');

    renderer.addNoticeChatMessage('MUSIXQUARE', 'shit', Date.now() + 1, service('A'));
    expect(bannerText()).toBe('shit');
  });

  it('withdraws only the matching service banner', () => {
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Service A', 123, service('A'));
    renderer.clearPinnedNotice('different');
    expect(banner().hidden).toBe(false);
    renderer.clearPinnedNotice('A');
    expect(banner().hidden).toBe(true);
    expect(banner().classList.contains('notice-attention-hint')).toBe(false);
    renderer.showPinnedNotice();
    expect(overlay().classList.contains('show')).toBe(false);
  });

  it('does not clear a newer room notice, even when its author uses the service name', () => {
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Service A', 123, service('A'));
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Human room notice', 456);
    renderer.clearPinnedNotice('A');
    expect(banner().hidden).toBe(false);
    expect(document.getElementById('chat-pinned-notice-text')?.textContent).toBe(
      'Human room notice',
    );
    renderer.showPinnedNotice();
    expect(dialogMessage().textContent).toBe('Human room notice');
  });

  it('ignores old-ID withdrawal after a new service notice replaces it', () => {
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Service A', 123, service('A'));
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Service B', 456, service('B'));
    renderer.clearPinnedNotice('A');
    expect(banner().hidden).toBe(false);
    expect(document.getElementById('chat-pinned-notice-text')?.textContent).toBe('Service B');
    renderer.clearPinnedNotice('B');
    expect(banner().hidden).toBe(true);
  });

  it('shows complete multiline user text safely and preserves the banner after reading', async () => {
    const sender = '<img src=x onerror=alert(1)>';
    const message = [
      'First line',
      'long text '.repeat(110),
      '<svg onload=alert(2)>',
      'Last line',
    ].join('\n');
    renderer.addNoticeChatMessage(sender, message, 123, service('A'));
    renderer.showPinnedNotice();
    expect(overlay().classList.contains('show')).toBe(true);
    expect(dialogMessage().textContent).toBe(message);
    expect(document.getElementById('dialog-title')?.textContent).toBe(
      `chat.cmd_notice_prefix · \u2068${sender}\u2069 · ${noticeTime()}`,
    );
    expect(document.querySelector('#chat-pinned-notice img, #chat-pinned-notice svg')).toBeNull();
    expect(document.querySelector('#dialog-overlay img, #dialog-overlay svg')).toBeNull();
    document.getElementById('btn-dialog-ok')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(overlay().classList.contains('show')).toBe(false);
    expect(banner().hidden).toBe(false);
    renderer.showPinnedNotice();
    expect(overlay().classList.contains('show')).toBe(true);
    expect(dialogMessage().textContent).toBe(message);
  });

  it('coalesces repeated open requests instead of queueing duplicate notice dialogs', async () => {
    renderer.addNoticeChatMessage('HOST', 'Only once');
    renderer.showPinnedNotice();
    renderer.showPinnedNotice();
    renderer.showPinnedNotice();
    document.getElementById('btn-dialog-ok')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(overlay().classList.contains('show')).toBe(false);
  });

  it.each(['replacement', 'withdrawal', 'local dismissal'])(
    '%s closes the active notice dialog without closing the unrelated dialog queued behind it',
    async (action) => {
      renderer.addNoticeChatMessage('MUSIXQUARE', 'Service A', 123, service('A'));
      renderer.showPinnedNotice();
      const unrelated = dialog.showDialog({ title: 'Unrelated', message: 'Keep this dialog' });
      if (action === 'replacement') {
        renderer.addNoticeChatMessage('HOST', 'Replacement room notice');
      } else if (action === 'withdrawal') {
        renderer.clearPinnedNotice('A');
      } else {
        renderer.clearPinnedNotice();
      }
      await vi.advanceTimersByTimeAsync(0);
      expect(overlay().classList.contains('show')).toBe(true);
      expect(document.getElementById('dialog-title')?.textContent).toBe('Unrelated');
      expect(dialogMessage().textContent).toBe('Keep this dialog');
      dialog.closeDialog('ok');
      await expect(unrelated).resolves.toMatchObject({ action: 'ok' });
    },
  );

  it('cancels a queued notice without closing the active unrelated dialog', async () => {
    const unrelated = dialog.showDialog({ title: 'Unrelated', message: 'Keep this dialog' });
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Queued A', 123, service('A'));
    renderer.showPinnedNotice();
    renderer.clearPinnedNotice('A');
    expect(overlay().classList.contains('show')).toBe(true);
    expect(dialogMessage().textContent).toBe('Keep this dialog');
    dialog.closeDialog('ok');
    await expect(unrelated).resolves.toMatchObject({ action: 'ok' });
    await vi.advanceTimersByTimeAsync(0);
    expect(overlay().classList.contains('show')).toBe(false);
  });

  it('keeps the newer notice dialog owned after the replaced dialog settles', async () => {
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Service A', 123, service('A'));
    renderer.showPinnedNotice();
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Service B', 456, service('B'));
    renderer.showPinnedNotice();
    await vi.advanceTimersByTimeAsync(0);
    renderer.clearPinnedNotice('A');
    expect(dialogMessage().textContent).toBe('Service B');
    expect(overlay().classList.contains('show')).toBe(true);
    renderer.clearPinnedNotice('B');
    expect(overlay().classList.contains('show')).toBe(false);
  });
});

describe('the X of the banner', () => {
  const title = () => document.getElementById('dialog-title')!.textContent;
  const button = (id: 'secondary' | 'ok') =>
    document.getElementById(`btn-dialog-${id}`) as HTMLButtonElement;
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const takeDown = vi.fn();
  beforeEach(() => takeDown.mockReset());

  it('closes at once for someone who cannot take the notice down, and for a service notice', () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven');
    renderer.dismissPinnedNotice(null);
    expect(banner().hidden).toBe(true);

    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', Date.now(), service('A'));
    renderer.dismissPinnedNotice(takeDown);
    expect(banner().hidden).toBe(true);
    expect(overlay().classList.contains('show')).toBe(false);
    expect(takeDown).not.toHaveBeenCalled();
  });

  it('asks once, with the grey answer first and in focus and the red one second', async () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven');
    renderer.dismissPinnedNotice(takeDown);
    renderer.dismissPinnedNotice(takeDown);
    await vi.runOnlyPendingTimersAsync();
    expect(banner().hidden).toBe(false);
    expect(title()).toBe('chat.notice_close_title');
    expect(dialogMessage().textContent).toBe('chat.notice_close_message');
    expect(button('secondary').textContent).toBe('chat.notice_close_here');
    expect(button('ok').textContent).toBe('chat.notice_close_everyone');
    expect(button('ok').classList).toContain('dialog-danger');
    expect(document.activeElement).toBe(button('secondary'));

    button('secondary').click();
    await settle();
    expect(banner().hidden).toBe(true);
    expect(takeDown).not.toHaveBeenCalled();
    expect(overlay().classList.contains('show')).toBe(false);
  });

  it('takes the notice down for everyone with the second answer', async () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven');
    renderer.dismissPinnedNotice(takeDown);
    button('ok').click();
    await settle();
    expect(takeDown).toHaveBeenCalledOnce();
    // The withdrawal closes the banner, not the answer: it may be refused.
    expect(banner().hidden).toBe(false);
  });

  it('keeps the notice when Back closes the question, and asks again', async () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven');
    renderer.dismissPinnedNotice(takeDown);
    dialog.closeDialog('back');
    await settle();
    expect(banner().hidden).toBe(false);
    expect(takeDown).not.toHaveBeenCalled();
    renderer.dismissPinnedNotice(takeDown);
    expect(overlay().classList.contains('show')).toBe(true);
  });

  it.each([
    ['a newer room notice', () => renderer.addNoticeChatMessage('HOST', 'We close at ten'), false],
    [
      'a service notice',
      () => renderer.addNoticeChatMessage('MUSIXQUARE', 'Soon', Date.now() + 1, service('A')),
      false,
    ],
    ['the withdrawal of this one', () => renderer.clearRoomPinnedNotice(), true],
  ])('closes the question without an answer after %s', async (_, change, hidden) => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven');
    renderer.dismissPinnedNotice(takeDown);
    change();
    expect(overlay().classList.contains('show')).toBe(false);
    await settle();
    expect(banner().hidden).toBe(hidden);
    expect(takeDown).not.toHaveBeenCalled();
  });

  it('leaves focus in the chat once the notice is gone', async () => {
    const drawer = document.getElementById('chat-drawer')!;
    drawer.tabIndex = -1;
    drawer.append(banner());
    renderer.addNoticeChatMessage('HOST', 'We close at eleven');
    document.getElementById('btn-chat-notice-close')!.focus();
    renderer.dismissPinnedNotice(renderer.clearRoomPinnedNotice);
    await vi.runOnlyPendingTimersAsync();
    button('ok').click();
    await settle();
    expect(banner().hidden).toBe(true);
    expect(document.activeElement).toBe(drawer);
  });
});

describe('one place for the room notice and the service notice', () => {
  const HOUR = 3_600_000;
  const now = () => Date.now();

  it('keeps a newer service notice when the older room notice arrives after it', () => {
    const rendered = vi.fn();
    bus.on('chat:message-rendered', rendered);
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now(), service('A'));
    renderer.restoreRoomNotice('HOST', 'We close at eleven', now() - HOUR);
    expect(noticeText()).toBe('Maintenance soon');
    expect(rendered).toHaveBeenCalledOnce();

    // Nobody saw it on this device yet, so it is announced once more, as late.
    renderer.clearPinnedNotice('A');
    expect(banner().hidden).toBe(false);
    expect(noticeText()).toBe('We close at eleven');
    expect(rendered).toHaveBeenCalledTimes(2);
    expect(rendered).toHaveBeenLastCalledWith(
      'HOST',
      'We close at eleven',
      false,
      'notice',
      undefined,
      true,
    );
  });

  it('keeps a newer room notice when the older service notice arrives after it', () => {
    renderer.restoreRoomNotice('HOST', 'We close at eleven', now());
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now() - HOUR, service('A'));
    expect(noticeText()).toBe('We close at eleven');
    expect(renderer.isServiceNoticeCovered('A')).toBe(true);
    renderer.clearRoomPinnedNotice();
    expect(noticeText()).toBe('Maintenance soon');
    expect(renderer.isServiceNoticeCovered('A')).toBe(false);
  });

  it('shows a room notice posted just now although its clock is behind', () => {
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now(), service('A'));
    renderer.addNoticeChatMessage('HOST', 'Second set at nine', now() - HOUR);
    expect(noticeText()).toBe('Second set at nine');
  });

  it('does not bring a closed notice back', () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven', now() - HOUR);
    renderer.clearPinnedNotice();
    expect(banner().hidden).toBe(true);
    renderer.restoreRoomNotice('HOST', 'We close at eleven', now() - HOUR);
    expect(banner().hidden).toBe(true);
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now(), service('A'));
    renderer.clearPinnedNotice('A');
    expect(banner().hidden).toBe(true);
  });

  it('shows an older service notice when the newer room notice is closed', () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven', now());
    renderer.clearPinnedNotice();
    const rendered = vi.fn();
    bus.on('chat:message-rendered', rendered);
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now() - HOUR, service('A'));
    expect(banner().hidden).toBe(false);
    expect(noticeText()).toBe('Maintenance soon');
    expect(renderer.isServiceNoticeCovered('A')).toBe(false);
    expect(rendered).toHaveBeenCalledOnce();

    renderer.clearPinnedNotice('A');
    expect(banner().hidden).toBe(true);
  });

  it('shows an older room notice when the newer service notice is closed', () => {
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now(), service('A'));
    renderer.clearPinnedNotice();
    renderer.restoreRoomNotice('HOST', 'We close at eleven', now() - HOUR);
    expect(banner().hidden).toBe(false);
    expect(noticeText()).toBe('We close at eleven');
  });

  it('goes on to a notice that was never shown when the one above it is closed', () => {
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now(), service('A'));
    renderer.restoreRoomNotice('HOST', 'We close at eleven', now() - HOUR);
    renderer.clearPinnedNotice();
    expect(banner().hidden).toBe(false);
    expect(noticeText()).toBe('We close at eleven');
    renderer.clearPinnedNotice();
    expect(banner().hidden).toBe(true);
    renderer.clearPinnedNotice('A');
    expect(banner().hidden).toBe(true);
  });

  it('leaves the banner empty when the notice below was already shown', () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven', now() - HOUR);
    renderer.addNoticeChatMessage('MUSIXQUARE', 'Maintenance soon', now(), service('A'));
    renderer.clearPinnedNotice();
    expect(banner().hidden).toBe(true);
  });

  it('does not announce a notice again that this device already shows', () => {
    renderer.addNoticeChatMessage('HOST', 'We close at eleven', now());
    const rendered = vi.fn();
    bus.on('chat:message-rendered', rendered);
    renderer.restoreRoomNotice('Host tablet', 'We close at eleven', now() + 40);
    expect(rendered).not.toHaveBeenCalled();
    renderer.addNoticeChatMessage('HOST', 'We close at eleven', now() + 80);
    expect(rendered).toHaveBeenCalledOnce();
  });
});

describe('dates in the chat', () => {
  // Fake timers put an Intl of their own in front of this one, the browser's.
  // Its `format` is a getter, which the type does not say.
  const browserDates = Intl.DateTimeFormat.prototype as { format: unknown };
  const dates = () =>
    [...document.querySelectorAll('.chat-date')].map((element) => element.textContent);

  beforeEach(() => {
    document.documentElement.lang = 'en';
    vi.setSystemTime(new Date(2026, 11, 24, 21, 5));
  });

  it('adds the date to a notice that is still up on the next day', () => {
    renderer.addNoticeChatMessage('HOST', 'We close at nine today', Date.now());
    expect(noticeTime()).toBe('21:05');
    vi.advanceTimersByTime(3 * 3_600_000);
    expect(noticeTime()).toBe('\u2068Dec 24\u2069 21:05');
    renderer.showPinnedNotice();
    expect(document.getElementById('dialog-title')?.textContent).toContain('Dec 24');
  });

  it('puts one date in front of the first message of a new day', () => {
    renderer.addChatMessage('Minsu', 'yesterday', false, undefined, undefined, 'minsu');
    renderer.addChatMessage('Minsu', 'yesterday too', false, undefined, undefined, 'minsu');
    expect(dates()).toEqual([]);
    vi.setSystemTime(new Date(2026, 11, 25, 21, 5));
    renderer.addChatMessage('Minsu', 'today', false, undefined, undefined, 'minsu');
    renderer.addWhisperMessage('Minsu', 'psst', false);
    expect(dates()).toEqual(['Friday, December 25']);

    // The same person at the same minute of another day is another group, and
    // the message of the day before keeps its time.
    const messages = document.getElementById('chat-messages')!;
    expect([...messages.children].map((element) => element.classList[0])).toEqual([
      'chat-group',
      'chat-date',
      'chat-group',
      'chat-group',
    ]);
    expect(messages.children[0]!.querySelector('.chat-time')).not.toBeNull();
    expect(document.querySelector('.chat-date')?.getAttribute('aria-live')).toBe('off');
  });

  it('writes Punjabi dates without the names of the browser, which may have none', () => {
    document.documentElement.lang = 'pa-IN';
    // Chrome and Edge on a computer write this.
    vi.spyOn(browserDates, 'format', 'get').mockReturnValue(() => 'M12 25, Fri');
    expect(new Intl.DateTimeFormat('pa-IN').format()).toBe('M12 25, Fri');
    renderer.addNoticeChatMessage('HOST', 'We close at nine today', Date.now());
    renderer.addChatMessage('Minsu', 'yesterday', false);
    vi.setSystemTime(new Date(2026, 11, 25, 21, 5));
    renderer.addChatMessage('Minsu', 'today', false);
    renderer.showPinnedNotice();
    expect(dates()).toEqual(['ਸ਼ੁੱਕਰਵਾਰ, 25 ਦਸੰਬਰ']);
    expect(document.getElementById('dialog-title')?.textContent).toContain(
      '\u206824 ਦਸੰ\u2069 21:05',
    );
  });

  it('starts a cleared chat without a date and counts dates as no messages', () => {
    renderer.addChatMessage('Minsu', 'yesterday', false);
    document.getElementById('chat-messages')!.replaceChildren();
    vi.setSystemTime(new Date(2026, 11, 25, 9, 0));
    for (let index = 0; index < 150; index += 1) {
      renderer.addChatMessage(`Guest ${index}`, 'one', false);
    }
    expect(dates()).toEqual([]);
    vi.setSystemTime(new Date(2026, 11, 26, 9, 0));
    renderer.addChatMessage('Minsu', 'two', false);
    vi.setSystemTime(new Date(2026, 11, 27, 9, 0));
    for (let index = 0; index < 49; index += 1) {
      renderer.addChatMessage(`Guest ${index}`, 'three', false);
    }
    expect(document.querySelectorAll('.chat-row')).toHaveLength(200);
    expect(dates()).toHaveLength(2);
    // The rows of a day that is gone take their date with them.
    for (let index = 0; index < 151; index += 1) {
      renderer.addChatMessage(`Late ${index}`, 'four', false);
    }
    expect(document.querySelectorAll('.chat-row')).toHaveLength(200);
    expect(dates()).toEqual(['Sunday, December 27']);
  });
});
