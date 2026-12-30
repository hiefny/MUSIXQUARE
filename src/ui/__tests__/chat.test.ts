/**
 * @vitest-environment jsdom
 */
import { describe, it, onTestFinished, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHAT_LIMIT_FLASH_HOLD_MS as HOLD } from '../../chat/message-length.ts';
import { MSG } from '../../core/constants.ts';
import { DESKTOP_LAYOUT_QUERY } from '../../core/layout-breakpoints.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { sendToHost } from '../../network/peer.ts';
import type { ConnectedPeer, DataConnection } from '../../types/index.ts';
import { showToast } from '../toast.ts';
import { t } from '../../i18n/index.ts';
import type { ScreensaverEntry } from '../screensaver-entry.ts';
import {
  __resetModalStackForTests,
  offerBackToTopWindow,
  syncOverlayState,
  whenBackSurfaceSettled,
} from '../dom.ts';

interface ProRealtimeTestPayload {
  kind?: string;
  text?: string;
  botRequestId?: string;
}

const requestActiveProRoomBotCommand = vi.hoisted(() => vi.fn());
const proRealtimeMocks = vi.hoisted(() => ({
  send: vi.fn<(channel: string, payload: ProRealtimeTestPayload) => boolean>(() => true),
}));
const botProtocolMocks = vi.hoisted(() => ({
  beginLocalBotChatRequest: vi.fn(() => true),
  publishBotChatResult: vi.fn(() => true),
  rememberPinnedNotice: vi.fn(),
}));
const playerTransportMocks = vi.hoisted(() => ({
  seekTo: vi.fn(),
  getCurrentTrackLength: vi.fn(() => 0),
}));
const screensaverMocks = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../screensaver.ts', () => ({ openScreensaver: screensaverMocks.open }));

const defaultMediaQueryList = {
  matches: false,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
} as unknown as MediaQueryList;
window.matchMedia = window.matchMedia || vi.fn().mockReturnValue(defaultMediaQueryList);

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string) => key),
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  sendToHost: vi.fn(),
}));

vi.mock('../../network/protocol.ts', () => ({
  registerHandlers: vi.fn(),
}));

vi.mock('../../chat/protocol.ts', () => ({
  beginLocalBotChatRequest: botProtocolMocks.beginLocalBotChatRequest,
  publishBotChatResult: botProtocolMocks.publishBotChatResult,
  rememberPinnedNotice: botProtocolMocks.rememberPinnedNotice,
  chatSendWaitSeconds: () => 0,
  withdrawLatestPinnedNotice: vi.fn(),
  isNoticeOff: (text: string) => text.trim().toLowerCase() === 'off',
  noteChatSentToHost: vi.fn(),
  registerChatProtocolHandlers: vi.fn(),
}));

vi.mock('../../pro-room/runtime.ts', () => ({
  requestActiveProRoomBotCommand,
}));

vi.mock('../../pro-room/realtime-sender.ts', () => ({
  sendProRoomRealtime: proRealtimeMocks.send,
}));

vi.mock('../toast.ts', () => ({
  showToast: vi.fn(),
}));

vi.mock('../player-controls.ts', () => ({
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
}));

vi.mock('../../player/transport.ts', () => ({
  seekTo: playerTransportMocks.seekTo,
  getCurrentTrackLength: playerTransportMocks.getCurrentTrackLength,
}));

// Chat title timers call the oEmbed leaf directly; isolate them from network
// access and from timers that could outlive a test.
vi.mock('../../youtube/oembed.ts', () => ({
  fetchOEmbedTitle: vi.fn(async () => 'Mock Title'),
}));

function expectFontClasses(element: Element | null | undefined, ...classes: string[]): void {
  expect(element).not.toBeNull();
  for (const className of classes) {
    expect(element?.classList.contains(className)).toBe(true);
  }
}

beforeEach(() => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
  // spyOn(window, 'matchMedia') returns this same vi.fn, so restoreAllMocks
  // cannot undo a test's override; put the shared default back explicitly.
  vi.mocked(window.matchMedia).mockReturnValue(defaultMediaQueryList);
  screensaverMocks.open.mockImplementation((entry: ScreensaverEntry) => entry.release());
  requestActiveProRoomBotCommand.mockReset();
  proRealtimeMocks.send.mockReset();
  proRealtimeMocks.send.mockReturnValue(true);
  botProtocolMocks.beginLocalBotChatRequest.mockReturnValue(true);
  document.body.innerHTML = '';
});

afterEach(() => {
  // chat.ts loads once per file: reset its unread count and pinned notices
  // while this test's listeners are still registered.
  bus.emit('chat:clear-all');
  clearAllManagedTimers();
  vi.restoreAllMocks();
});

/** One connected guest of this host; returns what the host sends to it. */
function connectGuest() {
  const send = vi.fn();
  setState('network.connectedPeers', [
    {
      id: 'guest-connected',
      slot: 1,
      label: 'Peer 1',
      conn: { peer: 'guest-connected', open: true, send } as unknown as DataConnection,
      isOp: false,
      status: 'connected',
      connectionType: 'local',
      isDataTarget: true,
      joinOrder: 1,
      lastHeartbeat: 0,
      preloadedQueueItemIds: new Set(),
    },
  ]);
  return send;
}

describe('Chat Module', () => {
  it('requests fullscreen within command dispatch before the lazy host resolves', async () => {
    setState('setup.sessionStarted', true);
    const request = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: request,
    });
    try {
      const { initChat } = await import('../chat.ts');
      initChat();
      bus.emit('ui:open-screensaver');
      bus.emit('ui:open-screensaver');
      expect(request).toHaveBeenCalledOnce();
      expect(screensaverMocks.open).not.toHaveBeenCalled();
      await vi.dynamicImportSettled();
      expect(screensaverMocks.open).toHaveBeenCalledOnce();
    } finally {
      Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
    }
  });

  it.each(['no-session', 'youtube', 'youtube-track'] as const)(
    'does not request fullscreen for %s',
    async (reason) => {
      setState('setup.sessionStarted', reason !== 'no-session');
      if (reason === 'youtube') setState('playback.mode', 'youtube');
      if (reason === 'youtube-track')
        setState('player.currentTrackMeta', { type: 'youtube', name: 'Video' });
      const request = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(document.documentElement, 'requestFullscreen', {
        configurable: true,
        value: request,
      });
      try {
        const { initChat } = await import('../chat.ts');
        initChat();
        bus.emit('ui:open-screensaver');
        await vi.dynamicImportSettled();
        expect(request).not.toHaveBeenCalled();
        expect(screensaverMocks.open).not.toHaveBeenCalled();
      } finally {
        Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
      }
    },
  );
  it('lazily opens the screensaver only after its local command intent', async () => {
    setState('setup.sessionStarted', true);
    const { initChat } = await import('../chat.ts');
    initChat();
    expect(screensaverMocks.open).not.toHaveBeenCalled();
    bus.emit('ui:open-screensaver');
    await vi.dynamicImportSettled();
    expect(screensaverMocks.open).toHaveBeenCalledOnce();
  });

  it.each([
    ['asks for a refresh when the screensaver cannot be loaded', false, 1],
    ['stays silent when Escape gave a failing screensaver up', true, 0],
  ] as const)('%s', async (_name, giveUp, reports) => {
    vi.doMock('../screensaver.ts', () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    try {
      setState('setup.sessionStarted', true);
      const { initChat } = await import('../chat.ts');
      initChat();
      const failures: unknown[][] = [];
      bus.on('app:lazy-feature-load-failed', (...failure) => failures.push(failure));
      bus.emit('ui:open-screensaver');
      if (giveUp) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await vi.dynamicImportSettled();
      expect(failures).toHaveLength(reports);
      if (reports) expect(failures[0]?.[0]).toBe('screensaver');
      expect(screensaverMocks.open).not.toHaveBeenCalled();
    } finally {
      vi.doMock('../screensaver.ts', () => ({ openScreensaver: screensaverMocks.open }));
    }
  });

  it('names a screensaver that fails to open in the chosen language', async () => {
    screensaverMocks.open.mockImplementationOnce(() => {
      throw new Error('canvas unavailable');
    });
    setState('setup.sessionStarted', true);
    const { initChat } = await import('../chat.ts');
    initChat();
    vi.mocked(t).mockClear();
    bus.emit('ui:open-screensaver');
    await vi.dynamicImportSettled();
    expect(vi.mocked(t)).toHaveBeenCalledWith('error.load_failed', { msg: 'screensaver.name' });
  });

  it.each<[string, () => void]>([
    ['another tab', () => bus.emit('ui:tab-changed', 'playlist')],
    [
      'another window',
      () => {
        document.body.insertAdjacentHTML(
          'beforeend',
          '<div id="youtube-url-overlay" class="active"></div>',
        );
        syncOverlayState();
      },
    ],
  ])('does not cover %s with a late-loaded screensaver', async (_name, goElsewhere) => {
    setState('setup.sessionStarted', true);
    const { initChat } = await import('../chat.ts');
    initChat();
    bus.emit('ui:open-screensaver');
    goElsewhere();
    await vi.dynamicImportSettled();
    expect(screensaverMocks.open).not.toHaveBeenCalled();
    document.getElementById('youtube-url-overlay')?.remove();
    syncOverlayState();

    bus.emit('ui:open-screensaver');
    await vi.dynamicImportSettled();
    expect(screensaverMocks.open).toHaveBeenCalledOnce();
  });

  it('does not open a late-loaded screensaver after the session ends', async () => {
    setState('setup.sessionStarted', true);
    const { initChat } = await import('../chat.ts');
    initChat();
    bus.emit('ui:open-screensaver');
    setState('setup.sessionStarted', false);
    await vi.dynamicImportSettled();
    expect(screensaverMocks.open).not.toHaveBeenCalled();
  });
  it.each([0, 1, 2])(
    'handles command suggestion mouse button %s without losing draft intent',
    async (button) => {
      const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
      document.body.innerHTML = page.body.innerHTML;
      setState('network.appRole', 'host');
      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const drawer = document.getElementById('chat-drawer')!;
      if (!drawer.classList.contains('open')) toggleChatDrawer();
      try {
        const input = document.getElementById('chat-input')!;
        input.focus();
        input.textContent = '/';
        const selection = window.getSelection()!;
        const caret = document.createRange();
        caret.setStart(input.firstChild!, 1);
        caret.collapse(true);
        selection.removeAllRanges();
        selection.addRange(caret);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const suggest = document.getElementById('chat-command-suggestions')!;
        const options = suggest.querySelectorAll<HTMLElement>('[role="option"]');
        expect(options.length).toBeGreaterThan(1);
        expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
        const draftNode = input.firstChild;
        expect(options[1].querySelector('.chat-cmd-usage')!.textContent).toBe('chat.cmd_u_users');
        const press = new MouseEvent('mousedown', {
          button,
          buttons: button === 0 ? 1 : button === 1 ? 4 : 2,
          bubbles: true,
          cancelable: true,
        });
        options[1].querySelector('.chat-cmd-usage')!.dispatchEvent(press);

        expect(sendToHost).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(input);
        if (button === 0) {
          expect(input.textContent).toBe('/users ');
          expect(input.getAttribute('aria-expanded')).toBe('false');
          expect(input.hasAttribute('aria-activedescendant')).toBe(false);
          expect(suggest.hidden).toBe(true);
          expect(press.defaultPrevented).toBe(true);
        } else {
          expect(input.textContent).toBe('/');
          expect(input.getAttribute('aria-expanded')).toBe('true');
          expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
          expect(options[0].getAttribute('aria-selected')).toBe('true');
          expect(options[1].getAttribute('aria-selected')).toBe('false');
          expect(suggest.hidden).toBe(false);
          expect(selection.anchorNode).toBe(draftNode);
          expect(selection.anchorOffset).toBe(1);
          expect(press.defaultPrevented).toBe(false);
        }
      } finally {
        if (drawer.classList.contains('open')) toggleChatDrawer();
      }
    },
  );

  it.each([1, 2])('preserves the unsent draft on pointer button %s', async (button) => {
    const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.innerHTML = page.body.innerHTML;
    setState('network.appRole', 'guest');
    setState('network.myId', 'pointer-guest');
    setState('network.hostConn', { open: true, peer: 'pointer-host' } as DataConnection);
    const { initChat } = await import('../chat.ts');
    initChat();
    const input = document.getElementById('chat-input')!;
    const draft = `Unsent pointer draft ${button}`;
    input.textContent = draft;
    const press = new MouseEvent('pointerdown', {
      button,
      buttons: button === 1 ? 4 : 2,
      bubbles: true,
      cancelable: true,
    });
    document.getElementById('btn-chat-send')!.dispatchEvent(press);

    expect(sendToHost).not.toHaveBeenCalled();
    expect(input.textContent).toBe(draft);
    expect(press.defaultPrevented).toBe(false);
  });

  it.each(['pointer', 'keyboard'])(
    'keeps the normal %s send activation and synchronous editor reset',
    async (activation) => {
      const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
      document.body.innerHTML = page.body.innerHTML;
      setState('network.appRole', 'guest');
      setState('network.myId', 'pointer-guest');
      setState('network.hostConn', { open: true, peer: 'pointer-host' } as DataConnection);
      const { initChat } = await import('../chat.ts');
      initChat();
      const input = document.getElementById('chat-input')!;
      for (const pointerType of activation === 'pointer' ? ['mouse', 'touch'] : ['keyboard']) {
        const draft = `Send activation ${pointerType}`;
        input.textContent = draft;
        const press = new MouseEvent(activation === 'pointer' ? 'pointerdown' : 'click', {
          button: 0,
          detail: activation === 'pointer' ? 1 : 0,
          bubbles: true,
          cancelable: true,
        });
        // PointerEvent inherits MouseEvent; jsdom represents its native
        // mouse/touch button properties at this listener boundary.
        if (activation === 'pointer')
          Object.defineProperty(press, 'pointerType', { value: pointerType });
        const previousCalls = vi.mocked(sendToHost).mock.calls.length;
        document.getElementById('btn-chat-send')!.dispatchEvent(press);

        expect(sendToHost).toHaveBeenCalledTimes(previousCalls + 1);
        expect(sendToHost).toHaveBeenLastCalledWith(expect.objectContaining({ text: draft }));
        expect(input.textContent).toBe('');
        expect(press.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(input);
      }
    },
  );

  it.each([false, true])(
    'keeps command completion focus in the actual mobile editor (Shift=%s)',
    async (shiftKey) => {
      const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
      document.body.innerHTML = page.body.innerHTML;
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');
      setState('network.appRole', 'host');
      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const drawer = document.getElementById('chat-drawer')!;
      if (!drawer.classList.contains('open')) toggleChatDrawer();
      try {
        const input = document.getElementById('chat-input')!;
        input.focus();
        input.textContent = '/';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(input.getAttribute('aria-expanded')).toBe('true');
        const complete = new KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey,
          bubbles: true,
          cancelable: true,
        });
        input.dispatchEvent(complete);
        expect(complete.defaultPrevented).toBe(true);
        expect(input.textContent).toMatch(/^\/\w+ $/);
        expect(input.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(input);

        // Once completion closes, the next ordinary Tab belongs to the modal.
        input.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Tab',
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(document.activeElement).toBe(document.getElementById('btn-chat-send'));
      } finally {
        if (drawer.classList.contains('open')) toggleChatDrawer();
        document.documentElement.style.removeProperty('--app-height');
      }
    },
  );

  it('keeps a background drawer open when a later account dialog owns Escape', async () => {
    document.body.innerHTML = `
      <div id="chat-drawer" tabindex="-1"><div class="chat-drawer-header"></div></div>
      <div id="dialog-overlay"><h2 id="dialog-title"></h2><div id="dialog-message"></div>
        <button id="btn-dialog-ok"></button><button id="btn-dialog-secondary"></button></div>`;
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
    const { initChat, toggleChatDrawer } = await import('../chat.ts');
    const { showDialog, closeDialog } = await import('../dialog.ts');
    initChat();
    const drawer = document.getElementById('chat-drawer')!;
    if (!drawer.classList.contains('open')) toggleChatDrawer();
    const pending = showDialog({ title: 'Nickname', message: 'Complete your profile' });
    try {
      expect(drawer.hasAttribute('inert')).toBe(true);
      const ok = document.getElementById('btn-dialog-ok')!;
      ok.focus();
      ok.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
      );
      expect(document.activeElement).toBe(ok);
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      document.getElementById('btn-dialog-ok')!.dispatchEvent(escape);
      // Escape is Back (owner decision 2026-10-28): it closes only the top
      // window, the dialog, and leaves the drawer below it open.
      expect(escape.defaultPrevented).toBe(true);
      expect(await pending).toEqual({ action: 'back' });
      expect(drawer.classList.contains('open')).toBe(true);
      expect(document.getElementById('dialog-overlay')?.classList.contains('show')).toBe(false);
    } finally {
      closeDialog();
      await pending;
      if (drawer.classList.contains('open')) toggleChatDrawer();
    }
  });
  it.each(['local command', 'ordinary fallback', 'ordinary dummy'] as const)(
    'preserves synchronous truncation, editor reset and focus order for %s',
    async (mode) => {
      document.body.innerHTML =
        '<div id="chat-messages"></div><div id="chat-input" contenteditable="true"></div>' +
        (mode === 'ordinary dummy' ? '<input id="chat-ime-dummy">' : '');
      const input = document.getElementById('chat-input') as HTMLDivElement;
      input.textContent = (mode === 'local command' ? '/notice ' : `${mode} `) + 'x'.repeat(501);
      setState('network.appRole', 'host');
      const { sendChatMessage } = await import('../chat.ts');
      const order: string[] = [];
      let editable = 'true';
      Object.defineProperties(input, {
        contentEditable: {
          configurable: true,
          get: () => editable,
          set: (value: string) => {
            editable = value;
            order.push(`editable:${value}`);
          },
        },
        offsetHeight: {
          configurable: true,
          get: () => {
            order.push('reflow');
            return 0;
          },
        },
      });
      const replaceChildren = input.replaceChildren.bind(input);
      vi.spyOn(input, 'replaceChildren').mockImplementation((...nodes) => {
        order.push('clear');
        replaceChildren(...nodes);
      });
      vi.spyOn(input, 'focus').mockImplementation(() => order.push('focus'));
      const dummy = document.getElementById('chat-ime-dummy');
      if (dummy) vi.spyOn(dummy, 'focus').mockImplementation(() => order.push('dummy-focus'));
      input.addEventListener('input', () => {
        expect(input.textContent).toBe('');
        expect(input.contentEditable).toBe('true');
        order.push('input');
      });
      vi.mocked(showToast).mockImplementation((message) => {
        if (message === 'chat.msg_truncated') order.push('truncate');
        return 0;
      });
      try {
        sendChatMessage();
        const reset = ['editable:false', 'clear', 'reflow', 'editable:true'];
        expect(order).toEqual(
          mode === 'local command'
            ? // The composer has the focus before the command runs; one that did
              // not run keeps both its text and the focus.
              ['truncate', 'focus', ...reset, 'input']
            : mode === 'ordinary fallback'
              ? ['truncate', ...reset, 'focus', 'input']
              : ['truncate', 'dummy-focus', 'clear', 'focus', 'input'],
        );
        if (dummy) {
          expect(dummy.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
          expect(input.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
        }
      } finally {
        vi.mocked(showToast).mockReset();
      }
    },
  );

  describe('composer clears through the editing commands', () => {
    interface EditingCall {
      command: string;
      value: string | undefined;
      /** The text the selection covered when the command ran. */
      selected: string;
      /** The focused element's id when the command ran. */
      active: string;
      /** The editing host's contentEditable when the command ran. */
      editable: string | null;
    }

    /**
     * jsdom has no contentEditable property: the app's writes land as a plain
     * property, so read that first and the attribute otherwise.
     */
    function editableOf(host: HTMLElement): string | null {
      const written = (host as { contentEditable?: unknown }).contentEditable;
      return typeof written === 'string' ? written : host.getAttribute('contenteditable');
    }

    let savedExecCommand: PropertyDescriptor | undefined;

    beforeEach(() => {
      savedExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
    });

    afterEach(() => {
      if (savedExecCommand) Object.defineProperty(document, 'execCommand', savedExecCommand);
      else Reflect.deleteProperty(document, 'execCommand');
    });

    /**
     * A browser's editing commands, as jsdom has none: 'apply' edits the
     * selection and fires the trusted input a browser would, 'refuse' returns
     * false, 'throw' throws, 'noop' reports success without editing. Like a
     * browser, it refuses where the host is not editable (a muted composer).
     */
    function installEditingCommands(mode: 'apply' | 'refuse' | 'throw' | 'noop' = 'apply') {
      const calls: EditingCall[] = [];
      const execCommand = vi.fn((command: string, _showUi?: boolean, value?: string): boolean => {
        const selection = window.getSelection();
        const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
        const container = range?.commonAncestorContainer ?? null;
        const element =
          container instanceof Element ? container : (container?.parentElement ?? null);
        const host = element?.closest<HTMLElement>('[contenteditable]') ?? null;
        calls.push({
          command,
          value,
          selected: range?.toString() ?? '',
          active: (document.activeElement as HTMLElement | null)?.id ?? '',
          editable: host ? editableOf(host) : null,
        });
        if (mode === 'refuse' || !range || !host) return false;
        if (editableOf(host) === 'false') return false;
        if (mode === 'throw') throw new DOMException('refused', 'InvalidStateError');
        if (mode === 'noop') return true;
        range.deleteContents();
        if (command === 'insertText' && value) {
          const node = document.createTextNode(value);
          range.insertNode(node);
          range.setStartAfter(node);
          range.collapse(true);
          selection!.removeAllRanges();
          selection!.addRange(range);
        }
        host.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: command === 'delete' ? 'deleteContentBackward' : 'insertText',
            data: command === 'insertText' ? (value ?? null) : null,
          }),
        );
        return true;
      });
      Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
      return { execCommand, calls };
    }

    /** The app's own markup, with initChat run and the composer holding `draft`. */
    async function mountAppComposer(draft: string) {
      const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
      document.body.innerHTML = page.body.innerHTML;
      setState('network.appRole', 'host');
      const chat = await import('../chat.ts');
      chat.initChat();
      const input = document.getElementById('chat-input') as HTMLDivElement;
      const dummy = document.getElementById('chat-ime-dummy') as HTMLInputElement;
      input.focus();
      input.textContent = draft;
      return { ...chat, input, dummy };
    }

    function callOrder(mock: { mock: { invocationCallOrder: number[] } }): number[] {
      return mock.mock.invocationCallOrder;
    }

    it('empties a sent message as one edit before the dummy hand-off', async () => {
      const { sendChatMessage, input, dummy } = await mountAppComposer('hello there');
      const { execCommand, calls } = installEditingCommands();
      const clear = vi.spyOn(input, 'replaceChildren');
      const dummyFocus = vi.spyOn(dummy, 'focus');
      const inputFocus = vi.spyOn(input, 'focus');
      const textAtDummyFocus: string[] = [];
      dummy.addEventListener('focus', () => textAtDummyFocus.push(input.textContent ?? ''));

      sendChatMessage();

      expect(calls).toEqual([
        {
          command: 'delete',
          value: undefined,
          selected: 'hello there',
          active: 'chat-input',
          editable: 'true',
        },
      ]);
      expect(clear).not.toHaveBeenCalled();
      expect(input.textContent).toBe('');
      expect(input.innerHTML).toBe('');
      // The clear comes first; the hand-off then finds an empty composer.
      expect(textAtDummyFocus).toEqual(['']);
      expect(dummyFocus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
      expect(inputFocus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
      expect(callOrder(execCommand)[0]).toBeLessThan(callOrder(dummyFocus)[0]!);
      expect(callOrder(dummyFocus)[0]).toBeLessThan(callOrder(inputFocus)[0]!);
      expect(document.activeElement).toBe(input);
      // The caret sits in the empty composer, which ends the delete's typing step.
      const selection = window.getSelection()!;
      expect(selection.rangeCount).toBe(1);
      expect(selection.getRangeAt(0).collapsed).toBe(true);
      expect(input.contains(selection.anchorNode)).toBe(true);
    });

    it.each(['refuse', 'throw', 'noop'] as const)(
      'clears directly inside the hand-off when the command does not (%s)',
      async (mode) => {
        // A draft of its own: the same text sent again within 500 ms is dropped.
        const { sendChatMessage, input, dummy } = await mountAppComposer(`still here (${mode})`);
        const { calls } = installEditingCommands(mode);
        const order: string[] = [];
        const replaceChildren = input.replaceChildren.bind(input);
        vi.spyOn(input, 'replaceChildren').mockImplementation((...nodes) => {
          order.push('clear');
          replaceChildren(...nodes);
        });
        const focusDummy = dummy.focus.bind(dummy);
        vi.spyOn(dummy, 'focus').mockImplementation((options) => {
          order.push('dummy-focus');
          focusDummy(options);
        });
        const focusInput = input.focus.bind(input);
        vi.spyOn(input, 'focus').mockImplementation((options) => {
          order.push('focus');
          focusInput(options);
        });

        expect(() => sendChatMessage()).not.toThrow();

        expect(calls.map((call) => call.command)).toEqual(['delete']);
        expect(order).toEqual(['dummy-focus', 'clear', 'focus']);
        expect(input.textContent).toBe('');
        expect(document.activeElement).toBe(input);
      },
    );

    it('clears through the command when the send button is pressed from the keyboard', async () => {
      const { input } = await mountAppComposer('from the button');
      const { calls } = installEditingCommands();
      const sendButton = document.getElementById('btn-chat-send')!;
      sendButton.focus();
      expect(document.activeElement).toBe(sendButton);

      sendButton.dispatchEvent(
        new MouseEvent('click', { button: 0, detail: 0, bubbles: true, cancelable: true }),
      );

      expect(calls).toEqual([
        expect.objectContaining({
          command: 'delete',
          selected: 'from the button',
          active: 'chat-input',
        }),
      ]);
      expect(input.textContent).toBe('');
      expect(document.activeElement).toBe(input);
    });

    it('clears a local command as one edit before the editable reset', async () => {
      const { sendChatMessage, input } = await mountAppComposer('/help');
      const { calls } = installEditingCommands();
      const clear = vi.spyOn(input, 'replaceChildren');

      sendChatMessage();

      // The delete ran while the composer was still editable, before the
      // false/true toggle; nothing was cleared directly.
      expect(calls).toEqual([
        expect.objectContaining({ command: 'delete', selected: '/help', editable: 'true' }),
      ]);
      expect(clear).not.toHaveBeenCalled();
      expect(input.textContent).toBe('');
      expect(input.contentEditable).toBe('true');
      expect(document.activeElement).toBe(input);
      expect(document.querySelector('.chat-group.system')?.textContent).toContain(
        'chat.cmd_help_title',
      );
    });

    it('clears a muted local command directly and keeps the composer read-only', async () => {
      // Not '/help' again: the same text sent again within 500 ms is dropped.
      const { sendChatMessage, input } = await mountAppComposer('/users');
      setState('network.chatMuted', true);
      expect(input.contentEditable).toBe('false');
      const { calls } = installEditingCommands();
      const clear = vi.spyOn(input, 'replaceChildren');

      sendChatMessage();

      // A browser refuses the command on a composer that is not editable.
      expect(calls.map((call) => call.editable)).toEqual(['false']);
      expect(clear).toHaveBeenCalledOnce();
      expect(input.textContent).toBe('');
      expect(input.contentEditable).toBe('false');
    });

    it('replaces the draft with a completed command as one edit', async () => {
      const { input } = await mountAppComposer('/');
      const { calls } = installEditingCommands();
      const selection = window.getSelection()!;
      const caret = document.createRange();
      caret.setStart(input.firstChild!, 1);
      caret.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caret);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(input.getAttribute('aria-expanded')).toBe('true');
      const textBefore = vi.spyOn(input, 'textContent', 'set');

      const complete = new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(complete);

      expect(complete.defaultPrevented).toBe(true);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual(
        expect.objectContaining({ command: 'insertText', selected: '/', active: 'chat-input' }),
      );
      expect(calls[0]!.value).toMatch(/^\/\w+ $/);
      expect(input.textContent).toBe(calls[0]!.value);
      // The whole text went through the command, not a direct write.
      expect(textBefore).not.toHaveBeenCalled();
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(input);
    });

    it('clears directly when a command moved focus into a dialog (jsdom model)', async () => {
      // In the app the account dialog also makes the composer inert, which
      // blocks focus and the command there. jsdom has no inert, so this pins
      // the argument that keeps the selection out of the composer.
      const { sendChatMessage, input } = await mountAppComposer('/screensaver');
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: [],
      });
      const dialogInput = document.createElement('input');
      document.body.appendChild(dialogInput);
      const unsubscribe = bus.on('ui:open-screensaver', () => dialogInput.focus());
      const { calls } = installEditingCommands();
      const clear = vi.spyOn(input, 'replaceChildren');
      try {
        sendChatMessage();

        expect(calls).toEqual([]);
        expect(clear).toHaveBeenCalledOnce();
        expect(input.textContent).toBe('');
        expect(document.activeElement).toBe(dialogInput);
      } finally {
        unsubscribe();
      }
    });

    it('leaves a composer that initChat did not wire to the direct clear', async () => {
      await mountAppComposer('wired');
      const { calls } = installEditingCommands();
      // Another composer element, as after the markup was replaced.
      document.body.innerHTML =
        '<div id="chat-messages"></div><div id="chat-input" contenteditable="true" tabindex="0">' +
        'other</div><input id="chat-ime-dummy">';
      const { sendChatMessage } = await import('../chat.ts');
      const other = document.getElementById('chat-input') as HTMLDivElement;
      other.focus();
      const clear = vi.spyOn(other, 'replaceChildren');

      sendChatMessage();

      expect(calls).toEqual([]);
      expect(clear).toHaveBeenCalledOnce();
      expect(other.textContent).toBe('');
    });
  });

  it('bounds a pasted notice at paste time and flashes the limit underline', async () => {
    const { MAX_MSG_LENGTH, MSG } = await import('../../core/constants.ts');
    document.body.innerHTML =
      '<div class="chat-drawer-input"><div class="chat-input-wrapper"><div id="chat-input" contenteditable="true">/notice </div></div></div>';
    setState('network.appRole', 'host');
    const { initChat, sendChatMessage } = await import('../chat.ts');
    initChat();
    const wrapper = document.querySelector<HTMLElement>('.chat-input-wrapper')!;
    const input = document.getElementById('chat-input')!;
    const sent = connectGuest();
    for (let index = 0; index < 2; index += 1) {
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', {
        value: { getData: () => 'x'.repeat(MAX_MSG_LENGTH) },
      });
      input.dispatchEvent(paste);
    }
    expect(input.textContent).toBe('/notice ' + 'x'.repeat(MAX_MSG_LENGTH - '/notice '.length));
    expect(wrapper.classList.contains('limit-warning')).toBe(true);
    expect(wrapper.classList.contains('limit-flash')).toBe(true);
    expect(wrapper.classList.contains('limit-shake')).toBe(true);
    sendChatMessage();
    const notice = sent.mock.calls.find(([frame]) => frame.type === MSG.CHAT_NOTICE)?.[0];
    expect(notice).toBeDefined();
    expect(notice.text).toBe('x'.repeat(MAX_MSG_LENGTH - '/notice '.length));
    expect(wrapper.classList.contains('limit-warning')).toBe(false);
    expect(wrapper.classList.contains('limit-flash')).toBe(false);
    expect(wrapper.classList.contains('limit-shake')).toBe(false);
  });

  it('still bounds an oversized programmatic notice before its local command intercept', async () => {
    const { MAX_MSG_LENGTH, MSG } = await import('../../core/constants.ts');
    document.body.innerHTML =
      '<div class="chat-drawer-input"><div class="chat-input-wrapper"><div id="chat-input" contenteditable="true"></div></div></div>';
    setState('network.appRole', 'host');
    const { sendChatMessage } = await import('../chat.ts');
    document.getElementById('chat-input')!.textContent = '/notice ' + 'x'.repeat(MAX_MSG_LENGTH);
    const sent = connectGuest();
    sendChatMessage();
    const notice = sent.mock.calls.find(([frame]) => frame.type === MSG.CHAT_NOTICE)?.[0];
    expect(notice).toBeDefined();
    expect(notice.text).toBe('x'.repeat(MAX_MSG_LENGTH - '/notice '.length));
    expect(showToast).toHaveBeenCalledWith('chat.msg_truncated');
  });

  it.each(['w', 'whisper'])(
    'bounds /%s while preserving the target and message spaces',
    async (name) => {
      const { MAX_MSG_LENGTH, MSG } = await import('../../core/constants.ts');
      document.body.innerHTML =
        '<div id="chat-messages"></div><div id="chat-input" contenteditable="true"></div>';
      const prefix = `/${name} #0 `;
      const message = 'hello  there ' + 'x'.repeat(MAX_MSG_LENGTH);
      document.getElementById('chat-input')!.textContent = prefix + message;
      setState('network.appRole', 'guest');
      setState('network.myId', 'guest-bounded-whisper');
      setState('network.myJoinOrder', 1);
      setState('network.hostConn', { open: true, peer: 'host-bounded-whisper' } as DataConnection);
      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();
      const expected = message.slice(0, MAX_MSG_LENGTH - prefix.length);
      expect(sendToHost).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MSG.CHAT_WHISPER,
          targetId: 'host-bounded-whisper',
          text: expected,
        }),
      );
      expect(document.querySelector('.chat-bubble')?.textContent).toContain(expected);
    },
  );

  it('still rejects a long notice for a guest without notice permission', async () => {
    document.body.innerHTML =
      '<div id="chat-messages"></div><div id="chat-input" contenteditable="true"></div>';
    document.getElementById('chat-input')!.textContent = '/notice ' + 'denied '.repeat(100);
    const hostConn = { open: true, peer: 'host-denied-notice' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    // The host has already projected this guest as a plain participant.
    const { markStandardRoomAuthorityConfirmed } = await import('../../rooms/authority.ts');
    markStandardRoomAuthorityConfirmed(hostConn);
    const sent = vi.fn();
    bus.on('network:broadcast', sent);
    const { sendChatMessage } = await import('../chat.ts');
    sendChatMessage();
    expect(sendToHost).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
    expect(document.getElementById('chat-messages')?.textContent).toContain(
      'toast.chat_notice_required',
    );
  });

  it('keeps a frozen long ordinary message intact before the length check', async () => {
    document.body.innerHTML =
      '<div id="chat-messages"></div><div id="chat-input" contenteditable="true"></div>';
    const draft = 'frozen ordinary '.repeat(100);
    document.getElementById('chat-input')!.textContent = draft;
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'host-frozen-long' } as DataConnection);
    setState('network.chatFrozen', true);
    const { sendChatMessage } = await import('../chat.ts');
    sendChatMessage();
    expect(sendToHost).not.toHaveBeenCalled();
    expect(document.getElementById('chat-input')?.textContent).toBe(draft);
    // Each press says so for a moment and leaves nothing in the chat.
    sendChatMessage();
    expect(vi.mocked(showToast).mock.calls).toEqual([
      ['chat.cmd_frozen_blocked'],
      ['chat.cmd_frozen_blocked'],
    ]);
    expect(document.getElementById('chat-messages')?.childElementCount).toBe(0);
  });

  it.each([
    ['whole input', false],
    ['partial input', false],
    ['collapsed cursor', true],
    ['outside input', true],
    ['crossing input boundary', true],
    ['IME composition', false],
  ] as const)(
    'bounds replacement with %s selected at the message limit',
    async (scope, prevented) => {
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      document.body.innerHTML =
        '<div id="outside">external text</div><div class="chat-input-wrapper"><div id="chat-input" contenteditable="true"></div></div>';
      const { initChat } = await import('../chat.ts');
      initChat();
      const input = document.getElementById('chat-input')!;
      input.textContent = 'a'.repeat(MAX_MSG_LENGTH);
      const range = document.createRange();
      range.selectNodeContents(input);
      if (scope === 'partial input') {
        range.setStart(input.firstChild!, 5);
        range.setEnd(input.firstChild!, 10);
      } else if (scope === 'collapsed cursor') {
        range.collapse(false);
      } else if (scope === 'outside input') {
        range.selectNodeContents(document.getElementById('outside')!);
      } else if (scope === 'crossing input boundary') {
        range.setStart(document.getElementById('outside')!.firstChild!, 0);
      }
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      const beforeInput = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: scope === 'IME composition' ? 'insertCompositionText' : 'insertText',
        data: 'b',
      });
      input.dispatchEvent(beforeInput);
      expect(beforeInput.defaultPrevented).toBe(prevented);
      selection.removeAllRanges();
    },
  );

  it('clips replacement text to the room left by the selected characters', async () => {
    const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
    document.body.innerHTML =
      '<div class="chat-drawer-input"><div class="chat-input-wrapper"><div id="chat-input" contenteditable="true"></div></div></div>';
    const { initChat } = await import('../chat.ts');
    initChat();
    const wrapper = document.querySelector<HTMLElement>('.chat-input-wrapper')!;
    const input = document.getElementById('chat-input')!;
    input.textContent = 'a'.repeat(MAX_MSG_LENGTH);
    const range = document.createRange();
    range.setStart(input.firstChild!, 5);
    range.setEnd(input.firstChild!, 10);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    try {
      const event = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: '12345678',
      });
      input.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(input.textContent).toBe('aaaaa12345' + 'a'.repeat(MAX_MSG_LENGTH - 10));
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      expect(wrapper.classList.contains('limit-shake')).toBe(true);
    } finally {
      selection.removeAllRanges();
    }
  });

  it('still keeps the message on one line', async () => {
    document.body.innerHTML =
      '<div class="chat-input-wrapper"><div id="chat-input" contenteditable="true"></div></div>';
    const { initChat } = await import('../chat.ts');
    initChat();
    const input = document.getElementById('chat-input')!;
    for (const inputType of ['insertParagraph', 'insertLineBreak']) {
      const event = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType });
      input.dispatchEvent(event);
      expect(event.defaultPrevented, inputType).toBe(true);
    }
  });

  describe('message limit', () => {
    const GRIN = '\u{1F600}';

    /** The composer, alone or inside the chat sheet (a phone layout here). */
    function mountComposer(inSheet = false) {
      const composer =
        '<div id="chat-messages"></div>' +
        '<div class="chat-drawer-input"><div class="chat-input-wrapper">' +
        '<input id="chat-ime-dummy" type="text" class="visually-offscreen" />' +
        '<div id="chat-input" contenteditable="true" aria-describedby="chat-limit-count"></div>' +
        '<span class="chat-limit-count" id="chat-limit-count" hidden>' +
        '<span class="chat-limit-count-value" aria-hidden="true"></span>' +
        '<span class="chat-limit-count-text sr-only"></span></span>' +
        '<span class="sr-only" id="chat-limit-status" role="status" aria-live="polite" aria-atomic="true"></span>' +
        '<button class="chat-send-btn" id="btn-chat-send"></button>' +
        '</div></div>';
      document.body.innerHTML = inSheet
        ? `<div id="chat-drawer" tabindex="-1"><div class="chat-drawer-header"></div>${composer}</div>`
        : composer;
      const wrapper = document.querySelector<HTMLElement>('.chat-input-wrapper')!;
      const count = document.getElementById('chat-limit-count')!;
      return {
        wrapper,
        count,
        countValue: count.querySelector<HTMLElement>('.chat-limit-count-value')!,
        countText: count.querySelector<HTMLElement>('.chat-limit-count-text')!,
        dummy: document.getElementById('chat-ime-dummy') as HTMLInputElement,
        input: document.getElementById('chat-input')!,
        status: document.getElementById('chat-limit-status')!,
      };
    }

    function placeCaret(input: HTMLElement, start: number, end = start): void {
      const node = input.firstChild ?? input;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    }

    /** The editor's text as the browser leaves it after an edit of this type. */
    function setDraft(input: HTMLElement, text: string, inputType = 'insertText'): void {
      input.textContent = text;
      placeCaret(input, text.length);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
    }

    function typed(input: HTMLElement, data: string): InputEvent {
      const event = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data,
      });
      input.dispatchEvent(event);
      return event;
    }

    function pasted(input: HTMLElement, text: string): Event {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: { getData: (type: string) => (type === 'text/plain' ? text : '') },
      });
      input.dispatchEvent(event);
      return event;
    }

    const spoken = (key: string): number =>
      vi.mocked(t).mock.calls.filter(([called]) => called === key).length;

    afterEach(() => {
      vi.useRealTimers();
      window.getSelection()?.removeAllRanges();
    });

    it('writes the composer height on the toast that keeps above it, and drops it on teardown', async () => {
      const callbacks: Array<() => void> = [];
      const observed: Array<[Element, ResizeObserverOptions | undefined]> = [];
      const disconnectSpy = vi.fn();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            callbacks.push(callback);
          }
          observe(target: Element, options?: ResizeObserverOptions): void {
            observed.push([target, options]);
          }
          disconnect(): void {
            disconnectSpy();
          }
        },
      );
      try {
        mountComposer(true);
        const toast = document.createElement('div');
        toast.id = 'toast';
        document.body.append(toast);
        const composer = document.querySelector<HTMLElement>('.chat-drawer-input')!;
        let height = 68;
        Object.defineProperty(composer, 'offsetHeight', { configurable: true, get: () => height });
        const { initChat } = await import('../chat.ts');
        initChat();
        expect(callbacks).toHaveLength(1);
        // The border box, so a change of padding alone moves the toast too.
        expect(observed).toEqual([[composer, { box: 'border-box' }]]);
        callbacks[0]!();
        expect(toast.style.getPropertyValue('--chat-composer-height')).toBe('68px');
        // The draft grows to five lines: the toast's place follows.
        height = 148;
        callbacks[0]!();
        expect(toast.style.getPropertyValue('--chat-composer-height')).toBe('148px');
        // Only the toast reads it; on the root every write would restyle the page.
        expect(document.documentElement.style.getPropertyValue('--chat-composer-height')).toBe('');

        // A new init releases the old observer and its value.
        initChat();
        expect(disconnectSpy).toHaveBeenCalledTimes(1);
        expect(toast.style.getPropertyValue('--chat-composer-height')).toBe('');
        expect(callbacks).toHaveLength(2);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('shows the number left from 400 and gives screen readers its sentence', async () => {
      const { wrapper, count, countValue, countText, input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();

      setDraft(input, 'a'.repeat(399));
      expect(count.hidden).toBe(true);
      expect(count.textContent).toBe('');
      expect(wrapper.classList.contains('limit-warning')).toBe(false);
      expect(wrapper.style.getPropertyValue('--chat-limit-progress')).toBe('0.0000');

      setDraft(input, 'a'.repeat(400));
      expect(count.hidden).toBe(false);
      expect(countValue.textContent).toBe('100');
      expect(countText.textContent).toBe('chat.limit_remaining');
      expect(t).toHaveBeenCalledWith('chat.limit_remaining', { count: 100 });
      expect(wrapper.classList.contains('limit-warning')).toBe(true);
      expect(wrapper.style.getPropertyValue('--chat-limit-progress')).toBe((1 / 101).toFixed(4));

      // Sendable at exactly 500: full gauge, 0 left, no red.
      setDraft(input, 'a'.repeat(500));
      expect(countValue.textContent).toBe('0');
      expect(t).toHaveBeenCalledWith('chat.limit_remaining', { count: 0 });
      expect(wrapper.style.getPropertyValue('--chat-limit-progress')).toBe('1.0000');
      expect(wrapper.classList.contains('limit-reached')).toBe(true);
      expect(wrapper.classList.contains('limit-over')).toBe(false);
      expect(wrapper.classList.contains('limit-flash')).toBe(false);

      setDraft(input, '', 'deleteContentBackward');
      expect(count.hidden).toBe(true);
      expect(countText.textContent).toBe('');
      expect(wrapper.classList.contains('limit-reached')).toBe(false);
    });

    it('inserts only whole characters that fit, flashes, and announces once after the hits pause', async () => {
      vi.useFakeTimers();
      const { wrapper, input, status } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      setDraft(input, 'a'.repeat(499));

      // Half an emoji never goes in.
      expect(typed(input, GRIN).defaultPrevented).toBe(true);
      expect(input.textContent).toBe('a'.repeat(499));
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      expect(wrapper.classList.contains('limit-shake')).toBe(true);
      vi.advanceTimersByTime(HOLD - 1);
      expect(status.textContent).toBe('');

      // A second hit restarts the hold, so the announcement waits for the pause.
      expect(typed(input, 'zz').defaultPrevented).toBe(true);
      expect(input.textContent).toBe('a'.repeat(499) + 'z');
      vi.advanceTimersByTime(HOLD - 1);
      expect(status.textContent).toBe('');
      vi.advanceTimersByTime(1);
      expect(status.textContent).toBe('chat.limit_reached');
      expect(spoken('chat.limit_reached')).toBe(1);
      expect(wrapper.classList.contains('limit-flash')).toBe(false);
      expect(wrapper.classList.contains('limit-warning')).toBe(true);

      // More hits in the same episode stay quiet.
      typed(input, 'z');
      vi.advanceTimersByTime(HOLD);
      expect(spoken('chat.limit_reached')).toBe(1);

      // Deleting ends the episode at once; the next hit is announced again.
      typed(input, 'z');
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      setDraft(input, 'a'.repeat(499), 'deleteContentBackward');
      expect(wrapper.classList.contains('limit-flash')).toBe(false);
      expect(status.textContent).toBe('');
      typed(input, 'zz');
      vi.advanceTimersByTime(HOLD);
      expect(status.textContent).toBe('chat.limit_reached');
      expect(spoken('chat.limit_reached')).toBe(2);
    });

    it('announces reaching the limit once typing pauses, and again only after dropping below it', async () => {
      vi.useFakeTimers();
      const { wrapper, input, status } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();

      setDraft(input, 'a'.repeat(499));
      setDraft(input, 'a'.repeat(500));
      // Reaching 500 is not an error: no red, and nothing is spoken mid-typing.
      expect(wrapper.classList.contains('limit-flash')).toBe(false);
      vi.advanceTimersByTime(HOLD - 1);
      expect(status.textContent).toBe('');
      // Typing on at the limit restarts the pause.
      expect(typed(input, 'z').defaultPrevented).toBe(true);
      vi.advanceTimersByTime(HOLD - 1);
      expect(status.textContent).toBe('');
      vi.advanceTimersByTime(1);
      expect(status.textContent).toBe('chat.limit_reached');
      expect(spoken('chat.limit_reached')).toBe(1);

      // Below the limit the status clears; reaching it again speaks again.
      setDraft(input, 'a'.repeat(499), 'deleteContentBackward');
      expect(status.textContent).toBe('');
      setDraft(input, 'a'.repeat(500));
      vi.advanceTimersByTime(HOLD);
      expect(status.textContent).toBe('chat.limit_reached');
      expect(spoken('chat.limit_reached')).toBe(2);

      // A paste that is cut speaks through its toast instead.
      setDraft(input, 'a'.repeat(450), 'deleteContentBackward');
      expect(status.textContent).toBe('');
      pasted(input, 'b'.repeat(80));
      expect(input.textContent).toBe('a'.repeat(450) + 'b'.repeat(50));
      expect(showToast).toHaveBeenCalledWith('chat.msg_truncated');
      vi.advanceTimersByTime(HOLD);
      expect(status.textContent).toBe('');
      expect(spoken('chat.limit_reached')).toBe(2);
    });

    it('pastes plain text as one edit, cut at a whole character, and says when it was cut', async () => {
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();

      expect(pasted(input, 'line one\r\nline two\n\nthree').defaultPrevented).toBe(true);
      expect(input.textContent).toBe('line one line two three');
      expect(showToast).not.toHaveBeenCalled();

      setDraft(input, 'a'.repeat(497));
      pasted(input, `X${GRIN}${GRIN}`);
      expect(input.textContent).toBe('a'.repeat(497) + `X${GRIN}`);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      expect(showToast).toHaveBeenCalledWith('chat.msg_truncated');
      expect(t).toHaveBeenCalledWith('chat.msg_truncated', { max: MAX_MSG_LENGTH });

      // An image or an empty clipboard leaves the draft and its selection alone.
      vi.mocked(showToast).mockClear();
      setDraft(input, 'keep this');
      placeCaret(input, 0, 4);
      expect(pasted(input, '').defaultPrevented).toBe(true);
      expect(input.textContent).toBe('keep this');
      expect(showToast).not.toHaveBeenCalled();
    });

    it('counts no spaces or line breaks at either end of a paste, which the send drops', async () => {
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();

      // Only the line break after the limit is left out: nothing is lost.
      pasted(input, 'a'.repeat(MAX_MSG_LENGTH) + '\n');
      expect(input.textContent).toBe('a'.repeat(MAX_MSG_LENGTH));
      expect(wrapper.classList.contains('limit-flash')).toBe(false);
      expect(showToast).not.toHaveBeenCalled();

      // A line break at the start of the message gives its room back.
      setDraft(input, '', 'deleteContentBackward');
      pasted(input, '\n' + 'q'.repeat(MAX_MSG_LENGTH));
      expect(input.textContent).toBe('q'.repeat(MAX_MSG_LENGTH));
      expect(wrapper.classList.contains('limit-flash')).toBe(false);
      expect(showToast).not.toHaveBeenCalled();

      // A real cut still flashes and says so.
      setDraft(input, '', 'deleteContentBackward');
      pasted(input, '\n' + 'q'.repeat(MAX_MSG_LENGTH + 100));
      expect(input.textContent).toBe('q'.repeat(MAX_MSG_LENGTH));
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');

      // Inside the message the space stays, as the send keeps it there.
      setDraft(input, 'ab');
      placeCaret(input, 1);
      pasted(input, '\n' + 'q'.repeat(MAX_MSG_LENGTH + 100));
      expect(input.textContent).toBe(`a ${'q'.repeat(MAX_MSG_LENGTH - 3)}b`);

      // After a draft of spaces alone, the paste still starts the message:
      // its line break takes no room, and the send carries 499 letters.
      setDraft(input, ' ');
      pasted(input, '\n' + 's'.repeat(MAX_MSG_LENGTH));
      expect(input.textContent).toBe(` ${'s'.repeat(MAX_MSG_LENGTH - 1)}`);
      expect(input.textContent!.trim()).toHaveLength(MAX_MSG_LENGTH - 1);
    });

    it('takes no paste while muted', async () => {
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      setDraft(input, 'draft');
      setState('network.chatMuted', true);
      expect(input.dataset.disabled).toBe('true');
      // A browser refuses insertText where nothing is editable.
      const execCommand = vi.fn(() => false);
      const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
      Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
      // jsdom has no isContentEditable; the mute sets contentEditable to false.
      Object.defineProperty(input, 'isContentEditable', { configurable: true, get: () => false });
      try {
        // The native paste is cancelled and nothing else happens, not even
        // the flash and the toast for a paste that would have been cut.
        expect(pasted(input, 'x'.repeat(MAX_MSG_LENGTH + 100)).defaultPrevented).toBe(true);
        expect(execCommand).not.toHaveBeenCalled();
        expect(input.textContent).toBe('draft');
        expect([...wrapper.classList].filter((name) => name.startsWith('limit-'))).toEqual([]);
        expect(showToast).not.toHaveBeenCalled();
      } finally {
        if (original) Object.defineProperty(document, 'execCommand', original);
        else Reflect.deleteProperty(document, 'execCommand');
      }
    });

    it('reads replacement text from dataTransfer and replaces only its target range', async () => {
      const { input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      setDraft(input, 'a'.repeat(495) + 'teh');
      placeCaret(input, 498);
      const event = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertReplacementText',
      });
      // In a contenteditable the replacement is in dataTransfer and data is null.
      Object.defineProperty(event, 'dataTransfer', {
        value: { getData: (type: string) => (type === 'text/plain' ? 'theater' : '') },
      });
      const target = document.createRange();
      target.setStart(input.firstChild!, 495);
      target.setEnd(input.firstChild!, 498);
      Object.defineProperty(event, 'getTargetRanges', { value: () => [target] });
      input.dispatchEvent(event);
      expect(event.data).toBeNull();
      expect(event.defaultPrevented).toBe(true);
      expect(input.textContent).toBe('a'.repeat(495) + 'theat');
    });

    it('trims text inserted without a beforeinput, as a page script or an extension inserts it', async () => {
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, countValue, input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      // Chromium runs a script's editing command with no beforeinput: the
      // text is already in, and the caret sits after it.
      const insertedByScript = (
        base: string,
        data: string,
        at: number,
        caret = at + data.length,
      ) => {
        input.textContent = base.slice(0, at) + data + base.slice(at);
        placeCaret(input, caret);
        input.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data }),
        );
      };

      // At 498 the start of the insertion that fits stays.
      const short = 'a'.repeat(MAX_MSG_LENGTH - 2);
      setDraft(input, short);
      insertedByScript(short, 'EXT', short.length);
      expect(input.textContent).toBe(`${short}EX`);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);

      // In the middle of the text, only what was inserted is cut.
      const full = 'b'.repeat(250) + 'c'.repeat(MAX_MSG_LENGTH - 250);
      setDraft(input, full);
      insertedByScript(full, 'XYZ', 250);
      expect(input.textContent).toBe(full);
      expect(wrapper.classList.contains('limit-over')).toBe(false);

      // When the inserted text is not just before the caret, nothing is cut:
      // the text stays marked over the limit, and the send cuts it.
      setDraft(input, full);
      insertedByScript(full, 'XYZ', MAX_MSG_LENGTH, 0);
      expect(input.textContent).toBe(`${full}XYZ`);
      expect(wrapper.classList.contains('limit-over')).toBe(true);
      expect(countValue.textContent).toBe('-3');
    });

    it('never edits an open composition and trims only its commit at compositionend', async () => {
      const { wrapper, countValue, dummy, input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const dummyFocus = vi.spyOn(dummy, 'focus');
      const compose = (text: string, base: string) => {
        input.textContent = base + text;
        placeCaret(input, base.length + text.length);
        input.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertCompositionText',
            data: text,
            isComposing: true,
          }),
        );
      };

      // Chinese: the reading runs past 500, the commit fits.
      const chinese = 'a'.repeat(497);
      setDraft(input, chinese);
      input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      compose('nihao', chinese);
      expect(input.textContent).toBe(chinese + 'nihao');
      expect(countValue.textContent).toBe('0');
      expect(wrapper.classList.contains('limit-over')).toBe(false);
      expect(wrapper.classList.contains('limit-flash')).toBe(false);
      compose('你好', chinese);
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '你好' }));
      expect(input.textContent).toBe(chinese + '你好');
      expect(wrapper.classList.contains('limit-flash')).toBe(false);

      // Korean at 500: the syllable shows while composing, then the commit is cut.
      const korean = 'a'.repeat(500);
      setDraft(input, korean);
      input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      compose('ㄱ', korean);
      compose('가', korean);
      expect(input.textContent).toBe(korean + '가');
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '가' }));
      expect(input.textContent).toBe(korean);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      expect(dummyFocus).not.toHaveBeenCalled();
    });

    it('leaves a commit that lands after focus has left over the limit, without taking focus back', async () => {
      const { wrapper, countValue, input } = mountComposer();
      const other = document.createElement('button');
      document.body.append(other);
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const korean = 'a'.repeat(500);
      setDraft(input, korean);
      input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      input.textContent = korean + '가';
      placeCaret(input, 501);
      input.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertCompositionText',
          data: '가',
          isComposing: true,
        }),
      );
      // An input method may confirm only after focus has moved on (blur first).
      other.focus();
      // Cutting selects inside the editor, which focuses it in Chromium and
      // WebKit (jsdom moves no focus for it), so no selection may be made.
      const addRange = vi.spyOn(Selection.prototype, 'addRange');
      const focus = vi.spyOn(input, 'focus');
      try {
        input.dispatchEvent(new CompositionEvent('compositionend', { data: '가' }));
        expect(addRange).not.toHaveBeenCalled();
        expect(focus).not.toHaveBeenCalled();
      } finally {
        addRange.mockRestore();
        focus.mockRestore();
      }
      expect(input.textContent).toBe(korean + '가');
      expect(wrapper.classList.contains('limit-over')).toBe(true);
      expect(countValue.textContent).toBe('-1');
    });

    it('takes input outside a composition as its end, when the composition ended without a compositionend', async () => {
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, countValue, input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const startComposing = (draft: string, composing = ''): void => {
        setDraft(input, draft);
        input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
        if (!composing) return;
        input.textContent = draft + composing;
        placeCaret(input, draft.length + composing.length);
        input.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertCompositionText',
            data: composing,
            isComposing: true,
          }),
        );
      };
      /** Text past the limit shows as over it, and a key at the limit is stopped. */
      const expectLimitHolds = (letter: string): void => {
        // Undo is never cut, so the text an undo brings back stays over the limit.
        setDraft(input, letter.repeat(MAX_MSG_LENGTH + 1), 'historyUndo');
        expect(wrapper.classList.contains('limit-over')).toBe(true);
        expect(countValue.textContent).toBe('-1');
        const full = letter.repeat(MAX_MSG_LENGTH);
        setDraft(input, full);
        expect(typed(input, 'z').defaultPrevented).toBe(true);
        expect(input.textContent).toBe(full);
        expect(wrapper.classList.contains('limit-flash')).toBe(true);
      };

      // The clear button empties the composer with focus kept, and Chromium
      // ends the composition without a compositionend (clearable-editors.ts).
      startComposing('a'.repeat(10), '가');
      input.replaceChildren();
      input.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'deleteContentBackward',
          data: null,
        }),
      );
      expectLimitHolds('b');

      // So does a local command sent with the send arrow.
      startComposing('/hel', 'p');
      document
        .getElementById('btn-chat-send')!
        .dispatchEvent(
          new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }),
        );
      expect(input.textContent).toBe('');
      expectLimitHolds('c');

      // A mute takes editing away mid-composition and the unmute gives it
      // back, with no input in between: the next key at the limit is stopped.
      setDraft(input, '', 'deleteContentBackward');
      expect(wrapper.classList.contains('limit-flash')).toBe(false);
      const full = 'd'.repeat(MAX_MSG_LENGTH);
      startComposing(full);
      setState('network.chatMuted', true);
      setState('network.chatMuted', false);
      expect(typed(input, 'z').defaultPrevented).toBe(true);
      expect(input.textContent).toBe(full);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
    });

    it('keeps the deferred Enter send after a trimmed commit and says it was cut', async () => {
      vi.useFakeTimers();
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { input } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const enterWhileComposing = (base: string, composing: string): void => {
        setDraft(input, base);
        input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
        input.textContent = base + composing;
        placeCaret(input, base.length + composing.length);
        input.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            isComposing: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      };

      // A commit that fits goes out whole, and nothing is said.
      const short = 'a'.repeat(MAX_MSG_LENGTH - 1);
      enterWhileComposing(short, 'ㄱ');
      input.dispatchEvent(new CompositionEvent('compositionend', { data: 'ㄱ' }));
      vi.advanceTimersByTime(0);
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: `${short}ㄱ` }));
      expect(showToast).not.toHaveBeenCalled();

      // A commit cut at the limit is sent cut, and the send says so: the
      // composer clears before the cut could be seen.
      vi.advanceTimersByTime(1000);
      const draft = 'a'.repeat(MAX_MSG_LENGTH);
      enterWhileComposing(draft, 'ㄴ');
      expect(sent).toHaveBeenCalledTimes(1);
      input.dispatchEvent(new CompositionEvent('compositionend', { data: 'ㄴ' }));
      expect(input.textContent).toBe(draft);
      vi.advanceTimersByTime(0);
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: draft }));
      expect(input.textContent).toBe('');
      expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');
      expect(t).toHaveBeenCalledWith('chat.msg_truncated', { max: MAX_MSG_LENGTH });
    });

    describe('Enter that ends a composition', () => {
      /** An Enter during the composition (Chromium), or after it (Safari). */
      type EnterOrder = 'chromium' | 'safari';

      async function mountSender() {
        vi.useFakeTimers();
        const { input } = mountComposer();
        setState('network.appRole', 'host');
        const sent = vi.fn();
        bus.on('network:broadcast', sent);
        const { initChat } = await import('../chat.ts');
        initChat();
        input.focus();
        const enter = (init: KeyboardEventInit = {}): void => {
          const event = new KeyboardEvent('keydown', {
            key: 'Enter',
            keyCode: 13,
            bubbles: true,
            cancelable: true,
            ...init,
          });
          input.dispatchEvent(event);
          vi.advanceTimersByTime(0);
        };
        const composeAndConfirm = (order: EnterOrder, text: string, keyCode = 229): void => {
          input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
          input.textContent = text;
          placeCaret(input, text.length);
          if (order === 'chromium') enter({ isComposing: true, keyCode });
          input.dispatchEvent(new CompositionEvent('compositionend', { data: text }));
          vi.advanceTimersByTime(0);
          if (order === 'safari') enter({ keyCode });
        };
        return { input, sent, enter, composeAndConfirm };
      }

      it.each([
        ['chromium', '今日'],
        ['chromium', 'きょう'],
        ['chromium', '你好'],
        ['safari', '今日'],
        ['safari', 'カタカナー'],
        ['safari', 'ㄋㄧˇ'],
      ] as const)('only confirms %s %s, and the next Enter sends it', async (order, text) => {
        const { input, sent, enter, composeAndConfirm } = await mountSender();
        composeAndConfirm(order, text);
        expect(sent).not.toHaveBeenCalled();
        expect(input.textContent).toBe(text);
        enter();
        expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text }));
      });

      it.each([
        ['chromium', '안녕하세요 일'],
        ['safari', '안녕하세요 이'],
        ['chromium', 'tiếng'],
        ['safari', 'xin'],
      ] as const)('sends %s %s with that one Enter', async (order, text) => {
        const { sent, composeAndConfirm } = await mountSender();
        composeAndConfirm(order, text);
        expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text }));
      });

      it('takes Latin letters an input method kept as typed as confirmed for Chinese', async () => {
        vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['zh-CN', 'en']);
        const { sent, enter, composeAndConfirm } = await mountSender();
        composeAndConfirm('chromium', 'nihao');
        expect(sent).not.toHaveBeenCalled();
        enter();
        expect(sent).toHaveBeenCalledOnce();
        // An Android keyboard composes plain words; its Enter is a key of its own.
        composeAndConfirm('chromium', 'hello', 13);
        expect(sent).toHaveBeenCalledTimes(2);
      });
    });

    it('shows the caret after a paste longer than the composer', async () => {
      const { input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      let top = 0;
      Object.defineProperties(input, {
        scrollHeight: { configurable: true, value: 260 },
        scrollTop: { configurable: true, get: () => top, set: (value: number) => (top = value) },
      });
      pasted(input, 'word '.repeat(60));
      expect(top).toBe(260);
    });

    it('shows the caret again once the clear button has narrowed the composer', async () => {
      const { input } = mountComposer();
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      let top = 0;
      let width = 322;
      let height = 220;
      Object.defineProperties(input, {
        clientWidth: { configurable: true, get: () => width },
        scrollHeight: { configurable: true, get: () => height },
        scrollTop: { configurable: true, get: () => top, set: (value: number) => (top = value) },
      });
      const frames: FrameRequestCallback[] = [];
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
        frames.push(callback),
      );
      const runFrames = (): void => frames.splice(0).forEach((callback) => callback(0));
      try {
        pasted(input, 'word '.repeat(50));
        expect(top).toBe(220);
        width = 274;
        height = 260;
        runFrames();
        expect(top).toBe(260);

        // The button is there already: the next frame leaves the view alone.
        pasted(input, 'more ');
        top = 40;
        runFrames();
        expect(top).toBe(40);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('keeps the words of inserted lines apart', async () => {
      const { input, status } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat, sendChatMessage } = await import('../chat.ts');
      initChat();
      input.focus();

      // Dictation that announces its text goes the way of a paste.
      placeCaret(input, 0);
      expect(typed(input, 'first line\nsecond line').defaultPrevented).toBe(true);
      expect(input.textContent).toBe('first line second line');
      expect(status.textContent).toBe('');

      // Neither path takes text styles, which a send would drop.
      const bold = new InputEvent('beforeinput', { inputType: 'formatBold', cancelable: true });
      expect(input.dispatchEvent(bold)).toBe(false);

      // An extension that writes line elements is read line by line.
      for (const [html, text] of [
        ['one<div>two</div><div>three</div>', 'one two three'],
        ['<div>four</div>five', 'four five'],
        ['six<br>seven<br>', 'six seven'],
        ['<span>eight</span>nine', 'eightnine'],
      ] as const) {
        input.innerHTML = html;
        sendChatMessage();
        expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text }));
      }
    });

    it('says a send right after a cut was cut, once, until the pause has announced it', async () => {
      vi.useFakeTimers();
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { input, status } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const enter = (): void => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      };
      // Letters no other test sends, so the send guard against a double send
      // never takes these for a repeat.
      const full = 'h'.repeat(MAX_MSG_LENGTH);

      // An input method that confirms a word and then sends Enter (Android
      // keyboards): the commit is cut, and the send that follows says so.
      setDraft(input, full);
      input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      input.textContent = `${full}hello`;
      placeCaret(input, MAX_MSG_LENGTH + 5);
      input.dispatchEvent(new CompositionEvent('compositionend', { data: 'hello' }));
      expect(input.textContent).toBe(full);
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: full }));
      expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');

      // A key the limit stopped, then Enter before the pause ends: the same.
      vi.advanceTimersByTime(HOLD * 2);
      const second = `${'b'.repeat(MAX_MSG_LENGTH - 1)}c`;
      setDraft(input, second);
      expect(typed(input, 'z').defaultPrevented).toBe(true);
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: second }));
      expect(showToast).toHaveBeenCalledTimes(2);

      // Once the pause has announced the limit, the send says nothing more.
      vi.advanceTimersByTime(HOLD * 2);
      const third = `${'d'.repeat(MAX_MSG_LENGTH - 1)}e`;
      setDraft(input, third);
      typed(input, 'z');
      vi.advanceTimersByTime(HOLD);
      expect(status.textContent).toBe('chat.limit_reached');
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: third }));
      expect(showToast).toHaveBeenCalledTimes(2);

      // A cut paste said so with its own toast; its send does not repeat it.
      vi.advanceTimersByTime(HOLD * 2);
      setDraft(input, 'f'.repeat(450));
      pasted(input, 'g'.repeat(100));
      expect(showToast).toHaveBeenCalledTimes(3);
      enter();
      expect(sent).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: 'f'.repeat(450) + 'g'.repeat(50) }),
      );
      expect(showToast).toHaveBeenCalledTimes(3);
      expect(sent).toHaveBeenCalledTimes(4);
    });

    it('says nothing for a send right after the limit stopped only a space', async () => {
      vi.useFakeTimers();
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, input } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const enter = (): void => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      };

      // A space typed at 500, then Enter at once: the send drops a space at
      // the end anyway, so the message goes out whole and nothing is said.
      // The stopped key still flashes and shakes.
      const full = 'j'.repeat(MAX_MSG_LENGTH);
      setDraft(input, full);
      expect(typed(input, ' ').defaultPrevented).toBe(true);
      expect(input.textContent).toBe(full);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      expect(wrapper.classList.contains('limit-shake')).toBe(true);
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: full }));
      expect(showToast).not.toHaveBeenCalled();

      // A letter typed at 500, then Enter at once: the send says so, once.
      vi.advanceTimersByTime(HOLD * 2);
      const second = 'k'.repeat(MAX_MSG_LENGTH);
      setDraft(input, second);
      expect(typed(input, 'z').defaultPrevented).toBe(true);
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: second }));
      expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');
      expect(sent).toHaveBeenCalledTimes(2);
    });

    it('says nothing for a word at 496 whose only part past the limit is its space', async () => {
      vi.useFakeTimers();
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, input } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const enter = (): void => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      };

      // Typed (a keyboard's suggestion, say): the word goes in, its space not.
      const typedBase = 'u'.repeat(MAX_MSG_LENGTH - 4);
      setDraft(input, typedBase);
      expect(typed(input, 'abcd ').defaultPrevented).toBe(true);
      expect(input.textContent).toBe(`${typedBase}abcd`);
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: `${typedBase}abcd` }));
      expect(showToast).not.toHaveBeenCalled();

      // Committed by an input method: the commit's space is trimmed.
      vi.advanceTimersByTime(HOLD * 2);
      const committedBase = 'v'.repeat(MAX_MSG_LENGTH - 4);
      setDraft(input, committedBase);
      input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      input.textContent = `${committedBase}abcd `;
      placeCaret(input, MAX_MSG_LENGTH + 1);
      input.dispatchEvent(new CompositionEvent('compositionend', { data: 'abcd ' }));
      expect(input.textContent).toBe(`${committedBase}abcd`);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      enter();
      expect(sent).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: `${committedBase}abcd` }),
      );
      expect(showToast).not.toHaveBeenCalled();

      // Inserted by a page script, with no beforeinput: trimmed after the fact.
      vi.advanceTimersByTime(HOLD * 2);
      const scriptBase = 'w'.repeat(MAX_MSG_LENGTH - 4);
      setDraft(input, scriptBase);
      input.textContent = `${scriptBase}abcd `;
      placeCaret(input, MAX_MSG_LENGTH + 1);
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'abcd ' }),
      );
      expect(input.textContent).toBe(`${scriptBase}abcd`);
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: `${scriptBase}abcd` }));
      expect(showToast).not.toHaveBeenCalled();
      expect(sent).toHaveBeenCalledTimes(3);
    });

    it('says nothing for a space the limit stopped before the phone sheet closed and opened', async () => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
      });
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { input } = mountComposer(true);
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat, sendChatMessage, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const drawer = document.getElementById('chat-drawer')!;
      try {
        toggleChatDrawer();
        input.focus();
        const full = 'm'.repeat(MAX_MSG_LENGTH);
        setDraft(input, full);
        expect(typed(input, ' ').defaultPrevented).toBe(true);
        toggleChatDrawer();
        toggleChatDrawer();
        input.focus();
        sendChatMessage();
        expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: full }));
        expect(showToast).not.toHaveBeenCalled();

        // A letter the limit stopped stays owed through the close: the send
        // after the sheet opens again says so, once.
        vi.advanceTimersByTime(HOLD * 2);
        const second = 'p'.repeat(MAX_MSG_LENGTH);
        setDraft(input, second);
        expect(typed(input, 'z').defaultPrevented).toBe(true);
        toggleChatDrawer();
        toggleChatDrawer();
        input.focus();
        sendChatMessage();
        expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: second }));
        expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');
        expect(sent).toHaveBeenCalledTimes(2);
      } finally {
        if (drawer.classList.contains('open')) toggleChatDrawer();
      }
    });

    it('says a space the limit stopped inside the message was cut, as a letter is', async () => {
      vi.useFakeTimers();
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, input } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      const enter = (): void => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      };
      const half = MAX_MSG_LENGTH / 2;

      // A space typed between two words of a full message, then Enter at once.
      const full = 'q'.repeat(half) + 'r'.repeat(half);
      setDraft(input, full);
      placeCaret(input, half);
      expect(typed(input, ' ').defaultPrevented).toBe(true);
      expect(input.textContent).toBe(full);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      enter();
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: full }));
      expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');

      // A word and its space pasted inside a 499-unit message: the word goes
      // in, the space does not, and the cut says so.
      vi.advanceTimersByTime(HOLD * 2);
      setDraft(input, 's'.repeat(half - 1) + 't'.repeat(half));
      placeCaret(input, half - 1);
      pasted(input, 'x ');
      expect(input.textContent).toBe(`${'s'.repeat(half - 1)}x${'t'.repeat(half)}`);
      expect(wrapper.classList.contains('limit-flash')).toBe(true);
      expect(showToast).toHaveBeenCalledTimes(2);

      // An input method commit inside the message whose only cut part is its
      // space: the send after it says so.
      vi.advanceTimersByTime(HOLD * 2);
      const base = 'u'.repeat(half - 2) + 'v'.repeat(half);
      setDraft(input, base);
      placeCaret(input, half - 2);
      input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      input.textContent = `${'u'.repeat(half - 2)}ab ${'v'.repeat(half)}`;
      placeCaret(input, half + 1);
      input.dispatchEvent(new CompositionEvent('compositionend', { data: 'ab ' }));
      expect(input.textContent).toBe(`${'u'.repeat(half - 2)}ab${'v'.repeat(half)}`);
      enter();
      expect(showToast).toHaveBeenCalledTimes(3);
    });

    it('owes no cut once a clear ends the limit episode', async () => {
      vi.useFakeTimers();
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { input } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat } = await import('../chat.ts');
      initChat();
      input.focus();
      setDraft(input, 'm'.repeat(MAX_MSG_LENGTH));
      expect(typed(input, 'z').defaultPrevented).toBe(true);
      // The clear button empties the composer with its own input event.
      input.replaceChildren();
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }),
      );
      // The limit reached again with no key stopped, then Enter at once: the
      // cut before the clear is not owed to this message.
      const again = 'n'.repeat(MAX_MSG_LENGTH);
      setDraft(input, again);
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: again }));
      expect(showToast).not.toHaveBeenCalled();
    });

    it('leaves an undone trim past 500 to the send guard and marks it over the limit', async () => {
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, countValue, countText, input } = mountComposer();
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat, sendChatMessage } = await import('../chat.ts');
      initChat();
      setDraft(input, 'a'.repeat(MAX_MSG_LENGTH - 1) + GRIN, 'historyUndo');
      expect(input.textContent).toHaveLength(MAX_MSG_LENGTH + 1);
      expect(wrapper.classList.contains('limit-over')).toBe(true);
      expect(countValue.textContent).toBe('-1');
      expect(countText.textContent).toBe('chat.limit_reached');
      sendChatMessage();
      expect(showToast).toHaveBeenCalledWith('chat.msg_truncated');
      // The send cuts where the emoji starts, never inside it.
      expect(sent).toHaveBeenCalledWith(
        expect.objectContaining({ text: 'a'.repeat(MAX_MSG_LENGTH - 1) }),
      );
    });

    it('says nothing into a closed phone sheet, and announces the limit once it is open again', async () => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
      });
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, input, status } = mountComposer(true);
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat, sendChatMessage, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const drawer = document.getElementById('chat-drawer')!;
      try {
        toggleChatDrawer();
        expect(drawer.classList.contains('open')).toBe(true);
        input.focus();
        setDraft(input, 'k'.repeat(MAX_MSG_LENGTH));
        expect(typed(input, 'z').defaultPrevented).toBe(true);
        expect(wrapper.classList.contains('limit-flash')).toBe(true);

        // The sheet closes while the pause runs: the flash settles at once,
        // and nothing is said into the hidden status region.
        vi.advanceTimersByTime(HOLD - 1);
        toggleChatDrawer();
        expect(wrapper.classList.contains('limit-flash')).toBe(false);
        expect(wrapper.classList.contains('limit-shake')).toBe(false);
        vi.advanceTimersByTime(HOLD * 2);
        expect(status.textContent).toBe('');
        expect(spoken('chat.limit_reached')).toBe(0);

        // Open again, the pause starts over and the episode the close cut
        // short is announced once. Its next stopped key adds nothing.
        toggleChatDrawer();
        vi.advanceTimersByTime(HOLD - 1);
        expect(status.textContent).toBe('');
        vi.advanceTimersByTime(1);
        expect(status.textContent).toBe('chat.limit_reached');
        expect(spoken('chat.limit_reached')).toBe(1);
        input.focus();
        expect(typed(input, 'z').defaultPrevented).toBe(true);
        vi.advanceTimersByTime(HOLD);
        expect(spoken('chat.limit_reached')).toBe(1);

        // An episode already announced is not announced again.
        toggleChatDrawer();
        toggleChatDrawer();
        vi.advanceTimersByTime(HOLD * 2);
        expect(spoken('chat.limit_reached')).toBe(1);

        // A send that lands after the sheet closed still says that the
        // stopped key's input was cut: the close settled it unsaid.
        const full = 'n'.repeat(MAX_MSG_LENGTH);
        setDraft(input, 'n'.repeat(MAX_MSG_LENGTH - 1), 'deleteContentBackward');
        setDraft(input, full);
        expect(typed(input, 'z').defaultPrevented).toBe(true);
        toggleChatDrawer();
        sendChatMessage();
        expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: full }));
        expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');
      } finally {
        if (drawer.classList.contains('open')) toggleChatDrawer();
      }
    });

    it('says a cut the phone sheet closed on once, by the send or by the pause after it opens', async () => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
      });
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { input, status } = mountComposer(true);
      setState('network.appRole', 'host');
      const sent = vi.fn();
      bus.on('network:broadcast', sent);
      const { initChat, sendChatMessage, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const drawer = document.getElementById('chat-drawer')!;
      // An input method commit cut at the limit, and the sheet closes before
      // the pause has run: nothing is said while it is closed.
      const cutThenClose = (letter: string): string => {
        input.focus();
        const base = letter.repeat(MAX_MSG_LENGTH - 2);
        setDraft(input, base);
        input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
        input.textContent = `${base}日本語`;
        placeCaret(input, base.length + 3);
        input.dispatchEvent(new CompositionEvent('compositionend', { data: '日本語' }));
        expect(input.textContent).toBe(`${base}日本`);
        toggleChatDrawer();
        expect(drawer.classList.contains('open')).toBe(false);
        vi.advanceTimersByTime(HOLD * 2);
        expect(status.textContent).toBe('');
        return `${base}日本`;
      };
      try {
        toggleChatDrawer();

        // Sent at once after the sheet opens: the send says it was cut.
        const first = cutThenClose('r');
        toggleChatDrawer();
        input.focus();
        sendChatMessage();
        expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: first }));
        expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.msg_truncated');
        vi.advanceTimersByTime(HOLD * 2);
        expect(spoken('chat.limit_reached')).toBe(0);

        // Left until the pause after opening has run: announced once, and the
        // send says nothing more.
        const second = cutThenClose('s');
        toggleChatDrawer();
        input.focus();
        vi.advanceTimersByTime(HOLD);
        expect(status.textContent).toBe('chat.limit_reached');
        expect(spoken('chat.limit_reached')).toBe(1);
        sendChatMessage();
        expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: second }));
        expect(showToast).toHaveBeenCalledTimes(1);

        // A message that only reached the limit lost nothing: its send says nothing.
        const plain = 't'.repeat(MAX_MSG_LENGTH);
        setDraft(input, plain);
        toggleChatDrawer();
        toggleChatDrawer();
        input.focus();
        sendChatMessage();
        expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ text: plain }));
        expect(showToast).toHaveBeenCalledTimes(1);
        expect(sent).toHaveBeenCalledTimes(3);
      } finally {
        if (drawer.classList.contains('open')) toggleChatDrawer();
      }
    });

    it('says nothing for a commit that lands after the phone sheet closed, until it opens', async () => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
      });
      const { MAX_MSG_LENGTH } = await import('../../core/constants.ts');
      const { wrapper, countValue, input, status } = mountComposer(true);
      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const drawer = document.getElementById('chat-drawer')!;
      try {
        toggleChatDrawer();
        input.focus();
        const base = 'a'.repeat(MAX_MSG_LENGTH - 2);
        setDraft(input, base);
        input.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
        input.textContent = `${base}ㄱ`;
        placeCaret(input, base.length + 1);
        input.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertCompositionText',
            data: 'ㄱ',
            isComposing: true,
          }),
        );

        // The sheet closes mid-composition, and the input method confirms
        // later, past the limit. Focus has left, so the commit is not cut and
        // stays marked over the limit, and the pause it starts says nothing.
        toggleChatDrawer();
        expect(drawer.classList.contains('open')).toBe(false);
        input.textContent = `${base}가나다`;
        input.dispatchEvent(new CompositionEvent('compositionend', { data: '가나다' }));
        expect(input.textContent).toHaveLength(MAX_MSG_LENGTH + 1);
        expect(wrapper.classList.contains('limit-over')).toBe(true);
        expect(countValue.textContent).toBe('-1');
        vi.advanceTimersByTime(HOLD * 2);
        expect(status.textContent).toBe('');

        // Open again, the text over the limit is announced once the pause
        // has run.
        toggleChatDrawer();
        vi.advanceTimersByTime(HOLD - 1);
        expect(status.textContent).toBe('');
        vi.advanceTimersByTime(1);
        expect(status.textContent).toBe('chat.limit_reached');
      } finally {
        if (drawer.classList.contains('open')) toggleChatDrawer();
      }
    });
  });

  it('installs bubble copy gestures when the desktop chat starts already visible', async () => {
    const desktopMedia = window.matchMedia(DESKTOP_LAYOUT_QUERY);
    Object.defineProperty(desktopMedia, 'matches', { configurable: true, value: true });
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    document.body.innerHTML = `
      <div id="chat-drawer">
        <div id="chat-messages"><span id="chat-copy-hint"></span><div class="chat-empty"></div></div>
      </div>
    `;

    try {
      const [{ initChat }, { addChatMessage }] = await Promise.all([
        import('../chat.ts'),
        import('../chat-render.ts'),
      ]);
      initChat();

      addChatMessage('Peer', 'desktop copy', false);
      document
        .querySelector<HTMLElement>('.chat-bubble[data-chat-copy-text]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));

      await vi.waitFor(() => {
        expect(writeText).toHaveBeenCalledWith('desktop copy');
        expect(showToast).toHaveBeenCalledWith('chat.copied');
      });
    } finally {
      bus.emit('chat:clear-all');
      Object.defineProperty(desktopMedia, 'matches', { configurable: true, value: false });
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      } else {
        Reflect.deleteProperty(navigator, 'clipboard');
      }
    }
  });

  describe('message entry motion hooks', () => {
    function renderMessageShell(): void {
      document.body.innerHTML = `
        <div id="chat-drawer"></div>
        <div id="chat-messages"><div class="chat-empty"></div></div>
      `;
    }

    it('animates a new group and every continuation row from the same sender', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 9, 5));

      try {
        renderMessageShell();
        const { addChatMessage } = await import('../chat-render.ts');

        addChatMessage('Peer 1', 'first', false);
        addChatMessage('Peer 1', 'second', false);
        addChatMessage('Peer 1', 'third', false);

        const groups = document.querySelectorAll<HTMLElement>('.chat-group');
        expect(groups).toHaveLength(1);
        expect(groups[0].classList.contains('chat-enter')).toBe(true);

        const rows = groups[0].querySelectorAll<HTMLElement>('.chat-row');
        expect(rows).toHaveLength(3);
        expect(rows[0].classList.contains('chat-enter')).toBe(false);
        expect(rows[1].classList.contains('chat-enter')).toBe(true);
        expect(rows[2].classList.contains('chat-enter')).toBe(true);
        expect(rows[1].matches('.chat-row + .chat-row:not(:last-child)')).toBe(true);
        expect(rows[2].matches('.chat-row + .chat-row:last-child')).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('caps actual message rows even when one sender stays in a single group', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 9, 5));

      try {
        renderMessageShell();
        const { addChatMessage } = await import('../chat-render.ts');
        for (let index = 0; index < 205; index += 1) {
          addChatMessage('Peer 1', `message-${index}`, false, undefined, 1, 'member-1');
        }

        const rows = document.querySelectorAll<HTMLElement>('.chat-row');
        expect(rows).toHaveLength(200);
        expect(document.querySelectorAll('.chat-group')).toHaveLength(1);
        expect(rows[0]?.querySelector('.chat-text')?.textContent).toBe('message-5');
        expect(rows[199]?.querySelector('.chat-text')?.textContent).toBe('message-204');
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the rows someone reads until they are back at the bottom, up to a firm limit', async () => {
      renderMessageShell();
      const container = document.getElementById('chat-messages')!;
      const { addChatMessage } = await import('../chat-render.ts');
      const rows = () => container.querySelectorAll('.chat-row');
      const add = (count: number): void => {
        for (let index = 0; index < count; index += 1) {
          addChatMessage('Peer 1', 'row', false, undefined, 1, 'member-1');
        }
      };
      add(200);
      const oldest = rows()[0];
      let distance = 600;
      Object.defineProperty(container, 'scrollHeight', {
        configurable: true,
        get: () => distance,
      });

      add(200);
      expect(rows()[0]).toBe(oldest);
      expect(rows()).toHaveLength(400);
      add(1);
      expect(rows()).toHaveLength(400);
      expect(oldest?.isConnected).toBe(false);

      distance = 0;
      add(1);
      expect(rows()).toHaveLength(200);
    });

    it('groups by an explicit room-member key instead of a mutable or duplicated nickname', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 9, 5));

      try {
        renderMessageShell();
        const { addChatMessage } = await import('../chat-render.ts');

        addChatMessage('Minsu', 'phone', false, undefined, 1, 'member-minsu');
        addChatMessage('Minsu', 'laptop', false, undefined, 1, 'member-minsu');
        addChatMessage('Minsu', 'different account', false, undefined, 2, 'member-other');

        const groups = document.querySelectorAll<HTMLElement>('.chat-group');
        expect(groups).toHaveLength(2);
        expect(groups[0].dataset.senderId).toBe('member-minsu');
        expect(groups[0].querySelectorAll('.chat-row')).toHaveLength(2);
        expect(groups[1].dataset.senderId).toBe('member-other');
        expect(groups[1].querySelectorAll('.chat-row')).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('puts what a member writes after a rename under the new name', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 9, 5));

      try {
        renderMessageShell();
        const { addChatMessage } = await import('../chat-render.ts');

        addChatMessage('Minsu', 'before', false, undefined, 1, 'member-minsu');
        addChatMessage('Jiwoo', 'after', false, undefined, 1, 'member-minsu');
        addChatMessage('Jiwoo', 'again', false, undefined, 1, 'member-minsu');

        const groups = [...document.querySelectorAll<HTMLElement>('.chat-group')];
        expect(groups.map((group) => group.querySelector('.chat-sender')?.textContent)).toEqual([
          'Minsu #1',
          'Jiwoo #1',
        ]);
        expect(groups.map((group) => group.querySelectorAll('.chat-row').length)).toEqual([1, 2]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('uses the complete administrator-list crown silhouette for chat roles', async () => {
      renderMessageShell();
      const { addChatMessage } = await import('../chat-render.ts');

      addChatMessage('Owner', 'owner message', false, 'host', 0, 'member-owner');
      addChatMessage('Administrator', 'admin message', false, 'op', 1, 'member-admin');

      const expectedCrownPath = 'M5 16 3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm1 2h12v2H6z';
      expect(document.querySelector('.chat-badge-host .chat-crown path')?.getAttribute('d')).toBe(
        expectedCrownPath,
      );
      expect(document.querySelector('.chat-badge-op .chat-crown path')?.getAttribute('d')).toBe(
        expectedCrownPath,
      );
      // Named like the crowns of that list, for a screen reader.
      const named = [...document.querySelectorAll('.chat-sender [role="img"]')];
      expect(named.map((crown) => crown.getAttribute('aria-label'))).toEqual([
        t('connect.room_owner_role'),
        t('connect.administrator_role'),
      ]);
    });

    it('gives every standalone regular, system, and whisper group an entry motion hook', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 9, 5));

      try {
        renderMessageShell();
        const { addChatMessage, addSystemChatMessage, addWhisperMessage } =
          await import('../chat-render.ts');

        addChatMessage('Peer 1', 'hello', false);
        addChatMessage('Peer 2', 'hi', false);
        addSystemChatMessage('system update');
        addWhisperMessage('Peer 3', 'private hello', false);

        const groups = document.querySelectorAll<HTMLElement>('.chat-group');
        expect(groups).toHaveLength(4);
        expect(Array.from(groups).every((group) => group.classList.contains('chat-enter'))).toBe(
          true,
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('marks every chat text boundary from the text itself, including continuation rows', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 9, 5));

      try {
        renderMessageShell();
        const { addChatMessage, addSystemChatMessage, addWhisperMessage } =
          await import('../chat-render.ts');

        addChatMessage('小明们', 'かな', false);
        addChatMessage('小明们', 'ㄅㄆㄇ', false);
        addSystemChatMessage('系统说明');
        addWhisperMessage('Peer 3', '這麼好', false);

        const regularGroup = document.querySelector<HTMLElement>('.chat-group:not(.system)');
        expectFontClasses(
          regularGroup?.querySelector('.chat-sender'),
          'user-text-font',
          'user-text-font-zh-hans',
        );

        const regularTexts = regularGroup?.querySelectorAll<HTMLElement>('.chat-text');
        expect(regularGroup?.querySelector<HTMLElement>('.chat-sender')?.dir).toBe('auto');
        expect(Array.from(regularTexts ?? []).every((element) => element.dir === 'auto')).toBe(
          true,
        );
        expectFontClasses(regularTexts?.[0], 'user-text-font', 'user-text-font-ja');
        expectFontClasses(regularTexts?.[1], 'user-text-font', 'user-text-font-zh-hant');
        expectFontClasses(
          document.querySelector('.chat-group.system .chat-text'),
          'user-text-font',
          'user-text-font-zh-hans',
        );
        expectFontClasses(
          document.querySelector('.chat-group.whisper .chat-text'),
          'user-text-font',
          'user-text-font-zh-hant',
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the localized whisper label direction while isolating the peer name', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, 9, 5));
      document.documentElement.dir = 'rtl';

      const { t } = await import('../../i18n/index.ts');
      const tMock = vi.mocked(t);
      tMock.mockImplementation((key, params) => {
        const name = String(params?.name ?? '');
        if (key === 'chat.cmd_whisper_from') return `${name} سے سرگوشی`;
        if (key === 'chat.cmd_whisper_to') return `${name} کو سرگوشی`;
        return key;
      });

      try {
        renderMessageShell();
        const { addWhisperMessage } = await import('../chat-render.ts');
        addWhisperMessage('Peer 3', 'private hello', false);

        const label = document.querySelector<HTMLElement>('.whisper-label');
        const peerName = label?.querySelector<HTMLElement>('bdi');
        expect(label?.dir).toBe('rtl');
        expect(label?.textContent).toBe('Peer 3 سے سرگوشی');
        expect(peerName?.dir).toBe('auto');
        expect(peerName?.textContent).toBe('Peer 3');
      } finally {
        document.documentElement.removeAttribute('dir');
        tMock.mockImplementation((key) => key);
        vi.useRealTimers();
      }
    });
  });

  describe('Unread badge', () => {
    function renderChatShell(): void {
      document.body.innerHTML = `
        <button id="chat-preview-btn">
          <span id="chat-preview-badge"></span>
          <span class="chat-preview-text"></span>
        </button>
        <div id="chat-backdrop"></div>
        <div id="chat-drawer" data-chat-snap="half" tabindex="-1">
          <div class="chat-drawer-header"></div>
        </div>
        <div id="chat-messages" tabindex="-1"></div>
        <button id="btn-chat-scroll-down"></button>
        <button id="btn-chat-send"></button>
        <div class="chat-input-wrapper"><div id="chat-input" contenteditable="true"></div></div>
        <div id="chat-pinned-notice"></div>
      `;
    }

    it('keeps the hidden scroll control out of tab order and exposes it when needed', async () => {
      renderChatShell();
      const messages = document.getElementById('chat-messages') as HTMLElement;
      Object.defineProperties(messages, {
        scrollHeight: { configurable: true, value: 1_000 },
        clientHeight: { configurable: true, value: 400 },
        scrollTop: { configurable: true, writable: true, value: 600 },
      });
      const scrollTo = vi.fn();
      Object.defineProperty(messages, 'scrollTo', { configurable: true, value: scrollTo });

      const { initChat } = await import('../chat.ts');
      initChat();

      const button = document.getElementById('btn-chat-scroll-down') as HTMLButtonElement;
      expect(button.classList).not.toContain('show');
      expect(button.getAttribute('aria-hidden')).toBe('true');
      expect(button.tabIndex).toBe(-1);

      messages.scrollTop = 100;
      messages.dispatchEvent(new Event('scroll'));
      expect(button.classList).toContain('show');
      expect(button.getAttribute('aria-hidden')).toBe('false');
      expect(button.tabIndex).toBe(0);

      button.focus();
      messages.scrollTop = 600;
      messages.dispatchEvent(new Event('scroll'));
      expect(document.activeElement).toBe(messages);

      messages.scrollTop = 100;
      messages.dispatchEvent(new Event('scroll'));
      button.click();
      expect(scrollTo).toHaveBeenCalledWith({ top: 1_000, behavior: 'smooth' });
    });

    describe('a list that changes height on its own', () => {
      let resizeList: () => void = () => undefined;
      let clientHeight = 400;
      let scrollHeight = 1_000;

      function mountScrolledList(scrollTop: number): HTMLElement {
        renderChatShell();
        clientHeight = 400;
        scrollHeight = 1_000;
        document.getElementById('btn-chat-scroll-down')!.innerHTML =
          '<span id="chat-scroll-down-badge"></span>';
        const messages = document.getElementById('chat-messages') as HTMLElement;
        let top = scrollTop;
        Object.defineProperties(messages, {
          scrollHeight: { configurable: true, get: () => scrollHeight },
          clientHeight: { configurable: true, get: () => clientHeight },
          scrollTop: {
            configurable: true,
            get: () => top,
            set: (value: number) => {
              top = Math.max(0, Math.min(value, scrollHeight - clientHeight));
            },
          },
        });
        vi.stubGlobal(
          'ResizeObserver',
          class {
            private readonly callback: () => void;
            constructor(callback: () => void) {
              this.callback = callback;
            }
            observe(target: Element): void {
              if (target === messages) resizeList = this.callback;
            }
            disconnect(): void {}
          },
        );
        return messages;
      }

      function scrollTo(messages: HTMLElement, top: number): void {
        messages.scrollTop = top;
        messages.dispatchEvent(new Event('scroll'));
      }

      afterEach(() => {
        vi.unstubAllGlobals();
      });

      it('stays at the newest message when a notice or a taller composer takes height', async () => {
        const messages = mountScrolledList(600);
        const { initChat } = await import('../chat.ts');
        const { addChatMessage } = await import('../chat-render.ts');
        initChat();
        const button = document.getElementById('btn-chat-scroll-down')!;

        clientHeight = 320;
        // A scroll event that arrives before the resize is no reader's choice.
        messages.dispatchEvent(new Event('scroll'));
        resizeList();
        expect(messages.scrollTop).toBe(680);
        expect(button.classList).not.toContain('show');

        scrollHeight = 1_060;
        addChatMessage('Peer', 'next', false);
        messages.scrollTop = 680;
        clientHeight = 280;
        resizeList();
        expect(messages.scrollTop).toBe(780);
      });

      it('leaves someone who reads older messages where they are, with the button', async () => {
        const messages = mountScrolledList(600);
        const { initChat } = await import('../chat.ts');
        initChat();
        scrollTo(messages, 200);

        clientHeight = 320;
        resizeList();
        expect(messages.scrollTop).toBe(200);
        expect(document.getElementById('btn-chat-scroll-down')!.classList).toContain('show');
      });

      it('counts what arrives below a reader on the scroll-down button until the bottom', async () => {
        const messages = mountScrolledList(600);
        const { initChat } = await import('../chat.ts');
        const { addChatMessage, addNoticeChatMessage, addSystemChatMessage } =
          await import('../chat-render.ts');
        initChat();
        const badge = document.getElementById('chat-scroll-down-badge')!;

        addChatMessage('Peer', 'seen at the bottom', false);
        expect(badge.classList).not.toContain('show');

        scrollTo(messages, 200);
        addChatMessage('Peer', 'one', false);
        addSystemChatMessage('room event');
        addNoticeChatMessage('Peer', 'pinned above');
        expect(badge.textContent).toBe('1');
        expect(badge.classList).toContain('show');
        for (let index = 0; index < 9; index += 1) addChatMessage('Peer', `${index}`, false);
        expect(badge.textContent).toBe('9+');

        scrollTo(messages, 600);
        expect(badge.classList).not.toContain('show');

        scrollTo(messages, 0);
        addChatMessage('Peer', 'again', false);
        expect(badge.textContent).toBe('1');
        scrollHeight = 400;
        bus.emit('chat:clear-all');
        expect(badge.classList).not.toContain('show');
      });
    });

    it('uses the shared reduced-motion scroll path for the chat jump control', async () => {
      renderChatShell();
      const messages = document.getElementById('chat-messages') as HTMLElement;
      Object.defineProperties(messages, {
        scrollHeight: { configurable: true, value: 1_000 },
        clientHeight: { configurable: true, value: 400 },
        scrollTop: { configurable: true, writable: true, value: 100 },
      });
      const scrollTo = vi.fn();
      Object.defineProperty(messages, 'scrollTo', { configurable: true, value: scrollTo });
      vi.spyOn(window, 'matchMedia').mockReturnValue({
        matches: true,
      } as MediaQueryList);

      const { initChat } = await import('../chat.ts');
      initChat();
      document.getElementById('btn-chat-scroll-down')?.click();

      expect(scrollTo).toHaveBeenCalledWith({ top: 1_000, behavior: 'auto' });
    });

    it.each(['composing', 'legacy'])(
      'preserves the chat drawer and suggestions during %s IME Escape',
      async (mode) => {
        renderChatShell();
        vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
        const { initChat, toggleChatDrawer } = await import('../chat.ts');
        initChat();
        toggleChatDrawer();
        const input = document.getElementById('chat-input')!;
        const drawer = document.getElementById('chat-drawer')!;
        drawer.appendChild(input);
        input.focus();
        input.textContent = '/';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            isComposing: mode === 'composing',
            keyCode: mode === 'legacy' ? 229 : 0,
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(drawer.classList.contains('open')).toBe(true);
        expect(input.getAttribute('aria-expanded')).toBe('true');
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
        expect(input.getAttribute('aria-expanded')).toBe('false');
        expect(drawer.classList.contains('open')).toBe(true);
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
        expect(drawer.classList.contains('open')).toBe(false);
      },
    );

    it('exposes command suggestions as an active-descendant combobox', async () => {
      renderChatShell();
      const { initChat } = await import('../chat.ts');
      initChat();
      const input = document.getElementById('chat-input')!;

      input.textContent = '/';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      const list = document.getElementById('chat-command-suggestions')!;
      const options = list.querySelectorAll<HTMLElement>('[role="option"]');
      expect(input.getAttribute('role')).toBe('combobox');
      expect(input.getAttribute('aria-autocomplete')).toBe('list');
      expect(input.getAttribute('aria-controls')).toBe(list.id);
      expect(input.getAttribute('aria-expanded')).toBe('true');
      expect(list.getAttribute('role')).toBe('listbox');
      expect(list.getAttribute('aria-label')).toBe(t('chat.cmd_list_aria'));
      expect(options.length).toBeGreaterThan(1);
      expect(options[0]?.getAttribute('aria-selected')).toBe('true');
      expect(input.getAttribute('aria-activedescendant')).toBe(options[0]?.id);

      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
      expect(options[0]?.getAttribute('aria-selected')).toBe('false');
      expect(options[1]?.getAttribute('aria-selected')).toBe('true');
      expect(input.getAttribute('aria-activedescendant')).toBe(options[1]?.id);

      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    });

    it('puts the row chosen with the arrows in the composer on Enter, and sends typed text as it is', async () => {
      renderChatShell();
      setState('network.appRole', 'host');
      const { initChat } = await import('../chat.ts');
      initChat();
      const input = document.getElementById('chat-input')!;
      const press = (key: string, init: KeyboardEventInit = {}) =>
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
        );
      const type = (value: string) => {
        input.textContent = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };

      type('/');
      press('ArrowDown');
      press('Enter');
      expect(input.textContent).toBe('/users ');
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('.chat-group.system')).toBeNull();
      press('Enter');
      expect(input.textContent).toBe('');
      expect(document.querySelector('.chat-group.system')?.textContent).toContain(
        'chat.cmd_users_title',
      );

      // Typing after the arrows starts over: nothing is chosen any more.
      type('/');
      press('ArrowDown');
      type('/help');
      press('Enter');
      expect(input.textContent).toBe('');
      expect(document.getElementById('chat-messages')?.textContent).toContain(
        'chat.cmd_help_title',
      );
    });

    it('opens the command list for a full-width slash and lists it from the top', async () => {
      renderChatShell();
      const { initChat } = await import('../chat.ts');
      initChat();
      const input = document.getElementById('chat-input')!;
      const list = document.getElementById('chat-command-suggestions')!;
      const reveal = vi.fn();
      bus.on('ui:scrollbar-reveal', reveal);
      list.scrollTop = 40;

      input.textContent = '／';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(input.getAttribute('aria-expanded')).toBe('true');
      expect(list.scrollTop).toBe(0);
      // app.ts gives every marked scroller its bar, which shows on opening.
      expect(list.matches('[data-custom-scroll][data-custom-scroll-contained]')).toBe(true);
      expect(reveal).toHaveBeenCalledWith(list);

      input.textContent = '/notice\u3000';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(input.getAttribute('aria-expanded')).toBe('false');
    });

    it.each(['/kick', '/'])(
      'closes the command list when the send button leaves %s in the composer',
      async (draft) => {
        renderChatShell();
        setState('network.appRole', 'host');
        const { initChat, sendChatMessage } = await import('../chat.ts');
        initChat();
        const input = document.getElementById('chat-input')!;
        const list = document.getElementById('chat-command-suggestions')!;
        input.textContent = draft;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(list.hidden).toBe(false);

        sendChatMessage();
        expect(document.querySelector('.chat-group.system')).not.toBeNull();
        expect(input.textContent).toBe(draft);
        expect(list.hidden).toBe(true);
        expect(input.getAttribute('aria-expanded')).toBe('false');

        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(list.hidden).toBe(false);
      },
    );

    it.each([
      // Room for 234px: the stylesheet's own height cuts the seventh 36px row.
      { name: '36px rows', limit: 234, twoLines: -1, fit: '234px' },
      // 186px would end 6px into the sixth row, above its text.
      { name: '36px rows on a short phone', limit: 186, twoLines: -1, fit: '162px' },
      // The sixth row has two lines and would end with the list.
      { name: 'a two-line row at the edge', limit: 234, twoLines: 5, fit: '214px' },
      { name: 'no overflow', limit: 5000, twoLines: -1, fit: '' },
    ])('ends the command list inside a line of text: $name', async ({ limit, twoLines, fit }) => {
      renderChatShell();
      setState('network.appRole', 'host');
      const { initChat } = await import('../chat.ts');
      initChat();
      const input = document.getElementById('chat-input')!;
      const list = document.getElementById('chat-command-suggestions')!;
      // Rows of 10px padding around 16px lines, one below the other.
      const rowTop = (index: number) => index * 36 + (twoLines >= 0 && index > twoLines ? 16 : 0);
      const indexOf = (element: Element) =>
        Array.from(list.children).indexOf(element.closest('.chat-cmd-item')!);
      const linesOf = (element: Element) =>
        element.matches('.chat-cmd-desc') && indexOf(element) === twoLines ? 2 : 1;
      vi.spyOn(list, 'clientHeight', 'get').mockReturnValue(limit);
      vi.spyOn(list, 'scrollHeight', 'get').mockReturnValue(576);
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return rowTop(indexOf(this)) + 10;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return linesOf(this) * 16;
      });
      Object.defineProperty(Range.prototype, 'getClientRects', {
        configurable: true,
        value(this: Range) {
          const lines = linesOf(this.startContainer as Element);
          return Array.from({ length: lines }, (_, line) => ({ top: line * 16 }));
        },
      });
      onTestFinished(() => {
        vi.restoreAllMocks();
        Reflect.deleteProperty(Range.prototype, 'getClientRects');
      });

      input.textContent = '/';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(list.style.getPropertyValue('--chat-cmd-fit')).toBe(fit);
    });

    it('removes no node while a command is typed, so Ctrl+Z takes back the whole text', async () => {
      renderChatShell();
      const { t } = await import('../../i18n/index.ts');
      vi.mocked(t).mockImplementation((key: string) =>
        key === 'chat.cmd_u_nick' ? '/nick [name]' : key,
      );
      onTestFinished(() => {
        vi.mocked(t).mockImplementation((key: string) => key);
      });
      const { initChat } = await import('../chat.ts');
      initChat();
      const input = document.getElementById('chat-input')!;
      const list = document.getElementById('chat-command-suggestions')!;
      const text = input.appendChild(document.createTextNode(''));
      const observer = new MutationObserver(() => undefined);
      observer.observe(document.body, { childList: true, subtree: true });
      const type = (value: string) => {
        text.data = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };

      type('/');
      const all = list.querySelectorAll('[role="option"]:not([hidden])').length;
      type('/ni');
      const shown = list.querySelectorAll<HTMLElement>('[role="option"]:not([hidden])');
      expect(all).toBeGreaterThan(shown.length);
      expect(shown).toHaveLength(1);
      expect(shown[0]!.querySelector('.chat-cmd-usage')?.textContent).toBe('/nick [name]');
      expect(input.getAttribute('aria-activedescendant')).toBe(shown[0]!.id);
      type('/nick ');
      type('/nick a');
      type('/');
      expect(list.querySelectorAll('[role="option"]:not([hidden])')).toHaveLength(all);
      const removed = observer.takeRecords().filter(({ removedNodes }) => removedNodes.length > 0);
      observer.disconnect();
      expect(removed).toEqual([]);
    });

    it('clears unread badge when chat is cleared remotely', async () => {
      renderChatShell();
      const { initChat } = await import('../chat.ts');
      initChat();

      bus.emit('chat:message-rendered', 'Peer', 'hello', false);
      const badge = document.getElementById('chat-preview-badge') as HTMLElement;
      expect(badge.textContent).toBe('1');
      expect(badge.classList.contains('show')).toBe(true);

      bus.emit('chat:clear-all');
      expect(badge.textContent).toBe('0');
      expect(badge.classList.contains('show')).toBe(false);
    });

    describe('main screen preview and unread marks', () => {
      const mainTab = () => document.getElementById('tab-play')!;
      const navButton = () => document.getElementById('nav-play')!;
      const badge = () => document.getElementById('chat-preview-badge')!;
      const preview = () => document.querySelector<HTMLElement>('.chat-preview-text')!;
      const receive = (text = 'hello') => bus.emit('chat:message-rendered', 'Minsu', text, false);
      const openTab = (tab: string) => {
        mainTab().classList.toggle('active', tab === 'play');
        bus.emit('ui:tab-changed', tab);
      };
      const serviceNotice = (id: string, text: string) =>
        bus.emit('chat:notice-message', 'MUSIXQUARE', text, 123, { source: 'service', id });

      beforeEach(async () => {
        renderChatShell();
        document.body.insertAdjacentHTML(
          'beforeend',
          '<div id="tab-play" class="active"></div><button id="nav-play"><span>Home</span></button>',
        );
        preview().setAttribute('data-i18n', 'chat.start');
        const { initChat } = await import('../chat.ts');
        initChat();
      });

      it('says whether a line is a whisper or a notice, and in which direction', async () => {
        const { addNoticeChatMessage, addWhisperMessage } = await import('../chat-render.ts');
        vi.mocked(t).mockImplementation(((key: string, params?: { name?: string }) =>
          params?.name ? `${key}(${params.name})` : key) as typeof t);
        try {
          addWhisperMessage('Minsu', 'psst', false);
          expect(preview().textContent).toBe('chat.preview_whisper_from(Minsu): psst');
          // The name and the message are cut on their own when the line is full.
          expect(preview().querySelector('.chat-preview-name')?.textContent).toBe('Minsu');
          expect(preview().querySelector('.chat-preview-message')?.textContent).toBe('psst');
          addWhisperMessage('Minsu', 'me too', true);
          expect(preview().textContent).toBe('chat.preview_whisper_to(Minsu): me too');
          expect(badge().textContent).toBe('1');
          addNoticeChatMessage('Minsu', 'break at nine');
          expect(preview().textContent).toBe('chat.cmd_notice_prefix · Minsu: break at nine');
        } finally {
          vi.mocked(t).mockImplementation(((key: string) => key) as typeof t);
        }
      });

      it('says how many messages are unread in the name of the chat button', () => {
        const button = document.getElementById('chat-preview-btn')!;
        vi.mocked(t).mockImplementation(((key: string, params?: { count?: number }) =>
          params?.count ? `${key}(${params.count})` : key) as typeof t);
        try {
          receive();
          receive();
          expect(button.getAttribute('aria-label')).toBe('chat.open_unread(2)');
          // A language change rewrites every element that carries the key.
          expect(button.hasAttribute('data-i18n-aria-label')).toBe(false);
          button.setAttribute('aria-label', 'the old language');
          bus.emit('i18n:changed', 'ko');
          expect(button.getAttribute('aria-label')).toBe('chat.open_unread(2)');

          bus.emit('chat:clear-all');
          expect(button.getAttribute('aria-label')).toBe('chat.open');
          expect(button.getAttribute('data-i18n-aria-label')).toBe('chat.open');
        } finally {
          vi.mocked(t).mockImplementation(((key: string) => key) as typeof t);
        }
      });

      it('reads a new notice once, where the chat can be heard', async () => {
        vi.useFakeTimers();
        document.body.insertAdjacentHTML(
          'beforeend',
          '<span id="chat-notice-status-closed"></span>',
        );
        document
          .getElementById('chat-drawer')!
          .insertAdjacentHTML('beforeend', '<span id="chat-notice-status"></span>');
        const spoken = () =>
          ['chat-notice-status-closed', 'chat-notice-status'].map(
            (id) => document.getElementById(id)!.textContent,
          );
        const line = (text: string) =>
          `chat.cmd_notice_prefix · \u2068HOST\u2069: \u2068${text}\u2069`;
        const { toggleChatDrawer } = await import('../chat.ts');
        const { restoreRoomNotice } = await import('../chat-render.ts');
        try {
          receive('an ordinary message');
          expect(spoken()).toEqual(['', '']);

          bus.emit('chat:notice-message', 'HOST', 'come to the stage', 123);
          expect(spoken()).toEqual([line('come to the stage'), '']);
          vi.advanceTimersByTime(5_000);
          expect(spoken()).toEqual(['', '']);

          // Back in the room, the notice this device has already is no news.
          restoreRoomNotice('HOST', 'come to the stage', 123);
          bus.emit('i18n:changed', 'ko');
          expect(spoken()).toEqual(['', '']);

          toggleChatDrawer();
          bus.emit('chat:notice-message', 'HOST', 'break at nine', 124);
          expect(spoken()).toEqual(['', line('break at nine')]);
        } finally {
          if (document.getElementById('chat-drawer')!.classList.contains('open'))
            toggleChatDrawer();
          vi.useRealTimers();
        }
      });

      it('goes back to the starter text when the chat is cleared', () => {
        receive('to be cleared');
        // A language change rewrites every element that carries the key.
        expect(preview().hasAttribute('data-i18n')).toBe(false);
        bus.emit('chat:clear-all');
        expect(preview().textContent).toBe('chat.start');
        expect(preview().getAttribute('data-i18n')).toBe('chat.start');
      });

      it('takes a withdrawn service notice out of the preview and the count', () => {
        receive('still here');
        serviceNotice('A', 'maintenance tonight');
        expect(badge().textContent).toBe('2');
        expect(preview().textContent).toContain('maintenance tonight');

        bus.emit('chat:service-notice-withdrawn', 'A');
        expect(badge().textContent).toBe('1');
        expect(preview().textContent).toContain('still here');
      });

      it('keeps newer messages and read counts when a service notice is withdrawn', () => {
        serviceNotice('A', 'maintenance tonight');
        document.getElementById('chat-preview-btn')!.click();
        document.getElementById('chat-preview-btn')!.click();
        bus.emit('ui:close-chat-drawer');
        expect(badge().classList).not.toContain('show');
        receive('newer');
        bus.emit('chat:service-notice-withdrawn', 'A');
        expect(badge().textContent).toBe('1');
        expect(preview().textContent).toContain('newer');
      });

      it('takes a withdrawn room notice out of the preview and the count', () => {
        receive('still here');
        bus.emit('chat:notice-message', 'HOST', 'wrong time', 123);
        bus.emit('chat:notice-message', 'HOST', 'wrong again', 124);
        expect(badge().textContent).toBe('3');
        expect(preview().textContent).toContain('wrong again');

        bus.emit('chat:room-notice-withdrawn');
        expect(badge().textContent).toBe('2');
        expect(preview().textContent).toContain('still here');
      });

      it('shows a notice that comes up from below a newer one, without counting it', async () => {
        const { restoreRoomNotice } = await import('../chat-render.ts');
        const banner =
          '<div id="chat-pinned-notice" hidden><button id="btn-chat-notice-close"></button><span id="chat-pinned-notice-label"></span><span id="chat-pinned-notice-text"></span></div>';
        document.getElementById('chat-pinned-notice')!.outerHTML = banner;
        openTab('playlist');
        bus.emit('chat:notice-message', 'MUSIXQUARE', 'maintenance tonight', 500, {
          source: 'service',
          id: 'A',
        });
        restoreRoomNotice('HOST', 'break at nine', 100);
        expect(preview().textContent).toContain('maintenance tonight');
        expect(badge().textContent).toBe('1');

        bus.emit('chat:service-notice-withdrawn', 'A');
        expect(document.getElementById('chat-pinned-notice-text')!.textContent).toBe(
          'break at nine',
        );
        expect(preview().textContent).toBe('chat.cmd_notice_prefix · HOST: break at nine');
        expect(badge().classList).not.toContain('show');
        expect(navButton().classList).not.toContain('has-unread');

        // It is a room notice like any other from here on.
        bus.emit('chat:room-notice-withdrawn');
        expect(preview().textContent).toBe('chat.start');
        expect(badge().classList).not.toContain('show');
      });

      it.each(['room', 'service'])(
        'leaves newer chat in the line when a %s notice comes up from below another one',
        async (late) => {
          const { restoreRoomNotice } = await import('../chat-render.ts');
          document.getElementById('chat-pinned-notice')!.innerHTML =
            '<span id="chat-pinned-notice-label"></span><span id="chat-pinned-notice-text"></span>';
          // The one posted later covers the other from the start.
          bus.emit('chat:notice-message', 'MUSIXQUARE', 'maintenance tonight', 500, {
            source: 'service',
            id: 'A',
          });
          restoreRoomNotice('HOST', 'break at nine', late === 'room' ? 100 : 900);
          receive('first');
          receive('newest question');
          if (late === 'room') bus.emit('chat:service-notice-withdrawn', 'A');
          else bus.emit('chat:room-notice-withdrawn');
          expect(document.getElementById('chat-pinned-notice-text')!.textContent).toBe(
            late === 'room' ? 'break at nine' : 'maintenance tonight',
          );
          expect(preview().textContent).toBe('Minsu: newest question');
        },
      );

      it('leaves the line alone when a notice seen before comes up again', () => {
        document.getElementById('chat-pinned-notice')!.innerHTML =
          '<span id="chat-pinned-notice-label"></span><span id="chat-pinned-notice-text"></span>';
        bus.emit('chat:notice-message', 'HOST', 'break at nine', 100);
        serviceNotice('A', 'maintenance tonight');
        receive('newer');
        bus.emit('chat:service-notice-withdrawn', 'A');
        expect(preview().textContent).toBe('Minsu: newer');
      });

      it('marks the main tab only for chat that arrives while another tab is open', () => {
        receive();
        openTab('playlist');
        expect(navButton().classList).not.toContain('has-unread');

        receive();
        expect(navButton().classList).toContain('has-unread');
        expect(navButton().getAttribute('aria-label')).toBe('nav.home_new_chat');
        expect(navButton().getAttribute('data-i18n-aria-label')).toBe('nav.home_new_chat');

        openTab('settings');
        expect(navButton().classList).toContain('has-unread');
        openTab('play');
        expect(navButton().classList).not.toContain('has-unread');
        expect(navButton().getAttribute('aria-label')).toBe('nav.home');
        expect(navButton().getAttribute('data-i18n-aria-label')).toBe('nav.home');
        expect(badge().textContent).toBe('2');

        openTab('playlist');
        expect(navButton().classList).not.toContain('has-unread');
        bus.emit('chat:message-rendered', 'Me', 'mine', true);
        expect(navButton().classList).not.toContain('has-unread');
        serviceNotice('A', 'maintenance tonight');
        expect(navButton().classList).toContain('has-unread');
        bus.emit('chat:service-notice-withdrawn', 'A');
        expect(navButton().classList).not.toContain('has-unread');
        expect(badge().textContent).toBe('2');
      });
    });

    it('draws the new-chat dot beside the note only while the tab is marked', () => {
      const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
      expect(page.querySelectorAll('.nav-unread-dot')).toHaveLength(1);
      expect(page.querySelector('#nav-play svg > circle.nav-unread-dot')).not.toBeNull();
      const css = readFileSync('css/style.css', 'utf8');
      expect(css).toMatch(/\n {2}\.nav-unread-dot \{\s*display: none;/u);
      expect(css).toMatch(/\.nav-item\.has-unread \.nav-unread-dot \{\s*display: inline;/u);
    });

    it('keeps marks stacked on a letter inside their own bubble', () => {
      const css = readFileSync('css/style.css', 'utf8');
      expect(css).toMatch(/\n {2}\.chat-bubble \{[^}]*overflow: hidden;/u);
      expect(css).toMatch(/\.chat-bubble\.has-youtube \{[^}]*overflow: visible;/u);
    });

    it('counts nothing as unread while the wide layout shows the chat', async () => {
      renderChatShell();
      const { initChat } = await import('../chat.ts');
      initChat();
      // chat.ts keeps this one query object from its first import.
      const setWide = (matches: boolean) => {
        Object.assign(defaultMediaQueryList, { matches });
        for (const [type, listener] of vi.mocked(defaultMediaQueryList.addEventListener).mock.calls)
          if (type === 'change') (listener as () => void)();
      };
      const badge = document.getElementById('chat-preview-badge')!;
      const receive = () => bus.emit('chat:message-rendered', 'Peer', 'hello', false);
      try {
        receive();
        expect(badge.textContent).toBe('1');
        setWide(true);
        expect(badge.classList).not.toContain('show');

        receive();
        setWide(false);
        expect(badge.classList).not.toContain('show');
        receive();
        expect(badge.textContent).toBe('1');
      } finally {
        Object.assign(defaultMediaQueryList, { matches: false });
      }
    });

    describe('a gap in the PRO channel', () => {
      const health = (status: 'reconnecting' | 'exhausted' | 'recovered' | 'healthy') =>
        setState('network.signalingHealth', { status, attempt: 0, maxAttempts: 5 });
      const gapRows = () =>
        [...document.querySelectorAll('.chat-group.system .chat-text')].filter(
          (row) => row.textContent === 'chat.missed_while_disconnected',
        );
      const enterRoom = async (kind: 'pro' | 'standard', others: number) => {
        renderChatShell();
        setState('room.context', {
          kind,
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: [],
        });
        setState('network.myId', 'me');
        setState(
          'network.lastKnownDeviceList',
          ['me', 'other'].slice(0, others + 1).map((id) => ({
            id,
            label: id,
            isHost: false,
            isOp: false,
            status: 'connected',
          })),
        );
        const { initChat } = await import('../chat.ts');
        initChat();
      };

      it('says once that messages from the gap are missing until a new one arrives', async () => {
        await enterRoom('pro', 1);
        const { addChatMessage, addSystemChatMessage } = await import('../chat-render.ts');
        health('reconnecting');
        expect(gapRows()).toHaveLength(0);
        health('recovered');
        expect(gapRows()).toHaveLength(1);

        addSystemChatMessage('someone left');
        health('healthy');
        health('reconnecting');
        health('exhausted');
        health('recovered');
        expect(gapRows()).toHaveLength(1);

        addChatMessage('other', 'back again', false);
        health('reconnecting');
        health('recovered');
        expect(gapRows()).toHaveLength(2);
      });

      it.each([
        ['nobody else is in the PRO room', 'pro', 0],
        ['the room is a Standard room', 'standard', 1],
      ] as const)('says nothing when %s', async (_label, kind, others) => {
        await enterRoom(kind, others);
        health('reconnecting');
        health('recovered');
        expect(gapRows()).toHaveLength(0);
      });
    });

    describe('history Back surface settlement', () => {
      beforeEach(() => {
        vi.useFakeTimers();
        __resetModalStackForTests();
        renderChatShell();
        vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      });

      afterEach(() => {
        __resetModalStackForTests();
        clearAllManagedTimers();
        vi.useRealTimers();
      });

      function finishTransform(drawer: HTMLElement): void {
        const event = new Event('transitionend');
        Object.defineProperty(event, 'propertyName', { value: 'transform' });
        drawer.dispatchEvent(event);
      }

      // The sheet has no Close (owner decision 2026-10-30): Back, a tap on its
      // handle and an outside tap close it.
      it.each(['back', 'handle', 'backdrop'] as const)(
        'waits for the drawer transform after closing through %s',
        async (source) => {
          const { initChat, toggleChatDrawer } = await import('../chat.ts');
          initChat();
          const drawer = document.getElementById('chat-drawer')!;
          toggleChatDrawer();
          await whenBackSurfaceSettled(); // Opening is not a closing surface.
          finishTransform(drawer);

          const handle = drawer.querySelector<HTMLElement>('.chat-drawer-header')!;
          if (source === 'back') expect(offerBackToTopWindow().handled).toBe(true);
          else if (source === 'handle') handle.click();
          else document.getElementById('chat-backdrop')!.click();
          const observed = vi.fn();
          const settled = whenBackSurfaceSettled().then(observed);
          await Promise.resolve();
          expect(drawer.classList.contains('open')).toBe(false);
          expect(observed).not.toHaveBeenCalled();

          const unrelated = new Event('transitionend', { bubbles: true });
          Object.defineProperty(unrelated, 'propertyName', { value: 'opacity' });
          drawer.dispatchEvent(unrelated);
          await Promise.resolve();
          expect(observed).not.toHaveBeenCalled();

          finishTransform(drawer);
          await settled;
          expect(observed).toHaveBeenCalledOnce();
        },
      );

      it('uses the existing drawer fallback when transform completion is missing', async () => {
        const { initChat, toggleChatDrawer } = await import('../chat.ts');
        initChat();
        toggleChatDrawer();
        toggleChatDrawer();
        const observed = vi.fn();
        const settled = whenBackSurfaceSettled().then(observed);

        await vi.advanceTimersByTimeAsync(699);
        expect(observed).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await settled;
        expect(observed).toHaveBeenCalledOnce();
      });

      it('releases a superseded close when reopened and waits for a new close', async () => {
        const { initChat, toggleChatDrawer } = await import('../chat.ts');
        initChat();
        const drawer = document.getElementById('chat-drawer')!;
        toggleChatDrawer();
        toggleChatDrawer();
        const superseded = whenBackSurfaceSettled();
        toggleChatDrawer();
        await superseded;
        expect(drawer.classList.contains('open')).toBe(true);

        toggleChatDrawer();
        const observed = vi.fn();
        const settled = whenBackSurfaceSettled().then(observed);
        await Promise.resolve();
        expect(observed).not.toHaveBeenCalled();
        finishTransform(drawer);
        await settled;
        expect(observed).toHaveBeenCalledOnce();
      });

      it.each(['reinit', 'session-end'] as const)(
        'releases a pending drawer close on %s',
        async (reason) => {
          const { initChat, toggleChatDrawer } = await import('../chat.ts');
          setState('setup.sessionStarted', true);
          initChat();
          toggleChatDrawer();
          toggleChatDrawer();
          const observed = vi.fn();
          const settled = whenBackSurfaceSettled().then(observed);
          await Promise.resolve();
          expect(observed).not.toHaveBeenCalled();

          if (reason === 'reinit') initChat();
          else setState('setup.sessionStarted', false);
          await settled;
          expect(observed).toHaveBeenCalledOnce();
        },
      );
    });

    describe('cover over the play panel', () => {
      const covered = () => document.body.hasAttribute('data-visualizer-covered');
      const settle = (propertyName: 'transform' | 'height') => {
        const event = new Event('transitionend');
        Object.defineProperty(event, 'propertyName', { value: propertyName });
        document.getElementById('chat-drawer')!.dispatchEvent(event);
      };
      const key = (name: string) =>
        document
          .querySelector('.chat-drawer-header')!
          .dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
      const openAt = async (width: number, height: number) => {
        vi.useFakeTimers();
        renderChatShell();
        vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width);
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
        document.documentElement.style.setProperty('--app-height', `${height}px`);
        const { initChat, toggleChatDrawer } = await import('../chat.ts');
        initChat();
        toggleChatDrawer();
        return toggleChatDrawer;
      };
      afterEach(async () => {
        const { toggleChatDrawer } = await import('../chat.ts');
        if (document.getElementById('chat-drawer')?.classList.contains('open')) toggleChatDrawer();
        document.documentElement.style.removeProperty('--app-height');
        vi.useRealTimers();
      });

      it('rests what is behind a full-height sheet until the sheet starts to leave', async () => {
        await openAt(390, 844);
        settle('transform');
        expect(covered()).toBe(false);

        key('ArrowUp');
        expect(covered()).toBe(false);
        settle('height');
        expect(covered()).toBe(true);

        key('ArrowDown');
        expect(covered()).toBe(false);
        settle('height');
        expect(covered()).toBe(false);
      });

      it('wakes it as soon as a drag begins and covers again once the sheet is back', async () => {
        await openAt(390, 844);
        settle('transform');
        key('ArrowUp');
        settle('height');
        const header = document.querySelector('.chat-drawer-header')!;
        header.dispatchEvent(
          new MouseEvent('mousedown', { button: 0, clientY: 10, bubbles: true }),
        );
        expect(covered()).toBe(false);
        window.dispatchEvent(new MouseEvent('mousemove', { clientY: 30 }));
        window.dispatchEvent(new MouseEvent('mouseup', { clientY: 30 }));
        expect(covered()).toBe(false);
        settle('height');
        expect(covered()).toBe(true);
      });

      it('covers a low landscape page once the sheet is up and wakes it as the sheet closes', async () => {
        const toggleChatDrawer = await openAt(844, 390);
        expect(covered()).toBe(false);
        settle('transform');
        expect(covered()).toBe(true);
        toggleChatDrawer();
        expect(covered()).toBe(false);
        settle('transform');
        expect(covered()).toBe(false);
      });
    });

    it('reveals the drawer scrollbar when the chat surface opens', async () => {
      renderChatShell();
      const { toggleChatDrawer } = await import('../chat.ts');
      const reveal = vi.fn();
      bus.on('ui:scrollbar-reveal', reveal);

      toggleChatDrawer();

      const drawer = document.getElementById('chat-drawer')!;
      const settled = new Event('transitionend');
      Object.defineProperty(settled, 'propertyName', { value: 'transform' });
      drawer.dispatchEvent(settled);
      expect(reveal).toHaveBeenCalledWith(drawer);
      toggleChatDrawer();
    });

    it('settles only the latest scrollbar transition across rapid drawer toggles', async () => {
      renderChatShell();
      const { toggleChatDrawer } = await import('../chat.ts');
      const reveal = vi.fn();
      const relayout = vi.fn();
      bus.on('ui:scrollbar-reveal', reveal);
      bus.on('ui:scrollbar-relayout', relayout);

      toggleChatDrawer();
      toggleChatDrawer();
      toggleChatDrawer();

      reveal.mockClear();
      relayout.mockClear();
      const drawer = document.getElementById('chat-drawer')!;
      const settled = new Event('transitionend');
      Object.defineProperty(settled, 'propertyName', { value: 'transform' });
      drawer.dispatchEvent(settled);
      drawer.dispatchEvent(settled);

      expect(reveal).toHaveBeenCalledTimes(1);
      expect(reveal).toHaveBeenCalledWith(drawer);
      expect(relayout).not.toHaveBeenCalled();

      toggleChatDrawer();
    });

    it.each(['touchend', 'touchcancel', 'mouse'] as const)(
      'keeps the first drawer touch through another input %s and accepts the next gesture',
      async (otherEnd) => {
        const page = new DOMParser().parseFromString(
          readFileSync('index.html', 'utf8'),
          'text/html',
        );
        document.body.innerHTML = page.body.innerHTML;
        vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
        document.documentElement.style.setProperty('--app-height', '844px');
        const drawer = document.getElementById('chat-drawer')!;
        drawer.getBoundingClientRect = vi.fn(() => {
          const height =
            Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height')) ||
            (drawer.dataset.chatSnap === 'full' ? 844 : 422);
          return {
            x: 0,
            y: 844 - height,
            width: 390,
            height,
            top: 844 - height,
            right: 390,
            bottom: 844,
            left: 0,
            toJSON: () => ({}),
          };
        });
        const { initChat, toggleChatDrawer } = await import('../chat.ts');
        initChat();
        if (!drawer.classList.contains('open')) toggleChatDrawer();
        const header = drawer.querySelector<HTMLElement>('.chat-drawer-header')!;
        const point = (identifier: number, clientY: number): Touch => ({
          identifier,
          target: header,
          clientX: 0,
          clientY,
          pageX: 0,
          pageY: clientY,
          screenX: 0,
          screenY: clientY,
          radiusX: 1,
          radiusY: 1,
          rotationAngle: 0,
          force: 1,
        });
        const touch = (type: string, touches: Touch[], changedTouches: Touch[]) => {
          header.dispatchEvent(
            new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches }),
          );
        };
        try {
          touch('touchstart', [point(1, 600)], [point(1, 600)]);
          touch('touchmove', [point(1, 560)], [point(1, 560)]);
          expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'))).toBe(462);
          if (otherEnd === 'mouse') {
            header.dispatchEvent(
              new MouseEvent('mousedown', { bubbles: true, button: 0, clientY: 560 }),
            );
            window.dispatchEvent(new MouseEvent('mousemove', { clientY: 700 }));
            window.dispatchEvent(new MouseEvent('mouseup', { clientY: 700 }));
          } else {
            touch('touchstart', [point(1, 560), point(2, 560)], [point(2, 560)]);
            touch(otherEnd, [point(1, 560)], [point(2, 560)]);
          }
          expect(drawer.classList.contains('is-dragging')).toBe(true);
          touch('touchmove', [point(1, 500)], [point(1, 500)]);
          expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'))).toBe(522);
          touch('touchend', [], [point(1, 500)]);
          expect(drawer.dataset.chatSnap).toBe('full');
          expect(drawer.classList.contains('is-dragging')).toBe(false);

          toggleChatDrawer();
          toggleChatDrawer();
          // A touch elsewhere on the document is first in touches, but only the
          // changed local touch starts this header's next gesture.
          touch('touchstart', [point(3, 100), point(4, 600)], [point(4, 600)]);
          touch('touchmove', [point(3, 100), point(4, 500)], [point(4, 500)]);
          expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'))).toBe(522);
          touch('touchcancel', [point(3, 100)], [point(4, 500)]);
          expect(drawer.dataset.chatSnap).toBe('half');
          expect(drawer.classList.contains('is-dragging')).toBe(false);
          touch('touchstart', [point(5, 600)], [point(5, 600)]);
          touch('touchcancel', [], []);
          expect(drawer.classList.contains('is-dragging')).toBe(false);
          expect(drawer.dataset.chatSnap).toBe('half');
        } finally {
          if (drawer.classList.contains('open')) toggleChatDrawer();
          document.documentElement.style.removeProperty('--app-height');
        }
      },
    );

    it('uses adjacent detents normally and supports a deliberate full-height dismiss', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => {
        const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
        const height =
          Number.isFinite(liveHeight) && liveHeight > 0
            ? liveHeight
            : drawer.dataset.chatSnap === 'full'
              ? 844
              : 422;
        return {
          x: 0,
          y: 844 - height,
          width: 390,
          height,
          top: 844 - height,
          right: 390,
          bottom: 844,
          left: 0,
          toJSON: () => ({}),
        };
      });

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();

      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      const drag = (startY: number, endY: number): void => {
        header.dispatchEvent(
          new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientY: startY,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: endY }),
        );
        window.dispatchEvent(
          new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: endY }),
        );
      };

      expect(drawer.dataset.chatSnap).toBe('half');
      drag(600, 510);
      expect(drawer.dataset.chatSnap).toBe('full');
      expect(drawer.classList.contains('open')).toBe(true);

      drag(100, 190);
      expect(drawer.dataset.chatSnap).toBe('half');
      expect(drawer.classList.contains('open')).toBe(true);

      drag(500, 620);
      expect(drawer.classList.contains('open')).toBe(false);
      expect(drawer.style.getPropertyValue('--chat-offset-y')).toBe('120px');
      const childSettled = new Event('transitionend', { bubbles: true });
      Object.defineProperty(childSettled, 'propertyName', { value: 'transform' });
      header.dispatchEvent(childSettled);
      expect(drawer.style.getPropertyValue('--chat-offset-y')).toBe('120px');
      const closeSettled = new Event('transitionend');
      Object.defineProperty(closeSettled, 'propertyName', { value: 'transform' });
      drawer.dispatchEvent(closeSettled);
      expect(drawer.style.getPropertyValue('--chat-offset-y')).toBe('');

      toggleChatDrawer();
      header.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientY: 500,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 630 }),
      );
      window.dispatchEvent(new Event('blur'));
      expect(drawer.dataset.chatSnap).toBe('half');
      expect(drawer.classList.contains('open')).toBe(true);

      toggleChatDrawer();
      toggleChatDrawer();
      drag(600, 510);
      expect(drawer.dataset.chatSnap).toBe('full');
      drag(100, 450);
      expect(drawer.dataset.chatSnap).toBe('half');
      expect(drawer.classList.contains('open')).toBe(true);
      drag(500, 620);
      expect(drawer.classList.contains('open')).toBe(false);

      toggleChatDrawer();
      drag(600, 510);
      expect(drawer.dataset.chatSnap).toBe('full');
      drag(100, 700);
      expect(drawer.classList.contains('open')).toBe(false);

      document.documentElement.style.removeProperty('--app-height');
    });

    it('interpolates the safe-top inset with live height before a full-height release', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');
      document.documentElement.style.setProperty('--safe-top', '47px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => {
        const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
        const height = Number.isFinite(liveHeight) && liveHeight > 0 ? liveHeight : 422;
        return {
          x: 0,
          y: 844 - height,
          width: 390,
          height,
          top: 844 - height,
          right: 390,
          bottom: 844,
          left: 0,
          toJSON: () => ({}),
        };
      });

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();
      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      header.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientY: 600,
        }),
      );

      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 389 }),
      );
      expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'))).toBe(633);
      expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-safe-top'))).toBeCloseTo(
        23.5,
      );

      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 178 }),
      );
      expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'))).toBe(844);
      expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-safe-top'))).toBe(47);

      window.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: 178 }),
      );
      expect(drawer.dataset.chatSnap).toBe('full');
      expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-safe-top'))).toBe(47);

      const settled = new Event('transitionend');
      Object.defineProperty(settled, 'propertyName', { value: 'height' });
      drawer.dispatchEvent(settled);
      expect(drawer.style.getPropertyValue('--chat-live-safe-top')).toBe('');

      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
      document.documentElement.style.removeProperty('--safe-top');
    });

    it.each([
      { name: 'portrait', width: 820, height: 1180, safeTop: 24 },
      { name: 'landscape', width: 1180, height: 820, safeTop: 24 },
      { name: 'without a top inset', width: 1180, height: 820, safeTop: 0 },
    ])(
      'keeps the full drawer content below the safe top during upward overshoot ($name)',
      async ({ width, height, safeTop }) => {
        renderChatShell();
        vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width);
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
        document.documentElement.style.setProperty('--app-height', `${height}px`);
        document.documentElement.style.setProperty('--safe-top', `${safeTop}px`);

        const drawer = document.getElementById('chat-drawer') as HTMLElement;
        drawer.getBoundingClientRect = vi.fn(() => {
          const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
          const renderedHeight = Number.isFinite(liveHeight)
            ? liveHeight
            : height * (drawer.dataset.chatSnap === 'full' ? 1 : 0.5);
          return new DOMRect(0, height - renderedHeight, width, renderedHeight);
        });

        const { initChat, toggleChatDrawer } = await import('../chat.ts');
        initChat();
        try {
          toggleChatDrawer();
          const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
          // Reach full through the handle, then test its elastic upward boundary.
          header.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
          expect(drawer.dataset.chatSnap).toBe('full');
          header.dispatchEvent(
            new MouseEvent('mousedown', {
              bubbles: true,
              cancelable: true,
              button: 0,
              clientY: 300,
            }),
          );
          window.dispatchEvent(
            new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 0 }),
          );

          const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
          const livePadding = Number.parseFloat(
            drawer.style.getPropertyValue('--chat-live-safe-top'),
          );
          expect(liveHeight - height).toBeGreaterThan(16);
          // The rubber-band background may extend above the viewport; the header's
          // content origin must stay at the safe edge, before its own inner padding.
          expect(drawer.getBoundingClientRect().top + livePadding).toBeCloseTo(safeTop);

          window.dispatchEvent(
            new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: 0 }),
          );
          expect(drawer.dataset.chatSnap).toBe('full');
          expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'))).toBe(
            height,
          );
          expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-safe-top'))).toBe(
            safeTop,
          );
          const settled = new Event('transitionend');
          Object.defineProperty(settled, 'propertyName', { value: 'height' });
          drawer.dispatchEvent(settled);
          expect(drawer.style.getPropertyValue('--chat-live-safe-top')).toBe('');
        } finally {
          if (drawer.classList.contains('open')) toggleChatDrawer();
          document.documentElement.style.removeProperty('--app-height');
          document.documentElement.style.removeProperty('--safe-top');
        }
      },
    );

    it('resolves an env safe-top token through a real padding property', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');

      const nativeGetComputedStyle = window.getComputedStyle.bind(window);
      const styleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
        const style = nativeGetComputedStyle(element);
        if (element === document.documentElement) {
          return new Proxy(style, {
            get(target, property) {
              if (property === 'getPropertyValue') {
                return (name: string) =>
                  name === '--safe-top'
                    ? 'env(safe-area-inset-top, 0px)'
                    : target.getPropertyValue(name);
              }
              return Reflect.get(target, property, target);
            },
          });
        }
        if (element instanceof HTMLElement && element.style.paddingTop === 'var(--safe-top)') {
          return new Proxy(style, {
            get(target, property) {
              if (property === 'paddingTop') return '47px';
              return Reflect.get(target, property, target);
            },
          });
        }
        return style;
      });

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => ({
        x: 0,
        y: 422,
        width: 390,
        height: 422,
        top: 422,
        right: 390,
        bottom: 844,
        left: 0,
        toJSON: () => ({}),
      }));

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();
      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      header.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientY: 600,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 389 }),
      );

      expect(Number.parseFloat(drawer.style.getPropertyValue('--chat-live-safe-top'))).toBeCloseTo(
        23.5,
      );
      expect(
        styleSpy.mock.calls.filter(
          ([element]) =>
            element instanceof HTMLElement && element.style.paddingTop === 'var(--safe-top)',
        ),
      ).toHaveLength(2);

      window.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: 389 }),
      );
      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
    });

    it('consumes an in-flight opening offset before growing the drawer upward', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => {
        const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
        const height = Number.isFinite(liveHeight) && liveHeight > 0 ? liveHeight : 422;
        const offset = Number.parseFloat(drawer.style.getPropertyValue('--chat-offset-y')) || 0;
        return {
          x: 0,
          y: 844 - height + offset,
          width: 390,
          height,
          top: 844 - height + offset,
          right: 390,
          bottom: 844 + offset,
          left: 0,
          toJSON: () => ({}),
        };
      });

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();
      drawer.style.setProperty('--chat-offset-y', '120px');

      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      header.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientY: 600,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 520 }),
      );
      expect(drawer.style.getPropertyValue('--chat-live-height')).toBe('422px');
      expect(drawer.style.getPropertyValue('--chat-offset-y')).toBe('40px');
      expect(drawer.getBoundingClientRect().top).toBe(462);

      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 450 }),
      );
      expect(drawer.style.getPropertyValue('--chat-live-height')).toBe('452px');
      expect(drawer.style.getPropertyValue('--chat-offset-y')).toBe('0px');
      expect(drawer.getBoundingClientRect().top).toBe(392);

      window.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: 450 }),
      );
      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
    });

    it('keeps the sheet open when a drag is brought back to where it began', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');
      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();
      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      const press = (...path: number[]): void => {
        const at = (type: string, clientY: number) =>
          new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY });
        header.dispatchEvent(at('mousedown', 430));
        for (const clientY of path) window.dispatchEvent(at('mousemove', clientY));
        window.dispatchEvent(at('mouseup', path.at(-1) ?? 430));
        header.dispatchEvent(at('click', path.at(-1) ?? 430));
      };

      press(490, 430);
      expect(drawer.classList.contains('open')).toBe(true);
      press(370, 431);
      expect(drawer.classList.contains('open')).toBe(true);
      // A press that never went anywhere still closes it.
      press();
      expect(drawer.classList.contains('open')).toBe(false);
      document.documentElement.style.removeProperty('--app-height');
    });

    it('preserves an older-read bottom gap through drag and snap until user takeover', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      const anchorFrames: FrameRequestCallback[] = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        anchorFrames.push(callback);
        return anchorFrames.length;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
      document.documentElement.style.setProperty('--app-height', '844px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => {
        const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
        const height = Number.isFinite(liveHeight) && liveHeight > 0 ? liveHeight : 422;
        return {
          x: 0,
          y: 844 - height,
          width: 390,
          height,
          top: 844 - height,
          right: 390,
          bottom: 844,
          left: 0,
          toJSON: () => ({}),
        };
      });

      let clientHeightAdjustment = 0;
      const messages = document.getElementById('chat-messages') as HTMLElement;
      Object.defineProperties(messages, {
        scrollHeight: { configurable: true, value: 1_000 },
        clientHeight: {
          configurable: true,
          get: () => {
            const liveHeight = Number.parseFloat(
              drawer.style.getPropertyValue('--chat-live-height'),
            );
            const height = Number.isFinite(liveHeight) && liveHeight > 0 ? liveHeight : 422;
            return 400 + (height - 422) + clientHeightAdjustment;
          },
        },
        scrollTop: { configurable: true, writable: true, value: 520 },
      });

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();
      messages.scrollTop = 520;
      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      header.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientY: 600,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 510 }),
      );
      expect(1_000 - messages.scrollTop - messages.clientHeight).toBe(80);
      window.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: 510 }),
      );
      expect(drawer.dataset.chatSnap).toBe('full');
      expect(1_000 - messages.scrollTop - messages.clientHeight).toBe(80);

      clientHeightAdjustment = 10;
      const activeSnapFrames = [...anchorFrames];
      for (const callback of activeSnapFrames) callback(window.performance.now() + 16);
      expect(1_000 - messages.scrollTop - messages.clientHeight).toBe(80);

      const staleSnapFrames = [...anchorFrames];
      drawer.dispatchEvent(new Event('pointerdown'));
      clientHeightAdjustment = 20;
      for (const callback of staleSnapFrames) callback(window.performance.now() + 500);
      expect(messages.scrollTop).toBe(88);

      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
    });

    it('keeps the latest message visible across detent changes without moving older reads', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      const anchorFrames: FrameRequestCallback[] = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        anchorFrames.push(callback);
        return anchorFrames.length;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
      document.documentElement.style.setProperty('--app-height', '844px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => {
        const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
        const height =
          Number.isFinite(liveHeight) && liveHeight > 0
            ? liveHeight
            : drawer.dataset.chatSnap === 'full'
              ? 844
              : 422;
        return {
          x: 0,
          y: 844 - height,
          width: 390,
          height,
          top: 844 - height,
          right: 390,
          bottom: 844,
          left: 0,
          toJSON: () => ({}),
        };
      });

      const messages = document.getElementById('chat-messages') as HTMLElement;
      Object.defineProperty(messages, 'scrollHeight', { configurable: true, value: 1_000 });
      Object.defineProperty(messages, 'clientHeight', { configurable: true, value: 400 });

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();

      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      const drag = (startY: number, endY: number): void => {
        header.dispatchEvent(
          new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientY: startY,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: endY }),
        );
        window.dispatchEvent(
          new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: endY }),
        );
      };

      messages.scrollTop = 600;
      drag(600, 510);
      expect(drawer.dataset.chatSnap).toBe('full');

      messages.scrollTop = 600;
      drag(100, 190);
      expect(drawer.dataset.chatSnap).toBe('half');
      expect(messages.scrollTop).toBe(messages.scrollHeight);

      const staleSnapFrames = [...anchorFrames];
      expect(staleSnapFrames.length).toBeGreaterThan(0);
      drawer.dispatchEvent(new Event('pointerdown'));
      messages.scrollTop = 100;
      clearAllManagedTimers();
      for (const callback of staleSnapFrames) callback(window.performance.now() + 500);
      expect(messages.scrollTop).toBe(100);
      expect(drawer.classList.contains('is-snapping')).toBe(false);
      expect(drawer.style.getPropertyValue('--chat-live-height')).toBe('');

      messages.scrollTop = 100;
      drag(600, 510);
      expect(drawer.dataset.chatSnap).toBe('full');
      expect(messages.scrollTop).toBe(100);

      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
    });

    it('keeps the drawer closed when an external close interrupts an active drag', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => ({
        x: 0,
        y: 422,
        width: 390,
        height: 422,
        top: 422,
        right: 390,
        bottom: 844,
        left: 0,
        toJSON: () => ({}),
      }));

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();
      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      header.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientY: 500,
        }),
      );
      window.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: 620 }),
      );

      bus.emit('ui:close-chat-drawer');
      window.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: 620 }),
      );
      expect(drawer.classList.contains('open')).toBe(false);

      toggleChatDrawer();
      expect(drawer.classList.contains('open')).toBe(true);
      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
    });

    it('supports both half settling and deliberate direct dismiss on short portrait', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(370);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(558);
      document.documentElement.style.setProperty('--app-height', '558px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => {
        const liveHeight = Number.parseFloat(drawer.style.getPropertyValue('--chat-live-height'));
        const height =
          Number.isFinite(liveHeight) && liveHeight > 0
            ? liveHeight
            : drawer.dataset.chatSnap === 'full'
              ? 558
              : 279;
        return {
          x: 0,
          y: 558 - height,
          width: 370,
          height,
          top: 558 - height,
          right: 370,
          bottom: 558,
          left: 0,
          toJSON: () => ({}),
        };
      });

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();

      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      const drag = (startY: number, endY: number): void => {
        header.dispatchEvent(
          new MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientY: startY,
          }),
        );
        window.dispatchEvent(
          new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientY: endY }),
        );
        window.dispatchEvent(
          new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientY: endY }),
        );
      };

      expect(drawer.dataset.chatSnap).toBe('half');
      drag(400, 320);
      expect(drawer.dataset.chatSnap).toBe('full');
      expect(drawer.classList.contains('open')).toBe(true);

      drag(80, 170);
      expect(drawer.dataset.chatSnap).toBe('half');
      expect(drawer.classList.contains('open')).toBe(true);

      drag(350, 470);
      expect(drawer.classList.contains('open')).toBe(false);

      toggleChatDrawer();
      drag(400, 320);
      expect(drawer.dataset.chatSnap).toBe('full');
      drag(40, 450);
      expect(drawer.classList.contains('open')).toBe(false);

      document.documentElement.style.removeProperty('--app-height');
    });

    it('does not mistake an Android system-bar height gap for a dragged offset', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(820);
      document.documentElement.style.setProperty('--app-height', '800px');

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      drawer.getBoundingClientRect = vi.fn(() => ({
        x: 0,
        y: 420,
        width: 390,
        height: 400,
        top: 420,
        right: 390,
        bottom: 820,
        left: 0,
        toJSON: () => ({}),
      }));

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();

      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      header.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientY: 500,
        }),
      );

      expect(drawer.style.getPropertyValue('--chat-offset-y')).toBe('0px');
      window.dispatchEvent(new Event('blur'));
      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
    });

    it('does not stack drawer button or backdrop handlers when chat is reinitialized', async () => {
      renderChatShell();
      const { initChat } = await import('../chat.ts');
      initChat();
      initChat();

      document.getElementById('chat-preview-btn')?.click();
      const drawer = document.getElementById('chat-drawer')!;
      expect(drawer.classList.contains('open')).toBe(true);

      document.getElementById('chat-backdrop')?.click();
      expect(drawer.classList.contains('open')).toBe(false);
    });

    it('focuses the drawer surface instead of visually selecting its handle for pointer opens', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      document
        .getElementById('chat-preview-btn')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      expect(drawer.classList.contains('open')).toBe(true);
      expect(document.activeElement).toBe(drawer);
      toggleChatDrawer();
      document.documentElement.style.removeProperty('--app-height');
    });

    it('puts the caret in the composer only when a mouse opens the sheet', async () => {
      renderChatShell();
      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      const input = document.getElementById('chat-input') as HTMLElement;
      input.tabIndex = 0;
      input.textContent = 'draft';
      drawer.append(input);
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const open = (pointerType: string): Element | null => {
        const button = document.getElementById('chat-preview-btn')!;
        const down = new MouseEvent('pointerdown', { bubbles: true });
        Object.defineProperty(down, 'pointerType', { value: pointerType });
        button.dispatchEvent(down);
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        expect(drawer.classList.contains('open')).toBe(true);
        const focused = document.activeElement;
        toggleChatDrawer();
        return focused;
      };

      expect(open('mouse')).toBe(input);
      // The caret follows the draft left from last time.
      const range = window.getSelection()!.getRangeAt(0);
      expect(range.collapsed).toBe(true);
      const before = document.createRange();
      before.selectNodeContents(input);
      before.setEnd(range.endContainer, range.endOffset);
      expect(before.toString()).toBe('draft');

      expect(open('touch')).toBe(drawer);
      expect(open('pen')).toBe(drawer);
      setState('network.chatMuted', true);
      expect(open('mouse')).toBe(drawer);
    });

    it('makes the mobile drawer modal, keyboard-resizable, focus-contained, and escapable', async () => {
      document.body.innerHTML = `
        <button id="chat-preview-btn">
          <span id="chat-preview-badge"></span>
          <span class="chat-preview-text"></span>
        </button>
        <header id="main-header"></header>
        <section class="tab-content active" id="tab-play"></section>
        <div id="chat-backdrop"></div>
        <div id="chat-drawer" data-chat-snap="half" tabindex="-1">
          <div class="chat-drawer-header"></div>
          <div id="chat-messages" tabindex="-1"></div>
          <div id="chat-input" contenteditable="true" tabindex="0"></div>
          <button id="btn-chat-send"></button>
          <button id="btn-chat-scroll-down" tabindex="-1" aria-hidden="true"></button>
          <div id="chat-pinned-notice"></div>
        </div>
        <nav class="bottom-nav"></nav>
      `;
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const trigger = document.getElementById('chat-preview-btn') as HTMLButtonElement;
      trigger.focus();
      toggleChatDrawer();

      const drawer = document.getElementById('chat-drawer') as HTMLElement;
      const header = drawer.querySelector('.chat-drawer-header') as HTMLElement;
      const input = document.getElementById('chat-input') as HTMLElement;
      expect(drawer.getAttribute('role')).toBe('dialog');
      expect(drawer.getAttribute('aria-modal')).toBe('true');
      expect(document.getElementById('main-header')?.inert).toBe(true);
      expect(header.getAttribute('role')).toBe('separator');
      expect(header.getAttribute('aria-valuenow')).toBe('50');
      expect(document.activeElement).toBe(header);

      header.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      expect(drawer.dataset.chatSnap).toBe('full');
      expect(header.getAttribute('aria-valuenow')).toBe('100');
      header.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(drawer.dataset.chatSnap).toBe('half');

      header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      expect(document.activeElement).toBe(input);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      expect(document.activeElement).toBe(document.getElementById('btn-chat-send'));
      document
        .getElementById('btn-chat-send')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      expect(document.activeElement).toBe(header);

      header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await Promise.resolve();
      expect(drawer.classList.contains('open')).toBe(false);
      expect(drawer.hasAttribute('aria-modal')).toBe(false);
      expect(document.getElementById('main-header')?.inert).toBe(false);
      expect(document.activeElement).toBe(trigger);
      document.documentElement.style.removeProperty('--app-height');
    });

    it('does not expose a fake resize range when short landscape has only the full detent', async () => {
      renderChatShell();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(844);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(390);
      document.documentElement.style.setProperty('--app-height', '390px');

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      toggleChatDrawer();

      const drawer = document.getElementById('chat-drawer')!;
      const header = drawer.querySelector<HTMLElement>('.chat-drawer-header')!;
      expect(drawer.dataset.chatSnap).toBe('full');
      expect(header.getAttribute('role')).toBe('button');
      expect(header.hasAttribute('aria-valuemin')).toBe(false);
      expect(header.hasAttribute('aria-valuemax')).toBe(false);
      expect(header.hasAttribute('aria-valuenow')).toBe(false);

      header.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(drawer.classList.contains('open')).toBe(true);
      header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(drawer.classList.contains('open')).toBe(false);
      document.documentElement.style.removeProperty('--app-height');
    });

    it('starts the real phone sheet at its handle and closes it from the handle, outside and Escape', async () => {
      // Owner decision (2026-10-30): the sheet shows no Close (9.0.20 put one
      // before the handle). As before 9.0.20, its keyboard cycle starts at the
      // handle, and the handle, an outside tap and Escape close it.
      const markup = new DOMParser().parseFromString(
        readFileSync('index.html', 'utf8'),
        'text/html',
      );
      document.body.innerHTML = `
        <button id="chat-preview-btn">
          <span id="chat-preview-badge"></span>
          <span class="chat-preview-text"></span>
        </button>
        <header id="main-header"></header>
        <section class="tab-content active" id="tab-play"></section>
      `;
      for (const id of ['chat-backdrop', 'chat-drawer']) {
        document.body.append(document.importNode(markup.getElementById(id)!, true));
      }
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
      document.documentElement.style.setProperty('--app-height', '844px');

      const { initChat, toggleChatDrawer } = await import('../chat.ts');
      initChat();
      const drawer = document.getElementById('chat-drawer')!;
      const header = drawer.querySelector<HTMLElement>('.chat-drawer-header')!;
      const send = document.getElementById('btn-chat-send')!;
      const isOpen = (): boolean => drawer.classList.contains('open');
      const key = (target: Element, name: string, shiftKey = false): void => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }));
      };
      const open = (): void => {
        toggleChatDrawer();
        expect(isOpen()).toBe(true);
        expect(document.activeElement).toBe(header);
      };

      try {
        open();
        expect(header.getAttribute('role')).toBe('separator');
        expect(header.getAttribute('aria-label')).toBe('chat.title');
        expect(header.getAttribute('aria-keyshortcuts')).toContain('Escape');
        // The handle starts the cycle: Shift+Tab wraps to Send, the sheet's
        // last control, and Tab from Send comes back to the handle.
        key(header, 'Tab', true);
        expect(document.activeElement).toBe(send);
        key(send, 'Tab');
        expect(document.activeElement).toBe(header);

        key(header, 'Enter');
        expect(isOpen()).toBe(false);
        open();
        key(header, ' ');
        expect(isOpen()).toBe(false);
        open();
        header.click();
        expect(isOpen()).toBe(false);
        open();
        document.getElementById('chat-backdrop')!.click();
        expect(isOpen()).toBe(false);
        open();
        key(header, 'Escape');
        expect(isOpen()).toBe(false);
      } finally {
        document.documentElement.style.removeProperty('--app-height');
      }
    });

    it('marks the compact preview from the sender and message scripts', async () => {
      renderChatShell();
      const { initChat } = await import('../chat.ts');
      initChat();

      bus.emit('chat:message-rendered', '小明们', 'かな', false);

      const preview = document.querySelector<HTMLElement>('.chat-preview-text');
      expect(preview?.textContent).toBe('小明们: かな');
      // Japanese wins the Han order over Simplified Chinese.
      expectFontClasses(preview, 'user-text-font', 'user-text-font-ja');
      expect(preview?.classList.contains('user-text-font-zh-hans')).toBe(false);
      expect(preview?.dataset.userTextFonts).toBe('zh-hans ja');

      bus.emit('chat:message-rendered', 'Peer', 'plain text', false);
      expect(preview?.classList.contains('user-text-font')).toBe(false);
      expect(preview?.dataset.userTextFonts).toBeUndefined();
    });

    it('shows a join and a leave in the preview line, without counting or covering unread', async () => {
      renderChatShell();
      const { initChat } = await import('../chat.ts');
      initChat();
      setState('network.myDeviceLabel', 'HOST');
      const preview = document.querySelector<HTMLElement>('.chat-preview-text')!;
      const badge = document.getElementById('chat-preview-badge')!;
      preview.textContent = 'starter';
      preview.setAttribute('data-i18n', 'chat.start');

      bus.emit('chat:presence-changed', 'chat.peer_connected', 'HOST');
      expect(preview.textContent).toBe('starter');

      bus.emit('chat:presence-changed', 'chat.peer_connected', 'Peer 1');
      expect(preview.textContent).toContain('chat.peer_connected');
      expect(preview.hasAttribute('data-i18n')).toBe(false);
      // The line lays its parts out in columns, and only a part has the ellipsis.
      expect([...preview.childNodes]).toEqual([preview.querySelector('.chat-preview-message')]);
      bus.emit('chat:presence-changed', 'chat.peer_disconnected', 'Peer 1');
      expect(preview.textContent).toContain('chat.peer_disconnected');
      expect(badge.classList.contains('show')).toBe(false);

      // The next message takes the line, and stays while it is unread.
      bus.emit('chat:message-rendered', 'Peer 2', 'hello', false);
      bus.emit('chat:presence-changed', 'chat.peer_connected', 'Peer 3');
      expect(preview.textContent).toBe('Peer 2: hello');
      expect(badge.textContent).toBe('1');
    });

    it('updates the Han order while composing in the chat input', async () => {
      renderChatShell();
      const input = document.getElementById('chat-input') as HTMLDivElement;
      input.contentEditable = 'true';
      const { initChat } = await import('../chat.ts');
      initChat();

      input.textContent = '练习 練習';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));

      expectFontClasses(input, 'user-text-font', 'user-text-font-zh-hans');
      expect(input.classList.contains('user-text-font-zh-hant')).toBe(false);
      expect(input.dataset.userTextFonts).toBe('zh-hans zh-hant');

      input.textContent = 'MUSIXQUARE';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      expect(input.classList.contains('user-text-font')).toBe(false);
      expect(input.dataset.userTextFonts).toBeUndefined();
    });
  });

  describe('chat bubble copy gestures', () => {
    let originalClipboardDescriptor: PropertyDescriptor | undefined;
    let originalExecCommandDescriptor: PropertyDescriptor | undefined;

    function renderCopyShell(): void {
      document.body.innerHTML = `
        <button id="chat-preview-btn"><span class="chat-preview-text"></span></button>
        <div id="chat-backdrop"></div>
        <div id="chat-drawer" data-chat-snap="half" tabindex="-1">
          <div class="chat-drawer-header"></div>
          <div id="chat-messages"><span id="chat-copy-hint"></span><div class="chat-empty"></div></div>
          <button id="btn-chat-scroll-down"></button>
          <button id="btn-chat-send"></button>
          <div class="chat-input-wrapper">
            <div id="chat-input" contenteditable="true"></div>
          </div>
          <div id="chat-pinned-notice"></div>
        </div>
      `;
    }

    function installClipboard(): ReturnType<typeof vi.fn> {
      const writeText = vi.fn(async () => undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });
      return writeText;
    }

    async function initCopyChat(): Promise<void> {
      const [{ initChat }, { initChatCopyGestures }] = await Promise.all([
        import('../chat.ts'),
        import('../chat-copy.ts'),
      ]);
      initChat();
      initChatCopyGestures();
    }

    beforeEach(() => {
      originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      originalExecCommandDescriptor = Object.getOwnPropertyDescriptor(document, 'execCommand');
    });

    afterEach(() => {
      if (originalClipboardDescriptor) {
        Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
      } else {
        Reflect.deleteProperty(navigator, 'clipboard');
      }
      if (originalExecCommandDescriptor) {
        Object.defineProperty(document, 'execCommand', originalExecCommandDescriptor);
      } else {
        Reflect.deleteProperty(document, 'execCommand');
      }
      vi.useRealTimers();
    });

    it('copies either user bubble on a mouse click with exact line breaks and no metadata', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      const { addChatMessage } = await import('../chat-render.ts');
      await initCopyChat();

      addChatMessage('Me', 'first line\nsecond line', true);
      addChatMessage('Peer', 'their message', false);
      const bubbles = document.querySelectorAll<HTMLElement>('.chat-bubble[data-chat-copy-text]');

      expect(bubbles).toHaveLength(2);
      expect(bubbles[1]?.tabIndex).toBe(0);
      expect(bubbles[0]?.getAttribute('role')).toBe('group');
      expect(bubbles[0]?.getAttribute('aria-describedby')).toBe('chat-copy-hint');

      bubbles[0]
        ?.querySelector('.chat-text')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      await Promise.resolve();
      await Promise.resolve();
      expect(writeText).toHaveBeenNthCalledWith(1, 'first line\nsecond line');
      expect(showToast).toHaveBeenNthCalledWith(1, 'chat.copied');

      bubbles[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      await Promise.resolve();
      await Promise.resolve();
      expect(writeText).toHaveBeenNthCalledWith(2, 'their message');
      expect(showToast).toHaveBeenNthCalledWith(2, 'chat.copied');
    });

    it('takes Tab at one bubble, the newest or the one in use, and moves with the arrow keys', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      const { addChatMessage, addWhisperMessage } = await import('../chat-render.ts');
      await initCopyChat();
      addChatMessage('Me', 'one', true);
      addWhisperMessage('Peer', 'two', false);
      addChatMessage('Peer', 'three', false);
      const bubbles = () => [
        ...document.querySelectorAll<HTMLElement>('.chat-bubble[data-chat-copy-text]'),
      ];
      const stops = () =>
        bubbles()
          .filter((bubble) => bubble.tabIndex === 0)
          .map((bubble) => bubble.dataset.chatCopyText);
      const press = (key: string) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        document.activeElement!.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(stops()).toEqual(['three']);

      bubbles()[2]!.focus();
      expect(press('ArrowDown')).toBe(false);
      expect(press('ArrowUp')).toBe(true);
      expect(document.activeElement).toBe(bubbles()[1]);
      expect(stops()).toEqual(['two']);
      press('Home');
      expect(document.activeElement).toBe(bubbles()[0]);
      press('Enter');
      expect(writeText).toHaveBeenCalledWith('one');

      // A message that arrives leaves the bubble in use alone.
      addChatMessage('Peer', 'four', false);
      expect(stops()).toEqual(['one']);
      bubbles()[0]!.blur();
      addChatMessage('Peer', 'five', false);
      expect(stops()).toEqual(['five']);
    });

    it('copies a finished BOT answer like any other bubble and keeps announcing it', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      const { upsertBotChatMessage } = await import('../chat-render.ts');
      await initCopyChat();

      upsertBotChatMessage('request-copy', 'typing');
      const bubble = document.querySelector<HTMLElement>('.chat-bubble.bot')!;
      bubble.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      expect(writeText).not.toHaveBeenCalled();
      expect(bubble.hasAttribute('tabindex')).toBe(false);

      const answer = 'Jazz: 1:30 https://youtu.be/abcdefghijk\nEnjoy';
      upsertBotChatMessage('request-copy', 'complete', answer);
      expect(bubble.tabIndex).toBe(0);
      expect(bubble.getAttribute('role')).toBe('status');
      expect(bubble.getAttribute('aria-describedby')).toBe('chat-copy-hint');
      expect(bubble.querySelector('.chat-text')?.childElementCount).toBe(0);

      bubble
        .querySelector('.chat-text')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      expect(writeText).toHaveBeenNthCalledWith(1, answer);
      bubble.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
      expect(writeText).toHaveBeenNthCalledWith(2, answer);
      await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith('chat.copied'));

      upsertBotChatMessage('request-expired', 'typing');
      upsertBotChatMessage('request-expired', 'expired', 'failed');
      expect(document.querySelectorAll('.chat-bubble.bot[data-chat-copy-text]')).toHaveLength(1);
    });

    it('copies a touch-compatible click immediately without moving focus through a DOM fallback', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      const execCommand = vi.fn(() => true);
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: execCommand,
      });
      const { addChatMessage } = await import('../chat-render.ts');
      await initCopyChat();
      addChatMessage('Peer', 'tap to copy', false);
      const bubble = document.querySelector<HTMLElement>('.chat-bubble[data-chat-copy-text]')!;
      const input = document.getElementById('chat-input')!;
      input.focus();

      bubble.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      expect(writeText).toHaveBeenCalledWith('tap to copy');
      expect(execCommand).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(input);
      expect(document.querySelector('textarea')).toBeNull();
      await Promise.resolve();
      await Promise.resolve();
      expect(showToast).toHaveBeenCalledWith('chat.copied');
    });

    it('shows the established failure toast when neither clipboard path succeeds', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      writeText.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
      const execCommand = vi.fn(() => true);
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: execCommand,
      });
      const { addChatMessage } = await import('../chat-render.ts');
      await initCopyChat();
      addChatMessage('Peer', 'cannot copy', false);

      document
        .querySelector<HTMLElement>('.chat-bubble[data-chat-copy-text]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(showToast).toHaveBeenCalledWith('toast.copy_failed');
      expect(execCommand).not.toHaveBeenCalled();
    });

    it('leaves inline actions intact and does not copy without a completed click', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      const loadedUrls: string[] = [];
      bus.on('youtube:load-from-chat', (url) => loadedUrls.push(url));
      const { addChatMessage } = await import('../chat-render.ts');
      await initCopyChat();
      addChatMessage('Peer', 'https://youtu.be/abcdefghijk', false);
      const bubble = document.querySelector<HTMLElement>('.chat-bubble[data-chat-copy-text]')!;

      bubble.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      bubble.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
      expect(writeText).not.toHaveBeenCalled();

      document.querySelector<HTMLElement>('.chat-youtube-btn')?.click();
      await Promise.resolve();
      expect(writeText).not.toHaveBeenCalled();
      expect(loadedUrls).toEqual(['https://youtu.be/abcdefghijk']);
    });

    it('reinitializes without installing duplicate single-tap handlers', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      const { addChatMessage } = await import('../chat-render.ts');
      const [{ initChat }, { initChatCopyGestures }] = await Promise.all([
        import('../chat.ts'),
        import('../chat-copy.ts'),
      ]);
      initChat();
      initChatCopyGestures();
      initChatCopyGestures();
      addChatMessage('Peer', 'once', false);

      document
        .querySelector<HTMLElement>('.chat-bubble[data-chat-copy-text]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText).toHaveBeenCalledWith('once');
    });

    it('preserves a native text selection and offers Enter as the keyboard action', async () => {
      renderCopyShell();
      const writeText = installClipboard();
      const { addChatMessage } = await import('../chat-render.ts');
      await initCopyChat();
      addChatMessage('Peer', 'selectable text', false);
      const bubble = document.querySelector<HTMLElement>('.chat-bubble[data-chat-copy-text]')!;
      const chatText = bubble.querySelector<HTMLElement>('.chat-text')!;
      const range = document.createRange();
      range.selectNodeContents(chatText);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);

      chatText.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      expect(writeText).not.toHaveBeenCalled();
      expect(selection.toString()).toBe('selectable text');

      selection.removeAllRanges();
      bubble.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
      expect(writeText).toHaveBeenCalledWith('selectable text');
      await Promise.resolve();
      await Promise.resolve();
      expect(showToast).toHaveBeenCalledWith('chat.copied');
    });
  });

  describe('Notice banner', () => {
    beforeEach(async () => {
      const { clearRoomPinnedNotice } = await import('../chat-render.ts');
      clearRoomPinnedNotice();
    });

    function renderNoticeShell(): void {
      document.body.innerHTML = `
        <div id="chat-drawer"></div>
        <div id="chat-messages"><div class="chat-empty"></div></div>
        <div id="chat-pinned-notice" hidden>
          <button type="button" id="btn-chat-notice-open">
            <span id="chat-pinned-notice-label"></span>
            <span id="chat-pinned-notice-time"></span>
            <span id="chat-pinned-notice-text"></span>
          </button>
          <button type="button" id="btn-chat-notice-close">Close</button>
        </div>
      `;
    }

    it('pins notices without adding a duplicate chat bubble', async () => {
      renderNoticeShell();
      const rendered: Array<[string, string, boolean]> = [];
      bus.on('chat:message-rendered', (sender, text, isMine) => {
        rendered.push([sender, text, isMine]);
      });

      const { addNoticeChatMessage } = await import('../chat-render.ts');
      addNoticeChatMessage('HOST', 'playlist requests here', new Date().setHours(9, 5));

      expect(document.querySelector('.chat-group.notice')).toBeNull();
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(false);
      expect(document.getElementById('chat-pinned-notice-label')?.textContent).toBe(
        'chat.cmd_notice_prefix · HOST',
      );
      expect(document.getElementById('chat-pinned-notice-time')?.textContent).toBe('09:05');
      expect(document.getElementById('chat-pinned-notice-text')?.textContent).toBe(
        'playlist requests here',
      );
      expect(
        document.getElementById('chat-pinned-notice')?.classList.contains('notice-attention-hint'),
      ).toBe(true);
      expect(rendered).toEqual([['HOST', 'playlist requests here', false]]);
    });

    it('renames the pinned label and the drawer on a language change without a new notice', async () => {
      renderNoticeShell();
      const drawer = document.getElementById('chat-drawer')!;
      drawer.innerHTML = '<div class="chat-drawer-header"></div>';
      drawer.insertAdjacentHTML('afterend', '<div id="chat-input"></div>');
      const { addNoticeChatMessage } = await import('../chat-render.ts');
      const { initChat } = await import('../chat.ts');
      const { t } = await import('../../i18n/index.ts');
      initChat();
      addNoticeChatMessage('HOST', 'fresh notice');
      // An open phone sheet makes its handle a button.
      drawer.firstElementChild!.setAttribute('role', 'button');
      const banner = document.getElementById('chat-pinned-notice')!;
      banner.dispatchEvent(new Event('animationend'));

      vi.mocked(t).mockImplementation((key: string) => `ja:${key}`);
      try {
        document.documentElement.lang = 'ja';
        await Promise.resolve();

        expect(document.getElementById('chat-pinned-notice-label')?.textContent).toBe(
          'ja:chat.cmd_notice_prefix · HOST',
        );
        expect(banner.classList.contains('notice-attention-hint')).toBe(false);
        expect(drawer.getAttribute('aria-label')).toBe('ja:chat.title');
        expect(drawer.firstElementChild?.getAttribute('aria-label')).toBe('ja:chat.title');
      } finally {
        vi.mocked(t).mockImplementation((key: string) => key);
        document.documentElement.removeAttribute('lang');
      }
    });

    it('clears the notice attention hint after the animation ends', async () => {
      renderNoticeShell();

      const { addNoticeChatMessage } = await import('../chat-render.ts');
      addNoticeChatMessage('HOST', 'fresh notice');

      const banner = document.getElementById('chat-pinned-notice');
      expect(banner?.classList.contains('notice-attention-hint')).toBe(true);

      banner?.dispatchEvent(new Event('animationend'));
      expect(banner?.classList.contains('notice-attention-hint')).toBe(false);
    });

    it('marks both the pinned sender label and body independently', async () => {
      renderNoticeShell();

      const { addNoticeChatMessage } = await import('../chat-render.ts');
      addNoticeChatMessage('這麼好', 'かな');

      expectFontClasses(
        document.getElementById('chat-pinned-notice-label'),
        'user-text-font',
        'user-text-font-zh-hant',
      );
      expectFontClasses(
        document.getElementById('chat-pinned-notice-text'),
        'user-text-font',
        'user-text-font-ja',
      );
    });

    it('opens the full notice from the body button without dismissing its banner', async () => {
      renderNoticeShell();
      const dialog = await import('../dialog.ts');
      const show = vi.spyOn(dialog, 'showDialog').mockResolvedValue({ action: 'ok' });
      const { initChat } = await import('../chat.ts');
      initChat();
      const text = `Full notice\n${'Long content '.repeat(90)}\nFinal line`;
      bus.emit('chat:notice-message', 'MUSIXQUARE', text, 123, { source: 'service', id: 'A' });
      document.getElementById('chat-pinned-notice-text')!.click();
      expect(show).toHaveBeenCalledOnce();
      expect(show).toHaveBeenCalledWith(
        expect.objectContaining({ message: text, contentLayout: 'reading' }),
      );
      await Promise.resolve();
      await Promise.resolve();
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(false);
    });

    it('dismisses with the separate close button without opening a dialog', async () => {
      renderNoticeShell();
      const dialog = await import('../dialog.ts');
      const show = vi.spyOn(dialog, 'showDialog').mockResolvedValue({ action: 'ok' });
      const { initChat } = await import('../chat.ts');
      initChat();
      bus.emit('chat:notice-message', 'MUSIXQUARE', 'Dismiss me', 123, {
        source: 'service',
        id: 'A',
      });
      document.getElementById('btn-chat-notice-close')!.click();
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(true);
      expect(show).not.toHaveBeenCalled();
    });

    const listener = { open: true, peer: 'listener', send: vi.fn() } as unknown as DataConnection;
    it.each([
      [
        'the host',
        () => {
          setState('network.appRole', 'host');
          setState('network.connectedPeers', [
            { id: listener.peer, conn: listener, status: 'connected' } as ConnectedPeer,
          ]);
        },
        { type: MSG.CHAT_NOTICE_CLEAR },
        true,
      ],
      [
        'an administrator who may post notices',
        () => {
          setState('network.appRole', 'guest');
          setState('network.isOperator', true);
          setState('network.standardRoomCapabilities', ['chat.notice']);
          setState('network.hostConn', { open: true, peer: 'host-notice' } as DataConnection);
        },
        { type: MSG.REQUEST_CHAT_COMMAND, command: 'notice', args: ['off'] },
        // It waits for the host's withdrawal.
        false,
      ],
      [
        'a PRO room member who may post notices',
        () =>
          setState('room.context', {
            ...getState('room.context'),
            kind: 'pro',
            roomId: '000001',
            capabilities: ['chat.notice'],
          }),
        { kind: 'notice-clear' },
        true,
      ],
    ])('takes the notice down for everyone when %s says so', async (_, become, frame, gone) => {
      renderNoticeShell();
      become();
      const dialog = await import('../dialog.ts');
      const show = vi.spyOn(dialog, 'showDialog').mockResolvedValue({ action: 'ok' });
      const { initChat } = await import('../chat.ts');
      initChat();
      bus.emit('chat:notice-message', 'HOST', 'We close at eleven', 123);
      document.getElementById('btn-chat-notice-close')!.click();
      expect(show).toHaveBeenCalledOnce();
      await vi.waitFor(() =>
        expect([
          ...vi.mocked(listener.send).mock.calls.map(([sent]) => sent),
          ...vi.mocked(sendToHost).mock.calls.map(([sent]) => sent),
          ...proRealtimeMocks.send.mock.calls.map(([, sent]) => sent),
        ]).toEqual([frame]),
      );
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(gone);
    });

    it('closes the notice here at once for someone who may not post one', async () => {
      renderNoticeShell();
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true, peer: 'host-notice' } as DataConnection);
      const dialog = await import('../dialog.ts');
      const show = vi.spyOn(dialog, 'showDialog');
      const { initChat } = await import('../chat.ts');
      initChat();
      bus.emit('chat:notice-message', 'HOST', 'We close at eleven', 123);
      document.getElementById('btn-chat-notice-close')!.click();
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(true);
      expect(show).not.toHaveBeenCalled();
    });

    it('clears room history while preserving the service notice and its reading dialog', async () => {
      renderNoticeShell();
      const dialog = await import('../dialog.ts');
      const show = vi.spyOn(dialog, 'showDialog').mockImplementation(() => new Promise(() => {}));
      const { initChat } = await import('../chat.ts');
      initChat();
      bus.emit('chat:notice-message', 'MUSIXQUARE', 'Keep service notice', 123, {
        source: 'service',
        id: 'A',
      });
      document.getElementById('chat-messages')!.textContent = 'Old room history';
      document.getElementById('btn-chat-notice-open')!.click();
      const options = show.mock.calls[0]?.[0];
      if (!options || typeof options === 'string' || !options.signal) {
        throw new Error('Expected an abortable notice dialog');
      }
      const signal = options.signal;

      bus.emit('chat:clear-all');

      expect(document.getElementById('chat-messages')?.textContent).not.toContain(
        'Old room history',
      );
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(false);
      expect(document.getElementById('chat-pinned-notice-text')?.textContent).toBe(
        'Keep service notice',
      );
      expect(signal.aborted).toBe(false);
      bus.emit('chat:service-notice-withdrawn', 'A');
      expect(signal.aborted).toBe(true);
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(true);
    });

    it('still clears a room notice even when the sender calls themselves MUSIXQUARE', async () => {
      renderNoticeShell();
      const { initChat } = await import('../chat.ts');
      initChat();
      bus.emit('chat:notice-message', 'MUSIXQUARE', 'Room notice', 123);
      bus.emit('chat:clear-all');
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(true);
    });

    it('forwards service ownership and withdrawal without clearing a newer room notice', async () => {
      renderNoticeShell();
      const { initChat } = await import('../chat.ts');
      initChat();
      bus.emit('chat:notice-message', 'MUSIXQUARE', 'Service A', 123, {
        source: 'service',
        id: 'A',
      });
      bus.emit('chat:service-notice-withdrawn', 'A');
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(true);
      bus.emit('chat:notice-message', 'MUSIXQUARE', 'Service B', 456, {
        source: 'service',
        id: 'B',
      });
      bus.emit('chat:notice-message', 'HOST', 'Room notice', 789);
      bus.emit('chat:service-notice-withdrawn', 'B');
      expect(document.getElementById('chat-pinned-notice')?.hidden).toBe(false);
      expect(document.getElementById('chat-pinned-notice-text')?.textContent).toBe('Room notice');
    });
  });

  describe('production content parsing', () => {
    it.each([
      ['3:45', '225'],
      ['1:30:00', '5400'],
      ['99:59:59', '359999'],
      ['0:00', '0'],
      ['1:05', '65'],
    ])('renders %s with the production seek value %s', async (timestamp, seconds) => {
      const { parseMessageContent } = await import('../chat-render.ts');
      const root = document.createElement('div');
      root.innerHTML = parseMessageContent(`Jump to ${timestamp}`);

      expect(root.querySelector('.chat-timestamp')?.getAttribute('data-seek')).toBe(seconds);
    });

    it.each(['1:60', '60:00', '1:99', '1:60:00', '1:00:60', '99:99:99'])(
      'leaves out-of-range timestamp %s as inert text',
      async (timestamp) => {
        const { parseMessageContent } = await import('../chat-render.ts');
        const root = document.createElement('div');
        root.innerHTML = parseMessageContent(`Jump to ${timestamp}`);

        expect(root.querySelector('.chat-timestamp')).toBeNull();
        expect(root.textContent).toBe(`Jump to ${timestamp}`);
      },
    );

    it('seeks a valid timestamp by click, Enter, and Space while invalid times stay inert', async () => {
      setState('playback.mode', 'youtube');
      setState('playback.activity', 'playing');
      document.body.innerHTML = `
        <div id="chat-drawer">
          <div id="chat-messages"><div class="chat-empty"></div></div>
        </div>
      `;
      const [{ initChat }, { addChatMessage }] = await Promise.all([
        import('../chat.ts'),
        import('../chat-render.ts'),
      ]);
      initChat();
      addChatMessage('Peer', 'valid 1:05; invalid 1:99 and 99:99:99', false);

      const timestamps = document.querySelectorAll<HTMLElement>('.chat-timestamp');
      expect(timestamps).toHaveLength(1);
      const timestamp = timestamps[0]!;
      expect(timestamp.textContent).toBe('1:05');

      timestamp.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      const enter = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Enter',
      });
      timestamp.dispatchEvent(enter);
      const space = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: ' ',
      });
      timestamp.dispatchEvent(space);

      expect(enter.defaultPrevented).toBe(true);
      expect(space.defaultPrevented).toBe(true);
      expect(playerTransportMocks.seekTo).toHaveBeenNthCalledWith(1, 65);
      expect(playerTransportMocks.seekTo).toHaveBeenNthCalledWith(2, 65);
      expect(playerTransportMocks.seekTo).toHaveBeenNthCalledWith(3, 65);

      // A held key repeats; the room moves once.
      const held = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Enter',
        repeat: true,
      });
      timestamp.dispatchEvent(held);
      expect(held.defaultPrevented).toBe(true);
      expect(playerTransportMocks.seekTo).toHaveBeenCalledTimes(3);
    });

    it('answers a time past the end of the track instead of ending it', async () => {
      setState('playback.mode', 'youtube');
      setState('playback.activity', 'playing');
      playerTransportMocks.getCurrentTrackLength.mockReturnValueOnce(180);
      document.body.innerHTML = '<div id="chat-messages"></div>';
      const [{ initChat }, { addChatMessage }, { showToast }] = await Promise.all([
        import('../chat.ts'),
        import('../chat-render.ts'),
        import('../toast.ts'),
      ]);
      initChat();
      vi.mocked(showToast).mockClear();
      playerTransportMocks.seekTo.mockClear();
      addChatMessage('Peer', 'See you at 19:30', false);

      document.querySelector<HTMLElement>('.chat-timestamp')?.click();

      expect(playerTransportMocks.seekTo).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledExactlyOnceWith('chat.seek_past_end');
    });

    it.each([
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://youtube.com/shorts/dQw4w9WgXcQ',
      'HTTPS://youtu.be/dQw4w9WgXcQ',
      'HtTpS://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtu.be/dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=share',
      'https://music.youtube.com/playlist?list=PL_example',
      'https://www.youtube.com/live/dQw4w9WgXcQ?si=share',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ&t=30s',
      'https://www.youtube.com/watch?list=PL_example',
      'https://www.youtube.com/playlist?app=desktop&list=PL_example',
    ])('renders a production YouTube action for %s', async (url) => {
      const { parseMessageContent } = await import('../chat-render.ts');
      const { getYouTubeInputIntent } = await import('../../youtube/search.ts');
      const root = document.createElement('div');
      root.innerHTML = parseMessageContent(`Check ${url} now`);

      const card = root.querySelector<HTMLButtonElement>('.chat-youtube-btn');
      expect(card?.dataset.youtubeUrl).toBe(url);
      expect(card?.getAttribute('aria-label')).toBe('player.play_start');
      card?.remove();
      expect(root.textContent?.trim().split(/\s+/)).toEqual(['Check', 'now']);
      // The link box adds the same address.
      expect(getYouTubeInputIntent(url).kind).toMatch(/^(?:video|playlist)-url$/);
    });

    it.each([
      ['들어봐요...', 'youtu.be/dQw4w9WgXcQ'],
      ['Listen...', 'www.youtu.be/dQw4w9WgXcQ'],
      ['링크-', 'youtube.com/watch?v=dQw4w9WgXcQ'],
    ])('makes a card of a link without a scheme right after %s', async (before, url) => {
      const { parseMessageContent } = await import('../chat-render.ts');
      const root = document.createElement('div');
      root.innerHTML = parseMessageContent(`${before}${url}`);

      const card = root.querySelector<HTMLButtonElement>('.chat-youtube-btn');
      expect(card?.dataset.youtubeUrl).toBe(`https://${url}`);
      card?.remove();
      expect(root.textContent?.trim()).toBe(before);
    });

    it.each([
      'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
      'notyoutube.com/watch?v=dQw4w9WgXcQ',
      'not-youtube.com/watch?v=dQw4w9WgXcQ',
      'https://not.youtu.be/dQw4w9WgXcQ',
      'https://youtube.com.example.com/watch?v=dQw4w9WgXcQ',
      'https://example.com/youtu.be/dQw4w9WgXcQ',
    ])('keeps the lookalike address %s as text', async (url) => {
      const { parseMessageContent } = await import('../chat-render.ts');
      const root = document.createElement('div');
      root.innerHTML = parseMessageContent(`Check ${url}`);

      expect(root.querySelector('.chat-youtube-btn')).toBeNull();
      expect(root.textContent).toBe(`Check ${url}`);
    });

    it('adds a card once for a double click and again for a later press', async () => {
      vi.useFakeTimers();
      try {
        document.body.innerHTML = '<div id="chat-messages"></div>';
        const [{ initChat }, { addChatMessage }] = await Promise.all([
          import('../chat.ts'),
          import('../chat-render.ts'),
        ]);
        initChat();
        const added: Array<[string, string | undefined]> = [];
        bus.on('youtube:load-from-chat', (url, title) => added.push([url, title]));
        const url = 'https://youtu.be/doublePress';
        addChatMessage('Peer', url, false);
        const card = document.querySelector<HTMLButtonElement>('.chat-youtube-btn')!;

        card.click();
        await vi.advanceTimersByTimeAsync(200);
        card.click();
        expect(added).toEqual([[url, undefined]]);

        // The first press came before the title; a later one names the track.
        await vi.advanceTimersByTimeAsync(600);
        card.click();
        expect(added).toEqual([
          [url, undefined],
          [url, 'Mock Title'],
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      ['HTTP://youtu.be/dQw4w9WgXcQ', 'HTTP://youtu.be/dQw4w9WgXcQ'],
      ['HtTpS://youtu.be/dQw4w9WgXcQ', 'HtTpS://youtu.be/dQw4w9WgXcQ'],
      ['youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ'],
    ])('uses the same valid URL for the %s button and title request', async (wireUrl, expected) => {
      vi.useFakeTimers();
      try {
        document.body.innerHTML = '<div id="chat-messages"></div>';
        const { fetchOEmbedTitle } = await import('../../youtube/oembed.ts');
        vi.mocked(fetchOEmbedTitle).mockClear();
        const { addChatMessage } = await import('../chat-render.ts');
        addChatMessage('Peer 1', wireUrl, false);

        const button = document.querySelector<HTMLButtonElement>('.chat-youtube-btn')!;
        const displayedWireUrl = button.querySelector('.chat-yt-title')?.textContent;
        await vi.advanceTimersByTimeAsync(100);
        expect(fetchOEmbedTitle).toHaveBeenCalledExactlyOnceWith(expected);
        expect(button.dataset.youtubeUrl).toBe(expected);
        expect(new URL(button.dataset.youtubeUrl!).hostname).toBe('youtu.be');
        expect(displayedWireUrl).toBe(wireUrl);
      } finally {
        vi.useRealTimers();
      }
    });

    it('leaves non-YouTube URLs and bare numbers as text', async () => {
      const { parseMessageContent } = await import('../chat-render.ts');
      const root = document.createElement('div');
      root.innerHTML = parseMessageContent('https://example.com/video in 2025');

      expect(root.querySelector('.chat-youtube-btn,.chat-timestamp')).toBeNull();
      expect(root.textContent).toBe('https://example.com/video in 2025');
    });

    it('re-evaluates the asynchronously resolved YouTube title text', async () => {
      vi.useFakeTimers();
      try {
        document.body.innerHTML = `
          <div id="chat-drawer"></div>
          <div id="chat-messages"><div class="chat-empty"></div></div>
        `;
        const { fetchOEmbedTitle } = await import('../../youtube/oembed.ts');
        vi.mocked(fetchOEmbedTitle).mockResolvedValueOnce('かなの曲');
        const { addChatMessage } = await import('../chat-render.ts');

        addChatMessage('Peer 1', 'https://youtu.be/dQw4w9WgXcQ', false);
        await vi.advanceTimersByTimeAsync(100);

        expectFontClasses(
          document.querySelector('.chat-yt-title'),
          'user-text-font',
          'user-text-font-ja',
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('parseMessageContent XSS safety', () => {
    async function renderParsedContent(text: string): Promise<HTMLElement> {
      const { parseMessageContent } = await import('../chat-render.ts');
      const root = document.createElement('div');
      root.innerHTML = parseMessageContent(text);
      return root;
    }

    function expectNoEventHandlerAttributes(root: HTMLElement): void {
      root.querySelectorAll('*').forEach((el) => {
        Array.from(el.attributes).forEach((attr) => {
          expect(attr.name.toLowerCase().startsWith('on')).toBe(false);
        });
      });
    }

    it.each([
      '<img src=x onerror=alert(1)>',
      '<svg onload=alert(1)><foreignObject><iframe srcdoc="<script>alert(1)</script>"></iframe></foreignObject></svg>',
      '</div><script>alert(1)</script>',
      '<a href="javascript:alert(1)">click</a>',
      '"><img src=x onerror=alert(1)>',
    ])('renders malicious markup as inert text: %s', async (payload) => {
      const root = await renderParsedContent(payload);

      expect(
        root.querySelector('script,img,svg,iframe,object,embed,link,style,foreignObject,math,meta'),
      ).toBeNull();
      expectNoEventHandlerAttributes(root);
      expect(root.textContent).toContain(payload);
    });

    it('does not let YouTube URL attributes break into executable markup', async () => {
      const root = await renderParsedContent(
        'watch https://youtu.be/dQw4w9WgXcQ"onpointerenter="alert(1) then 0:42 <img src=x onerror=alert(1)>',
      );

      const button = root.querySelector('button.chat-youtube-btn');
      expect(button).not.toBeNull();
      expect(button?.getAttribute('onpointerenter')).toBeNull();
      expect(root.querySelector('.chat-timestamp')?.getAttribute('data-seek')).toBe('42');
      expect(
        root.querySelector('script,img,svg,iframe,object,embed,link,style,foreignObject,math,meta'),
      ).toBeNull();
      expectNoEventHandlerAttributes(root);
    });
  });

  describe('outbound identity', () => {
    function renderSendShell(text: string): void {
      document.body.innerHTML = `
        <div id="chat-drawer"></div>
        <div id="chat-messages"></div>
        <div id="chat-input" contenteditable="true">${text}</div>
      `;
    }

    it('uses the trimmed custom host label in the actual broadcast payload', async () => {
      renderSendShell('host payload');
      setState('network.myDeviceLabel', '  Studio Host  ');
      const broadcast = vi.fn();
      bus.on('network:broadcast', broadcast);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      expect(broadcast).toHaveBeenCalledWith(
        expect.objectContaining({ senderLabel: 'Studio Host', text: 'host payload', isHost: true }),
      );
    });

    it.each([
      ['a nickname that is also a speaker role', 'Left', 'Left'],
      ['a nickname that is also the word for a guest', 'common.guest', 'common.guest'],
      ['no name yet', ' ', 'Peer'],
      ['the name a page starts with', 'HOST', 'Peer'],
    ])('sends and shows a guest message under %s', async (_case, label, shown) => {
      // A second send of the same text at once is dropped as a double press.
      const text = `guest payload ${shown} ${label.trim()}`;
      renderSendShell(text);
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.myDeviceLabel', label);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      expect(sendToHost).toHaveBeenCalledWith(
        expect.objectContaining({ senderLabel: shown, text: text.trim(), isHost: false }),
      );
      expect(document.querySelector('#chat-messages .chat-sender')?.textContent).toMatch(
        new RegExp(`^${shown}(?: #|$)`),
      );
    });

    it('uses the canonical owner identity and crown on a standard-room sibling device', async () => {
      renderSendShell('owner sibling payload');
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true, peer: 'physical-host' } as DataConnection);
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', [
        'media.add',
        'queue.mutate',
        'playback.control',
        'effects.control',
        'asset.upload',
        'members.manage',
        'chat.notice',
        'room.configure',
      ]);
      setState('network.myId', 'owner-phone');
      setState('network.myDeviceLabel', 'Minsu');
      setState('network.myMemberId', 'member_abcdefghijklmnopqrstuv');
      setState('network.myMemberDisplayNumber', 0);
      setState('network.myJoinOrder', 7);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      const group = document.querySelector<HTMLElement>('#chat-messages .chat-group');
      expect(group?.dataset.senderId).toBe('member_abcdefghijklmnopqrstuv');
      expect(group?.querySelector('.chat-crown')).not.toBeNull();
      expect(group?.querySelector('.chat-join-order')?.textContent).toBe(' #0');
      expect(sendToHost).toHaveBeenCalledWith(
        expect.objectContaining({
          senderId: 'owner-phone',
          senderMemberId: 'member_abcdefghijklmnopqrstuv',
          senderLabel: 'Minsu',
          joinOrder: 0,
          isHost: true,
          isOp: true,
        }),
      );
    });

    it('uses the PRO member identity for a local bubble without granting every member a crown', async () => {
      renderSendShell('from my phone');
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['playback.control'],
      });
      setState('network.myId', 'device-phone');
      setState('network.myDeviceLabel', 'Minsu');
      setState('network.myMemberId', 'member-minsu');
      setState('network.lastKnownDeviceList', [
        {
          id: 'device-phone',
          label: 'Minsu',
          isOp: false,
          isHost: false,
          status: 'connected',
          memberId: 'member-minsu',
          memberDisplayNumber: 4,
          isAuthenticated: true,
          role: 'member',
        },
      ]);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      const group = document.querySelector<HTMLElement>('#chat-messages .chat-group');
      expect(group?.dataset.senderId).toBe('member-minsu');
      expect(group?.classList.contains('mine')).toBe(true);
      expect(group?.querySelector('.chat-crown')).toBeNull();
      expect(group?.querySelector('.chat-join-order')?.textContent).toBe(' #4');
    });

    it('shows and sends /bot as ordinary chat while executing it only once locally', async () => {
      renderSendShell('/bot 인기곡 3개 추가해줘');
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: 'participant_00001',
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['queue.mutate', 'playback.control'],
      });
      setState('network.hostConn', null);
      setState('network.myId', 'guest-1');
      setState('network.lastKnownDeviceList', [
        {
          id: 'guest-1',
          label: 'Administrator',
          isOp: true,
          isHost: false,
          status: 'connected',
          role: 'controller',
        },
      ]);
      requestActiveProRoomBotCommand.mockResolvedValueOnce({
        ok: true,
        summary: '트랙 3개를 추가했어요.',
        addedCount: 3,
        playbackChanged: false,
      });
      const broadcast = vi.fn();
      bus.on('network:broadcast', broadcast);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      await vi.waitFor(() => {
        expect(requestActiveProRoomBotCommand).toHaveBeenCalledOnce();
      });
      const realtimeCall = proRealtimeMocks.send.mock.calls[0];
      expect(realtimeCall).toBeDefined();
      if (!realtimeCall) throw new Error('expected a PRO realtime chat send');
      const [channel, outbound] = realtimeCall;
      expect(channel).toBe('chat');
      expect(outbound).toMatchObject({
        kind: 'message',
        text: '/bot 인기곡 3개 추가해줘',
      });
      const botOutbound = outbound as {
        text?: string;
        botRequestId?: string;
      };
      expect(botOutbound.botRequestId).toMatch(/^mxqr-pro-[a-f0-9]{48}$/);
      expect(requestActiveProRoomBotCommand).toHaveBeenCalledWith(
        '000001',
        '인기곡 3개 추가해줘',
        botOutbound.botRequestId,
      );
      expect(botProtocolMocks.beginLocalBotChatRequest).toHaveBeenCalledWith(
        botOutbound.botRequestId,
        '000001',
      );
      expect(botProtocolMocks.publishBotChatResult).toHaveBeenCalledWith(botOutbound.botRequestId, {
        kind: 'added',
        count: 3,
        playbackChanged: false,
      });
      expect(
        Array.from(document.querySelectorAll<HTMLElement>('#chat-messages .chat-text')).map(
          (element) => element.textContent,
        ),
      ).toContain('/bot 인기곡 3개 추가해줘');
      expect(broadcast).not.toHaveBeenCalled();
      expect(document.getElementById('chat-input')?.textContent).toBe('');
    });

    it('shows //request verbatim while sending only its prompt to the BOT API', async () => {
      renderSendShell('//강남스타일 틀어줘');
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: 'participant_00001',
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['queue.mutate', 'playback.control'],
      });
      setState('network.hostConn', null);
      setState('network.myId', 'guest-1');
      setState('network.lastKnownDeviceList', [
        {
          id: 'guest-1',
          label: 'Administrator',
          isOp: true,
          isHost: false,
          status: 'connected',
          role: 'controller',
        },
      ]);
      requestActiveProRoomBotCommand.mockResolvedValueOnce({
        ok: true,
        summary: '재생할게요',
        addedCount: 0,
        playbackChanged: true,
      });

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      await vi.waitFor(() => expect(requestActiveProRoomBotCommand).toHaveBeenCalledOnce());
      const realtimeCall = proRealtimeMocks.send.mock.calls[0];
      expect(realtimeCall).toBeDefined();
      if (!realtimeCall) throw new Error('expected a PRO realtime chat send');
      const [channel, outbound] = realtimeCall;
      expect(channel).toBe('chat');
      expect(outbound.text).toBe('//강남스타일 틀어줘');
      expect(outbound.botRequestId).toMatch(/^mxqr-pro-[a-f0-9]{48}$/);
      expect(requestActiveProRoomBotCommand).toHaveBeenCalledWith(
        '000001',
        '강남스타일 틀어줘',
        outbound.botRequestId,
      );
      expect(
        Array.from(document.querySelectorAll<HTMLElement>('#chat-messages .chat-text')).map(
          (element) => element.textContent,
        ),
      ).toContain('//강남스타일 틀어줘');
    });

    it('blocks an ordinary PRO member BOT request before publishing chat or calling the API', async () => {
      renderSendShell('/bot 다음 곡');
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['playback.control'],
      });
      setState('network.hostConn', null);
      setState('network.myId', 'member-1');
      setState('network.lastKnownDeviceList', [
        {
          id: 'member-1',
          label: 'Listener',
          isOp: false,
          isHost: false,
          status: 'connected',
          role: 'member',
        },
      ]);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      expect(proRealtimeMocks.send).not.toHaveBeenCalled();
      expect(requestActiveProRoomBotCommand).not.toHaveBeenCalled();
      expect(botProtocolMocks.beginLocalBotChatRequest).not.toHaveBeenCalled();
      expect(
        document.querySelector<HTMLElement>('#chat-messages .chat-group.system .chat-text')
          ?.textContent,
      ).toBe('chat.cmd_no_permission');
    });
  });

  describe('outbound submission deduplication', () => {
    function renderSendShell(text: string): HTMLDivElement {
      document.body.innerHTML = `
        <div id="chat-drawer"></div>
        <div id="chat-messages"></div>
        <div id="chat-input" contenteditable="true">${text}</div>
      `;
      return document.getElementById('chat-input') as HTMLDivElement;
    }

    it.each([
      ['host', '/notce Doors open at nine'],
      ['host', '/w #7 A long private message'],
      ['guest', '/w #7 A long private message'],
      ['guest', '/kick #0'],
    ] as const)('keeps a %s command that did not run in the composer: %s', async (role, text) => {
      const input = renderSendShell(text);
      setState('network.appRole', role);
      if (role === 'guest') {
        setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      }
      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();
      expect(input.textContent).toBe(text);
      expect(document.querySelectorAll('.chat-group.system')).toHaveLength(1);
      expect(document.querySelector('.chat-bubble.mine')).toBeNull();
    });

    it('whispers with the full-width characters of a Japanese keyboard, never to everyone', async () => {
      const input = renderSendShell('／w　＃０　ひみつ　です');
      setState('network.appRole', 'guest');
      setState('network.myId', 'guest-1');
      setState('network.myJoinOrder', 1);
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      const { sendChatMessage } = await import('../chat.ts');
      const { MSG } = await import('../../core/constants.ts');
      sendChatMessage();
      expect(sendToHost).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          type: MSG.CHAT_WHISPER,
          targetId: 'host-1',
          text: 'ひみつ　です',
        }),
      );
      expect(input.textContent).toBe('');
    });

    it('goes down to the answer to an own command or unsent message, not to room events', async () => {
      const input = renderSendShell('/help');
      const messages = document.getElementById('chat-messages')!;
      let top = 100;
      Object.defineProperties(messages, {
        scrollHeight: { configurable: true, value: 1_000 },
        clientHeight: { configurable: true, value: 400 },
        scrollTop: {
          configurable: true,
          get: () => top,
          set: (value: number) => (top = Math.min(value, 600)),
        },
      });
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');
      const { sendChatMessage } = await import('../chat.ts');
      const { addSystemChatMessage } = await import('../chat-render.ts');

      addSystemChatMessage('room event');
      expect(top).toBe(100);
      sendChatMessage();
      expect(top).toBe(600);

      // A toast answers these, so the reader stays where they are.
      top = 100;
      input.textContent = 'blocked 7244';
      setState('network.chatFrozen', true);
      sendChatMessage();
      expect(top).toBe(100);
      setState('network.chatFrozen', false);

      input.textContent = 'accepted 7245';
      sendChatMessage();
      top = 100;
      input.textContent = 'too soon 7246';
      setState('network.slowmodeSeconds', 30);
      sendChatMessage();
      expect(top).toBe(100);
      setState('network.slowmodeSeconds', 0);

      vi.mocked(sendToHost).mockReturnValueOnce(false);
      sendChatMessage();
      expect(top).toBe(600);
      expect(input.textContent).toBe('too soon 7246');
    });

    it('allows an identical retry immediately after chat freeze is lifted', async () => {
      renderSendShell('freeze retry 7241');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');
      setState('network.chatFrozen', true);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();

      expect(sendToHost).not.toHaveBeenCalled();
      expect(document.getElementById('chat-input')?.textContent).toBe('freeze retry 7241');

      setState('network.chatFrozen', false);
      sendChatMessage();

      expect(sendToHost).toHaveBeenCalledTimes(1);
      expect(sendToHost).toHaveBeenCalledWith(
        expect.objectContaining({ text: 'freeze retry 7241' }),
      );
    });

    // Each address runs the module anew, as a page load does.
    const openPage = (visit: string): Promise<typeof import('../chat.ts')> =>
      import(/* @vite-ignore */ `../chat.ts?visit=${visit}`);

    it('keeps counting the slow mode through a reload of the page', async () => {
      const input = renderSendShell('before the reload');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');
      setState('network.slowmodeSeconds', 60);
      sessionStorage.clear();

      (await openPage('first')).sendChatMessage();
      expect(sendToHost).toHaveBeenCalledOnce();

      input.textContent = 'after the reload';
      const reloaded = await openPage('second');
      reloaded.sendChatMessage();
      expect(sendToHost).toHaveBeenCalledOnce();
      expect(input.textContent).toBe('after the reload');

      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
      reloaded.sendChatMessage();
      expect(sendToHost).toHaveBeenCalledTimes(2);
    });

    it('waits in no room for a message that was written in another one', async () => {
      const input = renderSendShell('');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');
      setState('network.slowmodeSeconds', 30);
      sessionStorage.clear();
      const write = async (room: string, page: string, text: string): Promise<void> => {
        setState('network.sessionCode', room);
        input.textContent = text;
        (await openPage(page)).sendChatMessage();
      };

      await write('100001', 'rooms-1', 'first in room A');
      expect(sendToHost).toHaveBeenCalledTimes(1);
      // Another room without a page load, then one more with it.
      await write('100002', 'rooms-1', 'first in room B');
      expect(sendToHost).toHaveBeenCalledTimes(2);
      await write('100003', 'rooms-2', 'first in room C');
      expect(sendToHost).toHaveBeenCalledTimes(3);
      // A page load in the same room does not end the wait.
      await write('100003', 'rooms-3', 'second in room C');
      expect(sendToHost).toHaveBeenCalledTimes(3);
      expect(input.textContent).toBe('second in room C');
    });

    it('allows an identical retry immediately after slowmode stops blocking it', async () => {
      const input = renderSendShell('slowmode seed 7242');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();
      expect(sendToHost).toHaveBeenCalledTimes(1);

      input.textContent = 'slowmode retry 7242';
      setState('network.slowmodeSeconds', 10);
      sendChatMessage();
      expect(sendToHost).toHaveBeenCalledTimes(1);
      expect(input.textContent).toBe('slowmode retry 7242');

      setState('network.slowmodeSeconds', 0);
      sendChatMessage();

      expect(sendToHost).toHaveBeenCalledTimes(2);
      expect(sendToHost).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: 'slowmode retry 7242' }),
      );
    });

    it.each(['\u3164', '\u2800\u200B', '/notice \u3164', '/w #1 \u3164'])(
      'sends nothing that shows no character: %j',
      async (text) => {
        renderSendShell(text);
        setState('network.appRole', 'host');
        setState('network.lastKnownDeviceList', [
          {
            id: 'guest-1',
            label: 'Guest',
            isHost: false,
            isOp: false,
            joinOrder: 1,
            status: 'connected',
          },
        ]);
        const broadcast = vi.fn();
        const rendered = vi.fn();
        bus.on('network:broadcast', broadcast);
        bus.on('chat:message-rendered', rendered);
        const { sendChatMessage } = await import('../chat.ts');
        sendChatMessage();
        expect(broadcast).not.toHaveBeenCalled();
        expect(rendered).not.toHaveBeenCalled();
      },
    );

    it('sends joined emoji exactly as written', async () => {
      const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
      renderSendShell(family);
      setState('network.appRole', 'host');
      const broadcast = vi.fn();
      bus.on('network:broadcast', broadcast);
      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();
      expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ text: family }));
    });

    it('still suppresses a genuine accepted double-fire within 500ms', async () => {
      const input = renderSendShell('accepted double fire 7243');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();
      input.textContent = 'accepted double fire 7243';
      sendChatMessage();

      expect(sendToHost).toHaveBeenCalledTimes(1);
      expect(document.querySelectorAll('#chat-messages .chat-row')).toHaveLength(1);
    });

    it('waits no longer than the slow mode and the repeat guard after the clock was set back', async () => {
      const input = renderSendShell('before the clock change');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');
      let wall = Date.now();
      // Whole milliseconds: a fraction can round the exact five seconds below them.
      let monotonic = Math.floor(performance.now());
      vi.spyOn(Date, 'now').mockImplementation(() => wall);
      vi.spyOn(performance, 'now').mockImplementation(() => monotonic);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();
      expect(sendToHost).toHaveBeenCalledTimes(1);

      wall -= 300_000;
      setState('network.slowmodeSeconds', 5);
      wall += 2_000;
      monotonic += 2_000;
      input.textContent = 'too soon';
      sendChatMessage();
      expect(showToast).toHaveBeenLastCalledWith('chat.cmd_slowmode_wait');
      expect(vi.mocked(t)).toHaveBeenLastCalledWith('chat.cmd_slowmode_wait', { sec: 3 });

      wall += 3_000;
      monotonic += 3_000;
      input.textContent = 'before the clock change';
      sendChatMessage();
      expect(sendToHost).toHaveBeenCalledTimes(2);
    });

    it('counts the slow mode while the device sleeps', async () => {
      const input = renderSendShell('before the sleep');
      setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      setState('network.appRole', 'guest');
      setState('network.slowmodeSeconds', 0);
      let wall = Date.now();
      const monotonic = performance.now();
      vi.spyOn(Date, 'now').mockImplementation(() => wall);
      vi.spyOn(performance, 'now').mockImplementation(() => monotonic);

      const { sendChatMessage } = await import('../chat.ts');
      sendChatMessage();
      setState('network.slowmodeSeconds', 30);
      wall += 31_000;
      input.textContent = 'after the sleep';
      sendChatMessage();
      expect(sendToHost).toHaveBeenCalledTimes(2);
    });

    describe('PRO submission admission', () => {
      let clock = Date.now();

      beforeEach(() => {
        // The send guard persists, and collection may precede real sends by
        // more than 10 seconds. Keep each trace after both clocks.
        clock = Math.max(clock, Date.now()) + 10_000;
        vi.spyOn(Date, 'now').mockImplementation(() => clock);
        vi.spyOn(performance, 'now').mockImplementation(() => clock - performance.timeOrigin);
      });

      function setProRole(role: 'owner' | 'controller' | 'member'): void {
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: role === 'member' ? [] : ['chat.notice'],
        });
        setState('network.myId', 'slowmode-actor');
        setState('network.lastKnownDeviceList', [
          {
            id: 'slowmode-actor',
            label: 'Actor',
            isOp: role !== 'member',
            isHost: role === 'owner',
            status: 'connected',
            role,
          },
        ]);
      }

      it.each(['owner', 'controller', 'member'] as const)(
        'retains a failed %s message without consuming slowmode or retry dedup',
        async (role) => {
          setProRole(role);
          setState('network.slowmodeSeconds', 2);
          const text = `Offline ${role} draft`;
          const input = renderSendShell(text);
          proRealtimeMocks.send.mockReturnValueOnce(false);
          const { sendChatMessage } = await import('../chat.ts');
          sendChatMessage();
          expect(input.textContent).toBe(text);
          expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(0);
          expect(document.querySelector('.chat-group.system')?.textContent).toContain(
            'pro.connect_failed',
          );
          sendChatMessage();
          expect(proRealtimeMocks.send).toHaveBeenCalledTimes(2);
          expect(input.textContent).toBe('');
          expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(1);
          input.textContent = text;
          sendChatMessage();
          expect(proRealtimeMocks.send).toHaveBeenCalledTimes(2);
        },
      );

      it.each(['hello', '/freeze on'])(
        'says that maintenance is on when it keeps "%s" from leaving',
        async (text) => {
          setProRole('owner');
          setState('room.context', {
            ...getState('room.context'),
            capabilities: ['room.configure', 'chat.notice'],
          });
          setState('network.proRoomMaintenance', true);
          renderSendShell(text);
          proRealtimeMocks.send.mockReturnValueOnce(false);
          const { sendChatMessage } = await import('../chat.ts');
          sendChatMessage();
          expect(document.querySelector('.chat-group.system')?.textContent).toContain(
            'error.service_maintenance',
          );
        },
      );

      it('counts the slow mode from the last message the server knows of', async () => {
        setProRole('member');
        setState('network.slowmodeSeconds', 30);
        const input = renderSendShell('after a reload');
        const { initChat, sendChatMessage } = await import('../chat.ts');
        initChat();
        bus.emit('chat:own-message-elapsed', 12_000);
        sendChatMessage();
        expect(proRealtimeMocks.send).not.toHaveBeenCalled();
        expect(showToast).toHaveBeenLastCalledWith('chat.cmd_slowmode_wait');
        expect(document.querySelector('.chat-group.system')).toBeNull();
        clock += 18_000;
        sendChatMessage();
        expect(proRealtimeMocks.send).toHaveBeenCalledOnce();
        expect(input.textContent).toBe('');
      });

      it.each([
        '/freeze on',
        '/mute Recipient',
        '/unmute Recipient',
        '/clear',
        '/filter on',
        '/slowmode 5',
        '/notice Important announcement',
        '/w Recipient Private message',
        '/whisper Recipient Private message',
      ])('retains a rejected %s command and applies it only on successful retry', async (text) => {
        setProRole('owner');
        setState('room.context', {
          ...getState('room.context'),
          capabilities: ['room.configure', 'chat.notice'],
        });
        setState('network.lastKnownDeviceList', [
          ...(getState('network.lastKnownDeviceList') || []),
          {
            id: 'recipient',
            label: 'Recipient',
            status: 'connected',
            isHost: false,
            isOp: false,
            role: 'member',
          },
        ]);
        const clear = vi.fn();
        bus.on('chat:clear-all', clear);
        const noticeShown = vi.fn();
        bus.on('chat:message-rendered', (...[, , , kind]) => {
          if (kind === 'notice') noticeShown();
        });
        const input = renderSendShell(text);
        proRealtimeMocks.send.mockReturnValueOnce(false);
        const { sendChatMessage } = await import('../chat.ts');
        sendChatMessage();
        expect(input.textContent).toBe(text);
        expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(0);
        expect(document.querySelectorAll('.chat-group.system')).toHaveLength(1);
        expect(document.querySelector('.chat-group.system')?.textContent).toContain(
          'pro.connect_failed',
        );
        expect(getState('network.chatFrozen')).toBe(false);
        expect(getState('network.filterEnabled')).toBe(false);
        expect(getState('network.slowmodeSeconds')).toBe(0);
        expect(noticeShown).not.toHaveBeenCalled();
        expect(clear).not.toHaveBeenCalled();
        sendChatMessage();
        expect(proRealtimeMocks.send).toHaveBeenCalledTimes(2);
        expect(input.textContent).toBe('');
        if (text === '/freeze on') expect(getState('network.chatFrozen')).toBe(true);
        if (text === '/filter on') expect(getState('network.filterEnabled')).toBe(true);
        if (text === '/slowmode 5') expect(getState('network.slowmodeSeconds')).toBe(5);
        if (text === '/clear') expect(clear).toHaveBeenCalledOnce();
        if (text.startsWith('/notice ')) expect(noticeShown).toHaveBeenCalledOnce();
        if (text.startsWith('/w'))
          expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(1);
        input.textContent = text;
        sendChatMessage();
        expect(proRealtimeMocks.send).toHaveBeenCalledTimes(2);
      });

      it('does not submit a BOT API request when its visible chat send fails', async () => {
        setProRole('owner');
        const input = renderSendShell('/bot play next');
        proRealtimeMocks.send.mockReturnValueOnce(false);
        const { sendChatMessage } = await import('../chat.ts');
        sendChatMessage();
        expect(input.textContent).toBe('/bot play next');
        expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(0);
        expect(requestActiveProRoomBotCommand).not.toHaveBeenCalled();
        expect(botProtocolMocks.beginLocalBotChatRequest).not.toHaveBeenCalled();
        requestActiveProRoomBotCommand.mockResolvedValueOnce({
          addedCount: 0,
          summary: 'Ready',
          playbackChanged: false,
        });
        sendChatMessage();
        await vi.waitFor(() => expect(requestActiveProRoomBotCommand).toHaveBeenCalledOnce());
        expect(input.textContent).toBe('');
      });

      it('keeps the draft of a second BOT request until the first one is answered', async () => {
        setProRole('owner');
        const input = renderSendShell('/bot play next');
        let answer!: (value: object) => void;
        requestActiveProRoomBotCommand.mockReturnValueOnce(
          new Promise((resolve) => (answer = resolve)),
        );
        const { sendChatMessage } = await import('../chat.ts');
        sendChatMessage();
        await vi.waitFor(() => expect(requestActiveProRoomBotCommand).toHaveBeenCalledOnce());
        vi.mocked(showToast).mockClear();

        input.textContent = '/bot add two jazz tracks';
        sendChatMessage();
        sendChatMessage();
        expect(input.textContent).toBe('/bot add two jazz tracks');
        expect(vi.mocked(showToast).mock.calls).toEqual([['chat.bot_busy'], ['chat.bot_busy']]);
        expect(document.querySelectorAll('.chat-group.system')).toHaveLength(0);
        expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(1);

        const answered = { addedCount: 0, summary: 'Ready', playbackChanged: false };
        answer(answered);
        await vi.waitFor(() => expect(botProtocolMocks.publishBotChatResult).toHaveBeenCalled());
        await Promise.resolve();
        requestActiveProRoomBotCommand.mockResolvedValueOnce(answered);
        sendChatMessage();
        await vi.waitFor(() => expect(requestActiveProRoomBotCommand).toHaveBeenCalledTimes(2));
        expect(input.textContent).toBe('');
      });

      it('still executes local help while PRO transport is unavailable', async () => {
        setProRole('member');
        const input = renderSendShell('/help');
        proRealtimeMocks.send.mockReturnValue(false);
        const { sendChatMessage } = await import('../chat.ts');
        sendChatMessage();
        expect(input.textContent).toBe('');
        expect(proRealtimeMocks.send).not.toHaveBeenCalled();
        expect(document.querySelector('.chat-group.system')?.textContent).toContain(
          'chat.cmd_help_title',
        );
      });

      it('does not steal focus from a dialog opened by a local command', async () => {
        const input = renderSendShell('/nick Alice');
        const dialogInput = document.createElement('input');
        document.body.appendChild(dialogInput);
        bus.on('account:open', () => dialogInput.focus());
        const { sendChatMessage } = await import('../chat.ts');
        sendChatMessage();
        // The name waits in the composer for after the sign-in.
        expect(input.textContent).toBe('/nick Alice');
        expect(document.activeElement).toBe(dialogInput);
      });

      it.each(['owner', 'controller', 'member'] as const)(
        'preserves a blocked %s draft without a false sent bubble, then permits retry',
        async (role) => {
          setProRole(role);
          setState('network.slowmodeSeconds', 2);
          const input = renderSendShell(`First ${role} message`);
          const { sendChatMessage } = await import('../chat.ts');
          sendChatMessage();
          expect(proRealtimeMocks.send).toHaveBeenCalledTimes(1);
          expect(input.textContent).toBe('');

          clock += 600;
          input.textContent = `Second ${role} message`;
          sendChatMessage();
          expect(proRealtimeMocks.send).toHaveBeenCalledTimes(1);
          expect(input.textContent).toBe(`Second ${role} message`);
          expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(1);
          expect(showToast).toHaveBeenLastCalledWith('chat.cmd_slowmode_wait');
          expect(document.querySelector('.chat-group.system')).toBeNull();

          clock += 1_400;
          sendChatMessage();
          expect(proRealtimeMocks.send).toHaveBeenCalledTimes(2);
          expect(proRealtimeMocks.send).toHaveBeenLastCalledWith(
            'chat',
            expect.objectContaining({ kind: 'message', text: `Second ${role} message` }),
          );
          expect(input.textContent).toBe('');
          expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(2);
        },
      );

      it.each(['owner', 'controller', 'member'] as const)(
        'permits the same %s draft immediately when slowmode is disabled',
        async (role) => {
          setProRole(role);
          setState('network.slowmodeSeconds', 2);
          const input = renderSendShell(`Seed ${role}`);
          const { sendChatMessage } = await import('../chat.ts');
          sendChatMessage();
          clock += 600;
          input.textContent = `Retry ${role}`;
          sendChatMessage();
          expect(proRealtimeMocks.send).toHaveBeenCalledTimes(1);

          setState('network.slowmodeSeconds', 0);
          sendChatMessage();
          expect(proRealtimeMocks.send).toHaveBeenCalledTimes(2);
          expect(input.textContent).toBe('');
          expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(2);
        },
      );

      it.each(['host', 'operator'] as const)(
        'retains the standard-room %s exemption',
        async (role) => {
          setState(
            'network.hostConn',
            role === 'host' ? null : ({ open: true, peer: 'host-1' } as DataConnection),
          );
          setState('network.appRole', role === 'host' ? 'host' : 'guest');
          setState('network.isOperator', role === 'operator');
          setState('network.slowmodeSeconds', 2);
          const broadcast = vi.fn();
          bus.on('network:broadcast', broadcast);
          const input = renderSendShell(`First standard ${role}`);
          const { sendChatMessage } = await import('../chat.ts');
          sendChatMessage();
          clock += 600;
          input.textContent = `Second standard ${role}`;
          sendChatMessage();
          expect(role === 'host' ? broadcast : sendToHost).toHaveBeenCalledTimes(2);
          expect(input.textContent).toBe('');
          expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(2);
          expect(proRealtimeMocks.send).not.toHaveBeenCalled();
        },
      );
    });
  });
});
