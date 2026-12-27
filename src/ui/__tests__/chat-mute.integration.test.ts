/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { MSG } from '../../core/constants.ts';
import { initGuestProtocolHandlers } from '../../network/guest.ts';
import { handleData } from '../../network/protocol.ts';
import { sendToHost } from '../../network/peer.ts';
import { receiveProRoomRealtimeChat } from '../../chat/protocol.ts';
import type { ProRealtimeRelayEnvelope } from '../../pro-room/network-bridge.ts';
import type { DataConnection } from '../../types/index.ts';
import { t } from '../../i18n/index.ts';
import { showToast } from '../toast.ts';

const pro = vi.hoisted(() => ({ send: vi.fn(() => true), bot: vi.fn() }));
vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../network/peer.ts', () => ({ broadcast: vi.fn(), sendToHost: vi.fn() }));
vi.mock('../../pro-room/runtime.ts', () => ({ requestActiveProRoomBotCommand: pro.bot }));
vi.mock('../../pro-room/realtime-sender.ts', () => ({ sendProRoomRealtime: pro.send }));
vi.mock('../toast.ts', () => ({ showToast: vi.fn() }));
vi.mock('../player-controls.ts', () => ({
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
}));
vi.mock('../../player/transport.ts', () => ({ seekTo: vi.fn() }));
vi.mock('../../youtube/oembed.ts', () => ({ fetchOEmbedTitle: vi.fn(async () => 'Mock Title') }));

type ModerationPath = 'standard' | 'pro-snapshot' | 'pro-event';
let host: DataConnection;
let input: HTMLDivElement;

function renderShell(): void {
  document.body.innerHTML = new DOMParser().parseFromString(
    readFileSync('index.html', 'utf8'),
    'text/html',
  ).body.innerHTML;
  input = document.getElementById('chat-input') as HTMLDivElement;
}

function enterRoom(path: ModerationPath): void {
  setState('network.appRole', 'guest');
  setState('network.myId', 'muted-guest');
  setState('network.hostConn', path === 'standard' ? host : null);
  if (path === 'standard') return;
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role: 'member',
    coordinatorId: 'coordinator',
    epoch: 1,
    snapshotRevision: 1,
    capabilities: ['playback.control'],
  });
}

async function receiveMute(
  path: ModerationPath,
  muted: boolean,
  targetId = 'muted-guest',
): Promise<void> {
  if (path === 'standard') {
    await handleData(
      { type: muted ? MSG.CHAT_MUTE : MSG.CHAT_UNMUTE, targetId, targetLabel: 'Guest' },
      host,
    );
    return;
  }
  const snapshot = path === 'pro-snapshot';
  const frame: ProRealtimeRelayEnvelope = {
    type: 'pro-realtime',
    version: 1,
    roomCode: '000001',
    coordinatorEpoch: 1,
    eventId: `mute-${path}-${muted}`,
    channel: snapshot ? 'chat-control-snapshot' : 'chat',
    payload: snapshot
      ? { revision: 1, frozen: false, filterEnabled: false, slowmodeSeconds: 0, muted }
      : { kind: 'mute', targetParticipantId: targetId, on: muted },
    sender: {
      participantId: snapshot ? 'server' : 'coordinator',
      presenceIncarnationId: snapshot ? 'server-chat-state' : 'coordinator-presence',
      displayName: 'Host',
    },
  };
  receiveProRoomRealtimeChat(frame);
}

function send(activation: 'pointer' | 'keyboard'): void {
  const button = document.getElementById('btn-chat-send')!;
  if (activation === 'pointer') {
    button.dispatchEvent(
      new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }),
    );
  } else button.click();
}

beforeEach(async () => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  renderShell();
  host = {
    open: true,
    peer: 'mute-host',
    send: vi.fn(),
    close: vi.fn(),
  } as unknown as DataConnection;
  const { initChat } = await import('../chat.ts');
  initChat();
});

afterEach(() => {
  clearAllManagedTimers();
  vi.restoreAllMocks();
});

describe('authoritative chat mute at submission', () => {
  it.each([
    ['standard', 'pointer'],
    ['standard', 'keyboard'],
    ['pro-snapshot', 'keyboard'],
    ['pro-event', 'pointer'],
  ] as const)(
    'preserves the %s draft on muted %s send and permits immediate unmute retry',
    async (path, activation) => {
      enterRoom(path);
      const draft = `preserved draft ${path} ${activation}`;
      input.textContent = draft;
      await receiveMute(path, true);
      expect(input.contentEditable).toBe('false');
      send(activation);
      expect(sendToHost).not.toHaveBeenCalled();
      expect(pro.send).not.toHaveBeenCalled();
      expect(document.querySelector('.chat-bubble.mine')).toBeNull();
      expect(input.textContent).toBe(draft);
      expect(showToast).toHaveBeenCalledWith(t('chat.muted_placeholder'));

      await receiveMute(path, false);
      expect(input.contentEditable).toBe('true');
      send(activation);
      expect(path === 'standard' ? sendToHost : pro.send).toHaveBeenCalledOnce();
      expect(document.querySelector('.chat-bubble.mine')?.textContent).toBe(draft);
      expect(input.textContent).toBe('');
    },
  );

  it.each(['help', 'users'])(
    'keeps local %s available without unlocking a muted composer',
    async (command) => {
      enterRoom('standard');
      input.textContent = `/${command}`;
      await receiveMute('standard', true);
      send('keyboard');
      expect(document.querySelector('#chat-messages .chat-group.system')).not.toBeNull();
      expect(sendToHost).not.toHaveBeenCalled();
      expect(input.textContent).toBe('');
      expect(input.contentEditable).toBe('false');
    },
  );

  it.each([
    ['standard', 'w'],
    ['standard', 'whisper'],
    ['pro-snapshot', 'w'],
    ['pro-snapshot', 'whisper'],
  ] as const)('preserves a muted %s /%s draft and sends it after unmute', async (path, alias) => {
    enterRoom(path);
    setState('network.lastKnownDeviceList', [
      {
        id: 'whisper-target',
        label: 'Target',
        isOp: false,
        isHost: false,
        status: 'connected',
        joinOrder: 1,
        role: 'member',
      },
    ]);
    const draft = `/${alias} #1 whisper draft ${path} ${alias}`;
    input.textContent = draft;
    await receiveMute(path, true);
    send('keyboard');
    expect(sendToHost).not.toHaveBeenCalled();
    expect(pro.send).not.toHaveBeenCalled();
    expect(document.querySelector('.chat-bubble.mine')).toBeNull();
    expect(input.textContent).toBe(draft);
    await receiveMute(path, false);
    send('keyboard');
    expect(path === 'standard' ? sendToHost : pro.send).toHaveBeenCalledOnce();
    expect(document.querySelector('.chat-bubble.mine.whisper')).not.toBeNull();
    expect(input.textContent).toBe('');
  });

  it.each(['standard', 'pro-snapshot'] as const)(
    'preserves the notice draft of a muted %s administrator and sends it after unmute',
    async (path) => {
      enterRoom(path);
      if (path === 'standard') {
        setState('network.isOperator', true);
        setState('network.standardRoomCapabilities', ['chat.notice']);
      } else {
        setState('room.context', {
          ...getState('room.context'),
          capabilities: ['chat.notice'],
        });
      }
      const draft = `/notice notice draft ${path}`;
      input.textContent = draft;
      await receiveMute(path, true);
      send('keyboard');
      expect(sendToHost).not.toHaveBeenCalled();
      expect(pro.send).not.toHaveBeenCalled();
      expect(input.textContent).toBe(draft);
      expect(showToast).toHaveBeenCalledWith(t('chat.muted_placeholder'));

      await receiveMute(path, false);
      send('keyboard');
      expect(path === 'standard' ? sendToHost : pro.send).toHaveBeenCalledOnce();
      expect(input.textContent).toBe('');
    },
  );

  it('blocks a visible BOT request while muted before starting the BOT operation', async () => {
    enterRoom('pro-snapshot');
    setState('network.lastKnownDeviceList', [
      {
        id: 'muted-guest',
        label: 'Controller',
        isOp: true,
        isHost: false,
        status: 'connected',
        role: 'controller',
      },
    ]);
    input.textContent = '/bot play jazz';
    await receiveMute('pro-snapshot', true);
    send('keyboard');
    expect(pro.send).not.toHaveBeenCalled();
    expect(pro.bot).not.toHaveBeenCalled();
    expect(input.textContent).toBe('/bot play jazz');
    expect(document.querySelector('.chat-bubble.mine')).toBeNull();
  });

  it.each(['standard', 'pro-event'] as const)(
    'does not mute this composer when %s moderation targets another participant',
    async (path) => {
      enterRoom(path);
      await receiveMute(path, true, 'other-guest');
      input.textContent = `unmuted control ${path}`;
      send('keyboard');
      expect(path === 'standard' ? sendToHost : pro.send).toHaveBeenCalledOnce();
    },
  );

  it('initializes the editor from a PRO mute received before its DOM is bound', async () => {
    enterRoom('pro-snapshot');
    await receiveMute('pro-snapshot', true);
    renderShell();
    const { initChat } = await import('../chat.ts');
    initChat();
    expect(getState('network.chatMuted')).toBe(true);
    expect(input.contentEditable).toBe('false');
    await receiveMute('pro-snapshot', false);
    expect(getState('network.chatMuted')).toBe(false);
    expect(input.contentEditable).toBe('true');
  });
});

describe('what a muted composer tells beforehand', () => {
  const sendButton = () => document.getElementById('btn-chat-send')!;
  const description = (element: Element) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent?.trim());

  it.each(['standard', 'pro-snapshot', 'pro-event'] as const)(
    'says in a %s room that a draft cannot be sent, until the mute ends',
    async (path) => {
      enterRoom(path);
      input.textContent = 'a draft';
      expect(input.getAttribute('aria-disabled')).toBe('false');

      await receiveMute(path, true);
      for (const control of [input, sendButton()]) {
        expect(control.getAttribute('aria-disabled')).toBe('true');
        expect(description(control)).toEqual([t('chat.muted_placeholder')]);
      }

      await receiveMute(path, false);
      expect(input.getAttribute('aria-disabled')).toBe('false');
      expect(input.getAttribute('aria-describedby')).toBe('chat-limit-count');
      expect(sendButton().getAttribute('aria-disabled')).toBe('false');
      expect(sendButton().hasAttribute('aria-describedby')).toBe(false);
    },
  );

  it('leaves Send available for a local command until it is sent', async () => {
    enterRoom('standard');
    input.textContent = '/help';
    await receiveMute('standard', true);
    expect(input.getAttribute('aria-disabled')).toBe('true');
    expect(sendButton().getAttribute('aria-disabled')).toBe('false');

    send('keyboard');

    expect(input.textContent).toBe('');
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
  });

  it('closes an open command list', async () => {
    enterRoom('standard');
    input.textContent = '/he';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const list = document.getElementById('chat-command-suggestions')!;
    expect(list.hidden).toBe(false);

    await receiveMute('standard', true);

    expect(list.hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    expect(input.textContent).toBe('/he');
  });
});

describe('the composer of a frozen chat', () => {
  beforeEach(initGuestProtocolHandlers);

  type HintKey = 'chat.placeholder' | 'chat.cmd_frozen_blocked' | 'chat.muted_placeholder';
  function expectHint(key: HintKey): void {
    expect(input.getAttribute('data-placeholder')).toBe(t(key));
    // A language change reads the text of this key again.
    expect(input.getAttribute('data-i18n-data-placeholder')).toBe(key);
  }

  it('says so to a participant who enters later and stays usable for commands', async () => {
    enterRoom('standard');
    expectHint('chat.placeholder');
    await handleData(
      {
        type: MSG.WELCOME,
        label: 'Guest',
        chatFrozen: true,
        slowmodeSeconds: 0,
        filterEnabled: false,
        chatMuted: false,
      },
      host,
    );
    expectHint('chat.cmd_frozen_blocked');
    expect(input.contentEditable).toBe('true');
    expect(input.dataset.disabled).toBe('false');

    await handleData({ type: MSG.CHAT_UNFREEZE }, host);
    expectHint('chat.placeholder');
  });

  it('follows the role of a Standard room, and a mute comes first', async () => {
    enterRoom('standard');
    await handleData({ type: MSG.CHAT_FREEZE }, host);
    expectHint('chat.cmd_frozen_blocked');
    await handleData({ type: MSG.OPERATOR_GRANT, capabilities: [], silent: true }, host);
    expectHint('chat.placeholder');
    await handleData({ type: MSG.OPERATOR_REVOKE, silent: true }, host);
    expectHint('chat.cmd_frozen_blocked');

    await receiveMute('standard', true);
    expectHint('chat.muted_placeholder');
    await receiveMute('standard', false);
    expectHint('chat.cmd_frozen_blocked');
  });

  it('never says so to the host', () => {
    setState('network.appRole', 'host');
    setState('network.myId', 'host');
    setState('network.chatFrozen', true);
    expectHint('chat.placeholder');
  });

  it.each([
    ['owner', 'chat.placeholder'],
    ['controller', 'chat.placeholder'],
    ['member', 'chat.cmd_frozen_blocked'],
  ] as const)('tells a PRO %s what holds for that role', (role, key) => {
    enterRoom('pro-snapshot');
    setState('network.chatFrozen', true);
    setState('network.lastKnownDeviceList', [
      { id: 'muted-guest', label: 'Me', isOp: false, isHost: false, status: 'connected', role },
    ]);
    expectHint(key);
  });
});
