/**
 * @vitest-environment jsdom
 *
 * Host fan-out truncation contract: the host must
 * write the truncated text back onto the relayed payload — renderers cap at
 * MAX_MSG_LENGTH, but without the write-back the wire relayed the original
 * oversized text to N-1 guests (amplification). The 4000-char validator cap
 * is the defense-in-depth behind it.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { MSG, PEER_NAME_PREFIX } from '../../core/constants.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import { setPersonChatMuted } from '../../network/chat-mutes.ts';
import { handleData } from '../../network/protocol.ts';
import {
  announceSystemMessageLocally,
  beginLocalBotChatRequest,
  broadcastSystemMessage,
  chatSendWaitSeconds,
  expireBotChatRequest,
  noteChatSentToHost,
  publishBotChatResult,
  receiveProRoomRealtimeChat,
  registerChatProtocolHandlers,
  clearLatestPinnedNotice,
  rememberPinnedNotice,
  sendLatestPinnedNotice,
  withdrawLatestPinnedNotice,
  sendSystemMessage,
} from '../protocol.ts';
import {
  addChatMessage,
  addNoticeChatMessage,
  addSystemChatMessage,
  restoreRoomNotice,
  addWhisperMessage,
  upsertBotChatMessage,
} from '../../ui/chat-render.ts';
import { playAnnouncementSound } from '../../audio/ui-sounds.ts';
import type { ConnectedPeer, DataConnection } from '../../types/index.ts';
import type { ProRealtimeRelayEnvelope } from '../../pro-room/network-bridge.ts';

const realtimeMocks = vi.hoisted(() => ({
  send: vi.fn(() => true),
}));

// Mock renderer functions only. Keep the wire caps
// (MAX_MSG_LENGTH/MAX_SENDER_LABEL_LENGTH) unmocked so tests exercise the
// authoritative values from core/constants.ts.
vi.mock('../../ui/chat-render.ts', () => ({
  addChatMessage: vi.fn(),
  addSystemChatMessage: vi.fn(),
  addWhisperMessage: vi.fn(),
  addNoticeChatMessage: vi.fn(),
  restoreRoomNotice: vi.fn(),
  formatChatDisplayName: (s: string) => s,
  upsertBotChatMessage: vi.fn(),
}));

vi.mock('../../audio/ui-sounds.ts', async (original) => ({
  ...(await original<typeof import('../../audio/ui-sounds.ts')>()),
  playAnnouncementSound: vi.fn(),
}));

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../pro-room/realtime-sender.ts', () => ({
  sendProRoomRealtime: realtimeMocks.send,
}));

const MY_MEMBER_ID = 'member_abcdefghijklmnopqrstuv';

function connectedPeer(
  overrides: Pick<ConnectedPeer, 'id' | 'conn'> & Partial<ConnectedPeer>,
): ConnectedPeer {
  return {
    slot: 0,
    label: overrides.id,
    isOp: false,
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: false,
    joinOrder: 0,
    connectionType: 'unknown',
    lastHeartbeat: 0,
    ...overrides,
  };
}

describe('unknown host translation metadata fallback', () => {
  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
    registerChatProtocolHandlers();
  });

  it.each([MSG.CHAT_SYSTEM, MSG.CHAT_NOTICE])(
    'preserves the wire text for %s with an inherited object-name key',
    async (type) => {
      const host = { peer: 'current-host', open: true } as DataConnection;
      setState('network.hostConn', host);
      for (const i18nParams of [undefined, { count: 1 }]) {
        await handleData(
          {
            type,
            text: 'Compatible fallback',
            i18nKey: 'constructor',
            i18nParams,
            ...(type === MSG.CHAT_NOTICE ? { attention: true } : {}),
          },
          host,
        );
      }
      const renderer = type === MSG.CHAT_SYSTEM ? addSystemChatMessage : addNoticeChatMessage;
      expect(renderer).toHaveBeenCalledTimes(2);
      for (const call of vi.mocked(renderer).mock.calls) {
        expect(call).toContain('Compatible fallback');
      }
    },
  );
});

describe('PRO member-level chat projection', () => {
  function enterProRoom(): void {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 7,
      snapshotRevision: 11,
      capabilities: ['playback.control'],
    });
  }

  function messageFrame(
    senderId: string,
    text = 'hello',
    memberId?: string,
  ): ProRealtimeRelayEnvelope {
    return {
      type: 'pro-realtime',
      version: 1,
      roomCode: '000001',
      coordinatorEpoch: 7,
      eventId: `event-${senderId}`,
      channel: 'chat',
      payload: { kind: 'message', text },
      sender: {
        participantId: senderId,
        presenceIncarnationId: `presence-${senderId}`,
        ...(memberId ? { memberId } : {}),
        displayName: 'relay fallback',
      },
    };
  }

  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
    enterProRoom();
    setState('network.myId', 'device-local');
    setState('network.myMemberId', 'member-minsu');
  });

  it('renders another device of the local account as mine without suppressing it', () => {
    setState('network.lastKnownDeviceList', [
      {
        id: 'device-local',
        label: 'Minsu',
        isOp: true,
        isHost: false,
        status: 'connected',
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        role: 'controller',
      },
      {
        id: 'device-tablet',
        label: 'Minsu',
        isOp: true,
        isHost: false,
        status: 'connected',
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        role: 'controller',
      },
    ]);

    receiveProRoomRealtimeChat(messageFrame('device-tablet'));

    expect(addChatMessage).toHaveBeenCalledWith('Minsu', 'hello', true, 'op', 1, 'member-minsu');
  });

  it('counts the slow mode from a message of another own device, not of somebody else', () => {
    const elapsed = vi.fn();
    bus.on('chat:own-message-elapsed', elapsed);
    receiveProRoomRealtimeChat(messageFrame('device-guest', 'hi', 'member-guest'));
    expect(elapsed).not.toHaveBeenCalled();
    receiveProRoomRealtimeChat(messageFrame('device-tablet', 'hi', 'member-minsu'));
    expect(elapsed).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('says how long to wait when the server refused a message for the slow mode', () => {
    const elapsed = vi.fn();
    bus.on('chat:own-message-elapsed', elapsed);
    setState('network.slowmodeSeconds', 30);
    const status = (participantId: string, refused: boolean): ProRealtimeRelayEnvelope => ({
      ...messageFrame(participantId),
      channel: 'chat-status',
      payload: { kind: 'slowmode', elapsedMs: 10_500, refused },
      sender: { participantId, presenceIncarnationId: 'server-chat-state' },
    });
    receiveProRoomRealtimeChat(status('device-guest', true));
    expect(elapsed).not.toHaveBeenCalled();
    receiveProRoomRealtimeChat(status('server', false));
    expect(elapsed).toHaveBeenCalledExactlyOnceWith(10_500);
    expect(addSystemChatMessage).not.toHaveBeenCalled();
    receiveProRoomRealtimeChat(status('server', true));
    expect(addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(
      t('chat.cmd_slowmode_wait', { sec: 20 }),
    );
  });

  it('plays the notice sound for a notice of somebody else', () => {
    const notice = (senderId: string): ProRealtimeRelayEnvelope => ({
      ...messageFrame(senderId),
      payload: { kind: 'notice', text: 'Doors open' },
    });
    receiveProRoomRealtimeChat(notice('device-local'));
    expect(playAnnouncementSound).not.toHaveBeenCalled();
    receiveProRoomRealtimeChat(notice('device-owner'));
    expect(addNoticeChatMessage).toHaveBeenCalledOnce();
    expect(playAnnouncementSound).toHaveBeenCalledOnce();
  });

  it.each([
    [10, () => t('chat.cmd_slowmode_on', { sec: 10 })],
    [0, () => t('chat.cmd_slowmode_off')],
  ] as const)('says that somebody set the slow mode to %i seconds', (seconds, line) => {
    setState('network.slowmodeSeconds', 5);
    receiveProRoomRealtimeChat({
      ...messageFrame('device-owner'),
      payload: { kind: 'slowmode', seconds },
    });
    expect(getState('network.slowmodeSeconds')).toBe(seconds);
    expect(addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(line());
  });

  it.each([
    ['permission', 'chat.cmd_no_permission'],
    ['frozen', 'chat.cmd_frozen_blocked'],
    ['unavailable', 'chat.not_applied'],
    ['undelivered', 'chat.whisper_not_delivered'],
  ] as const)('says that the room did not take a command or a message: %s', (reason, key) => {
    receiveProRoomRealtimeChat({
      ...messageFrame('server'),
      channel: 'chat-status',
      payload: { kind: 'refused', reason },
      sender: { participantId: 'server', presenceIncarnationId: 'server-chat-state' },
    });
    expect(addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(t(key));
  });

  it('names maintenance as the reason when the room refuses everything for it', () => {
    setState('network.proRoomMaintenance', true);
    receiveProRoomRealtimeChat({
      ...messageFrame('server'),
      channel: 'chat-status',
      payload: { kind: 'refused', reason: 'unavailable' },
      sender: { participantId: 'server', presenceIncarnationId: 'server-chat-state' },
    });
    expect(addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(t('error.service_maintenance'));
  });

  it('groups the first account message even when its presence row has not arrived yet', () => {
    setState('network.lastKnownDeviceList', [
      {
        id: 'device-local',
        label: 'Minsu',
        isOp: true,
        isHost: false,
        status: 'connected',
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        role: 'controller',
      },
    ]);

    receiveProRoomRealtimeChat(messageFrame('device-tablet', 'first', 'member-minsu'));

    expect(addChatMessage).toHaveBeenCalledWith(
      'relay fallback',
      'first',
      true,
      undefined,
      undefined,
      'member-minsu',
    );
  });

  it('keeps the physical self echo suppressed while deriving crowns from the room role', () => {
    setState('network.lastKnownDeviceList', [
      {
        id: 'device-local',
        label: 'Minsu',
        isOp: false,
        isHost: false,
        status: 'connected',
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        role: 'member',
      },
      {
        id: 'device-owner',
        label: 'Owner',
        isOp: true,
        isHost: true,
        status: 'connected',
        memberId: 'member-owner',
        memberDisplayNumber: 0,
        role: 'owner',
      },
      {
        id: 'device-member',
        label: 'Guest',
        isOp: false,
        isHost: false,
        status: 'connected',
        memberId: 'member-guest',
        memberDisplayNumber: 2,
        role: 'member',
      },
    ]);

    receiveProRoomRealtimeChat(messageFrame('device-local', 'echo'));
    expect(addChatMessage).not.toHaveBeenCalled();

    receiveProRoomRealtimeChat(messageFrame('device-owner', 'owner'));
    receiveProRoomRealtimeChat(messageFrame('device-member', 'member'));

    expect(addChatMessage).toHaveBeenNthCalledWith(
      1,
      'Owner',
      'owner',
      false,
      'host',
      0,
      'member-owner',
    );
    expect(addChatMessage).toHaveBeenNthCalledWith(
      2,
      'Guest',
      'member',
      false,
      undefined,
      2,
      'member-guest',
    );
  });

  it('shows the notice the server kept, and drops one that was taken down', () => {
    const withdrawn = vi.fn();
    bus.on('chat:room-notice-withdrawn', withdrawn);
    const frame = (
      channel: string,
      payload: Record<string, unknown>,
      participantId = 'server',
    ): ProRealtimeRelayEnvelope => ({
      type: 'pro-realtime',
      version: 1,
      roomCode: '000001',
      coordinatorEpoch: 7,
      eventId: 'snapshot-notice-state',
      channel,
      payload,
      sender: {
        participantId,
        presenceIncarnationId: participantId === 'server' ? 'server-chat-state' : 'presence-x',
        displayName: 'Owner',
      },
    });
    const notice = { text: 'One request each', senderLabel: 'Owner', postedAtMs: 1_000 };
    receiveProRoomRealtimeChat(frame('chat-notice-snapshot', { notice }, 'device-x'));
    expect(restoreRoomNotice).not.toHaveBeenCalled();
    receiveProRoomRealtimeChat(frame('chat-notice-snapshot', { notice }));
    expect(restoreRoomNotice).toHaveBeenCalledExactlyOnceWith('Owner', 'One request each', 1_000);
    receiveProRoomRealtimeChat(frame('chat-notice-snapshot', { notice: null }));
    expect(withdrawn).toHaveBeenCalledOnce();

    receiveProRoomRealtimeChat(
      frame('chat', { kind: 'notice', text: 'Live', postedAtMs: 2_000 }, 'device-x'),
    );
    expect(addNoticeChatMessage).toHaveBeenCalledExactlyOnceWith('Owner', 'Live', 2_000);
    receiveProRoomRealtimeChat(frame('chat', { kind: 'notice-clear' }, 'device-x'));
    expect(withdrawn).toHaveBeenCalledTimes(2);
  });

  it('silently applies an authenticated reconnect control projection, including OFF values', () => {
    setState('network.chatMuted', true);
    setState('network.chatFrozen', true);
    setState('network.filterEnabled', true);
    setState('network.slowmodeSeconds', 15);
    const snapshotFrame: ProRealtimeRelayEnvelope = {
      type: 'pro-realtime',
      version: 1,
      roomCode: '000001',
      coordinatorEpoch: 7,
      eventId: 'snapshot-control-state',
      channel: 'chat-control-snapshot',
      payload: {
        revision: 8,
        frozen: false,
        filterEnabled: false,
        slowmodeSeconds: 0,
        muted: false,
      },
      sender: {
        participantId: 'server',
        presenceIncarnationId: 'server-chat-state',
        displayName: 'MUSIXQUARE',
      },
    };

    receiveProRoomRealtimeChat(snapshotFrame);

    expect(getState('network.chatFrozen')).toBe(false);
    expect(getState('network.filterEnabled')).toBe(false);
    expect(getState('network.slowmodeSeconds')).toBe(0);
    expect(getState('network.chatMuted')).toBe(false);
    expect(addSystemChatMessage).not.toHaveBeenCalled();
  });
});

describe('host chat fan-out truncation (CHAT-1)', () => {
  const guestConn = { peer: 'guest-chat-1', open: true } as DataConnection;
  let _ts = 1000;

  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
    registerChatProtocolHandlers();
    // Host context: no hostConn, own id distinct from the sender.
    setState('network.myId', 'host-id');
  });

  async function sendChat(text: string): Promise<Array<Record<string, unknown>>> {
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) => {
      relayed.push(data as Record<string, unknown>);
    });
    await handleData(
      {
        type: MSG.CHAT,
        text,
        ts: ++_ts,
        senderId: guestConn.peer,
        senderLabel: 'GUEST 1',
        joinOrder: 999,
      },
      guestConn,
    );
    return relayed;
  }

  it('relays the TRUNCATED text with the profanity filter off (the default)', async () => {
    const relayed = await sendChat('x'.repeat(3000)); // passes the 4000 validator cap

    expect(relayed).toHaveLength(1);
    expect((relayed[0].text as string).length).toBe(500);
  });

  it('counts every part of a second toward the next message after a burst', async () => {
    vi.useFakeTimers();
    // A new count: the one of the tests before may be part way into a second.
    bus.emit('network:peer-disconnected', guestConn.peer);
    try {
      for (let index = 0; index < 10; index += 1) await sendChat('burst');
      vi.mocked(addChatMessage).mockClear();
      for (let index = 0; index < 14; index += 1) {
        vi.advanceTimersByTime(700);
        await sendChat('steady');
      }
      // 9.8 s at one message a second.
      expect(addChatMessage).toHaveBeenCalledTimes(9);
    } finally {
      bus.emit('network:peer-disconnected', guestConn.peer);
      vi.useRealTimers();
    }
  });

  it('keeps taking messages after the clock of the device was set back', async () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(600_000);
    try {
      await sendChat('before');
      vi.mocked(addChatMessage).mockClear();
      vi.setSystemTime(Date.now() - 300_000);
      for (let index = 0; index < 30; index += 1) {
        vi.advanceTimersByTime(1_000);
        await sendChat('steady');
      }
      expect(addChatMessage).toHaveBeenCalledTimes(30);

      // The guest's own count, with a full burst first.
      vi.advanceTimersByTime(60_000);
      expect(chatSendWaitSeconds()).toBe(0);
      while (chatSendWaitSeconds() === 0) noteChatSentToHost();
      vi.setSystemTime(Date.now() - 300_000);
      expect(chatSendWaitSeconds()).toBe(1);
      vi.advanceTimersByTime(1_000);
      expect(chatSendWaitSeconds()).toBe(0);
    } finally {
      bus.emit('network:peer-disconnected', guestConn.peer);
      vi.useRealTimers();
    }
  });

  it('never renders or relays a raw sender label before the peer list is authoritative', async () => {
    const relayed = await sendChat('hello');

    expect(addChatMessage).toHaveBeenCalledWith(
      PEER_NAME_PREFIX,
      'hello',
      false,
      undefined,
      undefined,
      guestConn.peer,
    );
    expect(relayed).toHaveLength(1);
    expect(relayed[0]).toMatchObject({
      senderId: guestConn.peer,
      senderLabel: PEER_NAME_PREFIX,
    });
    expect(relayed[0]).not.toHaveProperty('joinOrder');
  });

  it('relays truncated text with the filter on too (guards the branch re-coupling)', async () => {
    setState('network.filterEnabled', true);
    const relayed = await sendChat('y'.repeat(3000));

    expect(relayed).toHaveLength(1);
    expect((relayed[0].text as string).length).toBe(500);
  });

  it('tells the sender that a message did not get into the frozen chat', async () => {
    const conn = { ...guestConn, send: vi.fn() } as unknown as DataConnection;
    setState('network.connectedPeers', [connectedPeer({ id: conn.peer, conn })]);
    setState('network.chatFrozen', true);
    const relayed: unknown[] = [];
    bus.on('network:broadcast-except', (_peerId, data) => relayed.push(data));

    await handleData({ type: MSG.CHAT, text: 'too late', ts: ++_ts }, conn);

    expect(relayed).toEqual([]);
    expect(addChatMessage).not.toHaveBeenCalled();
    expect(conn.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: MSG.CHAT_SYSTEM, i18nKey: 'chat.cmd_frozen_blocked' }),
    );
  });

  it('takes the message of an administrator into the frozen chat', async () => {
    const conn = { ...guestConn, send: vi.fn() } as unknown as DataConnection;
    setState('network.connectedPeers', [connectedPeer({ id: conn.peer, conn, isOp: true })]);
    setState('network.chatFrozen', true);

    expect(await sendChat('still here')).toHaveLength(1);
    expect(conn.send).not.toHaveBeenCalled();
  });

  it('drops multi-KB frames at the validator before the handler runs', async () => {
    const relayed = await sendChat('z'.repeat(5000)); // over the 4000 wire cap

    expect(relayed).toHaveLength(0);
  });

  it('does not amplify unknown inbound fields through host fan-out', async () => {
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) => {
      relayed.push(data as Record<string, unknown>);
    });

    await handleData(
      {
        type: MSG.CHAT,
        text: 'bounded',
        ts: ++_ts,
        senderId: guestConn.peer,
        senderLabel: 'SPOOFED',
        junk: 'x'.repeat(100_000),
        nested: { junk: 'y'.repeat(100_000) },
      },
      guestConn,
    );

    expect(relayed).toHaveLength(1);
    expect(relayed[0]).toEqual({
      type: MSG.CHAT,
      senderId: guestConn.peer,
      sender: PEER_NAME_PREFIX,
      senderLabel: PEER_NAME_PREFIX,
      isHost: false,
      isOp: false,
      text: 'bounded',
      ts: _ts,
    });
  });

  it('rewrites a claimed member identity from the host directory and groups another own device', async () => {
    const memberId = 'member_abcdefghijklmnopqrstuv';
    setState('network.myMemberId', memberId);
    setState('network.connectedPeers', [
      connectedPeer({
        id: guestConn.peer,
        label: 'Minsu',
        joinOrder: 3,
        memberId,
        memberDisplayNumber: 1,
        isAuthenticated: true,
        status: 'connected',
        conn: guestConn,
      }),
    ]);
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) => {
      relayed.push(data as Record<string, unknown>);
    });

    await handleData(
      {
        type: MSG.CHAT,
        text: 'from my other device',
        ts: ++_ts,
        senderId: 'spoofed',
        senderMemberId: 'member_zyxwvutsrqponmlkjihgfe',
        senderLabel: 'SPOOFED',
      },
      guestConn,
    );

    expect(addChatMessage).toHaveBeenCalledWith(
      'Minsu',
      'from my other device',
      true,
      undefined,
      1,
      memberId,
    );
    expect(relayed).toHaveLength(1);
    expect(relayed[0]).toMatchObject({
      senderId: guestConn.peer,
      senderMemberId: memberId,
      senderLabel: 'Minsu',
      joinOrder: 1,
    });
  });

  it('renders a verified owner sibling with the owner crown from host-projected capability', async () => {
    const memberId = 'member_abcdefghijklmnopqrstuv';
    setState('network.myMemberId', memberId);
    setState('network.connectedPeers', [
      connectedPeer({
        id: guestConn.peer,
        label: 'Minsu',
        joinOrder: 3,
        memberId,
        memberDisplayNumber: 1,
        isAuthenticated: true,
        isOp: true,
        roomCapabilities: ['room.configure'],
        status: 'connected',
        conn: guestConn,
      }),
    ]);
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) => {
      relayed.push(data as Record<string, unknown>);
    });

    await handleData(
      {
        type: MSG.CHAT,
        text: 'owner sibling',
        ts: ++_ts,
        isHost: false,
        isOp: false,
      },
      guestConn,
    );

    expect(addChatMessage).toHaveBeenCalledWith(
      'Minsu',
      'owner sibling',
      true,
      'host',
      1,
      memberId,
    );
    expect(relayed[0]).toMatchObject({
      senderId: guestConn.peer,
      senderMemberId: memberId,
      senderLabel: 'Minsu',
      isHost: true,
      isOp: false,
    });
  });

  it('never derives an owner crown from nickname or sender claims', async () => {
    const ownerMemberId = 'member_abcdefghijklmnopqrstuv';
    const otherMemberId = 'member_vutsrqponmlkjihgfedcba';
    setState('network.myMemberId', ownerMemberId);
    setState('network.connectedPeers', [
      connectedPeer({
        id: guestConn.peer,
        label: 'Minsu',
        joinOrder: 4,
        memberId: otherMemberId,
        memberDisplayNumber: 2,
        isAuthenticated: true,
        isOp: false,
        roomCapabilities: [],
        status: 'connected',
        conn: guestConn,
      }),
    ]);
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) => {
      relayed.push(data as Record<string, unknown>);
    });

    await handleData(
      {
        type: MSG.CHAT,
        text: 'spoof attempt',
        ts: ++_ts,
        senderMemberId: ownerMemberId,
        senderLabel: 'Minsu',
        isHost: true,
        isOp: true,
      },
      guestConn,
    );

    expect(addChatMessage).toHaveBeenCalledWith(
      'Minsu',
      'spoof attempt',
      false,
      undefined,
      2,
      otherMemberId,
    );
    expect(relayed[0]).toMatchObject({
      senderId: guestConn.peer,
      senderMemberId: otherMemberId,
      isHost: false,
      isOp: false,
    });
  });
});

describe('automatic system-message channel', () => {
  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
  });

  it('reports a join and a leave outside the chat, and no other system row', async () => {
    const host = { peer: 'current-host', open: true } as DataConnection;
    setState('network.hostConn', host);
    const changes: unknown[][] = [];
    bus.on('chat:presence-changed', (...change) => changes.push(change));
    announceSystemMessageLocally('chat.peer_connected', { name: 'Peer 1' });
    announceSystemMessageLocally('chat.decode_skip_system_message');
    await handleData(
      {
        type: MSG.CHAT_SYSTEM,
        text: 'Peer 1 left',
        i18nKey: 'chat.peer_disconnected',
        i18nParams: { name: 'Peer 1' },
      },
      host,
    );
    expect(changes).toEqual([
      ['chat.peer_connected', 'Peer 1'],
      ['chat.peer_disconnected', 'Peer 1'],
    ]);
  });

  it('does not replace the latest human-authored pinned notice', () => {
    const roomSend = vi.fn();
    const lateJoinSend = vi.fn();
    setState('network.connectedPeers', [
      connectedPeer({
        id: 'guest-room',
        label: 'GUEST 1',
        status: 'connected',
        conn: { peer: 'guest-room', open: true, send: roomSend } as unknown as DataConnection,
      }),
    ]);
    rememberPinnedNotice({
      type: MSG.CHAT_NOTICE,
      senderLabel: 'HOST',
      text: 'Important room notice',
      ts: 123,
      attention: true,
    });

    const localMessages: string[] = [];
    bus.on('chat:system-message', (text) => localMessages.push(text));
    broadcastSystemMessage('chat.decode_skip_system_message');

    expect(roomSend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.CHAT_SYSTEM,
        i18nKey: 'chat.decode_skip_system_message',
      }),
    );
    expect(localMessages).toHaveLength(1);

    const delivered = sendLatestPinnedNotice({
      peer: 'guest-late',
      open: true,
      send: lateJoinSend,
    } as unknown as DataConnection);
    expect(delivered).toBe(true);
    expect(lateJoinSend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.CHAT_NOTICE,
        senderLabel: 'HOST',
        text: 'Important room notice',
        attention: false,
      }),
    );
  });

  it('tells a returning guest that the notice was taken down', () => {
    const send = vi.fn();
    const conn = { peer: 'guest-back', open: true, send } as unknown as DataConnection;
    rememberPinnedNotice({ type: MSG.CHAT_NOTICE, senderLabel: 'HOST', text: 'Wrong', ts: 1 });
    withdrawLatestPinnedNotice();
    expect(sendLatestPinnedNotice(conn)).toBe(true);
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: MSG.CHAT_NOTICE_CLEAR });
    clearLatestPinnedNotice();
    expect(sendLatestPinnedNotice(conn)).toBe(false);
  });

  it('accepts the withdrawal from the host only and restores a kept notice quietly', async () => {
    const withdrawn = vi.fn();
    bus.on('chat:room-notice-withdrawn', withdrawn);
    const host = { peer: 'current-host', open: true } as DataConnection;
    const other = { peer: 'other-guest', open: true } as DataConnection;
    await handleData({ type: MSG.CHAT_NOTICE_CLEAR }, other);
    setState('network.hostConn', host);
    await handleData({ type: MSG.CHAT_NOTICE_CLEAR }, other);
    expect(withdrawn).not.toHaveBeenCalled();
    await handleData({ type: MSG.CHAT_NOTICE_CLEAR }, host);
    expect(withdrawn).toHaveBeenCalledOnce();

    await handleData(
      { type: MSG.CHAT_NOTICE, senderLabel: 'HOST', text: 'Kept', ts: 5, attention: false },
      host,
    );
    expect(restoreRoomNotice).toHaveBeenCalledWith('HOST', 'Kept', 5);
    expect(addNoticeChatMessage).not.toHaveBeenCalled();
  });

  it.each([
    ['chat.peer_connected', 'joined'],
    ['chat.peer_disconnected', 'left'],
  ] as const)('marks %s as a presence notice on the host and on a guest', async (key, kind) => {
    const presence = { kind, name: 'Peer 2' };
    const localMessages = vi.fn();
    bus.on('chat:system-message', localMessages);
    broadcastSystemMessage(key, { name: 'Peer 2' });
    const text = t(key, { name: 'Peer 2' });
    expect(localMessages).toHaveBeenCalledWith(text, expect.objectContaining({ presence }));

    const conn = { peer: 'host', open: true, send: vi.fn() } as unknown as DataConnection;
    registerChatProtocolHandlers();
    setState('network.hostConn', conn);
    await handleData(
      { type: MSG.CHAT_SYSTEM, text, i18nKey: key, i18nParams: { name: 'Peer 2' } },
      conn,
    );
    expect(addSystemChatMessage).toHaveBeenCalledWith(text, expect.objectContaining({ presence }));
  });

  it('sends targeted automatic events as CHAT_SYSTEM rather than CHAT_NOTICE', () => {
    const send = vi.fn();
    sendSystemMessage(
      { peer: 'guest-remote', open: true, send } as unknown as DataConnection,
      'chat.remote_upload_failed_system_message',
    );

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.CHAT_SYSTEM,
        i18nKey: 'chat.remote_upload_failed_system_message',
      }),
    );
  });
});

describe('slow mode of a guest', () => {
  const host = { peer: 'slow-host', open: true } as DataConnection;
  const elapsed = vi.fn();

  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
    registerChatProtocolHandlers();
    setState('network.hostConn', host);
    setState('network.myId', 'my-phone');
    setState('network.myMemberId', MY_MEMBER_ID);
    setState('network.slowmodeSeconds', 30);
    bus.on('chat:own-message-elapsed', elapsed);
  });

  it('counts from a message of another own device, not of somebody else', async () => {
    const chat = { type: MSG.CHAT, text: 'hi', senderLabel: 'Peer' };
    await handleData({ ...chat, senderId: 'other', ts: 1 }, host);
    expect(elapsed).not.toHaveBeenCalled();
    await handleData({ ...chat, senderId: 'my-laptop', senderMemberId: MY_MEMBER_ID, ts: 2 }, host);
    expect(elapsed).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('takes over how long the host says to wait', async () => {
    const line = { type: MSG.CHAT_SYSTEM, text: 'wait' };
    await handleData({ ...line, i18nKey: 'chat.cmd_frozen_blocked' }, host);
    expect(elapsed).not.toHaveBeenCalled();
    await handleData({ ...line, i18nKey: 'chat.cmd_slowmode_wait', i18nParams: { sec: 12 } }, host);
    expect(elapsed).toHaveBeenCalledExactlyOnceWith(18_000);
    expect(addSystemChatMessage).toHaveBeenLastCalledWith(
      t('chat.cmd_slowmode_wait', { sec: 12 }),
      undefined,
    );
  });
});

describe('chat mute frames on a guest', () => {
  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
    registerChatProtocolHandlers();
  });

  it('changes this device without a line in the chat when the frame is silent', async () => {
    const host = { peer: 'current-host', open: true } as DataConnection;
    setState('network.hostConn', host);
    setState('network.myId', 'my-phone');
    const frame = { targetId: 'my-phone', targetLabel: 'Me' };

    await handleData({ type: MSG.CHAT_MUTE, ...frame, silent: true }, host);
    expect(getState('network.chatMuted')).toBe(true);
    await handleData({ type: MSG.CHAT_UNMUTE, ...frame, silent: true }, host);
    expect(getState('network.chatMuted')).toBe(false);
    expect(addSystemChatMessage).not.toHaveBeenCalled();

    await handleData({ type: MSG.CHAT_MUTE, ...frame }, host);
    expect(getState('network.chatMuted')).toBe(true);
    expect(addSystemChatMessage).toHaveBeenCalledOnce();
  });
});

describe('host whisper relay canonicalization', () => {
  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
    registerChatProtocolHandlers();
    setState('network.appRole', 'host');
    setState('network.myId', 'host-id');
  });

  it('relays only the known fields with the real identity, and to the target alone', async () => {
    const senderSend = vi.fn();
    const bystanderSend = vi.fn();
    const roomSend = vi.fn();
    bus.on('network:broadcast', roomSend);
    bus.on('network:broadcast-except', roomSend);
    const senderConn = {
      peer: 'guest-sender',
      open: true,
      send: senderSend,
    } as unknown as DataConnection;
    const bystanderConn = {
      peer: 'guest-bystander',
      open: true,
      send: bystanderSend,
    } as unknown as DataConnection;
    const targetSend = vi.fn();
    const targetConn = {
      peer: 'guest-target',
      open: true,
      send: targetSend,
    } as unknown as DataConnection;
    setState('network.connectedPeers', [
      connectedPeer({
        id: 'guest-sender',
        label: 'GUEST 1',
        joinOrder: 1,
        status: 'connected',
        conn: senderConn,
      }),
      connectedPeer({
        id: 'guest-target',
        label: 'GUEST 2',
        joinOrder: 2,
        status: 'connected',
        conn: targetConn,
      }),
      connectedPeer({
        id: 'guest-bystander',
        label: 'GUEST 3',
        joinOrder: 3,
        status: 'connected',
        conn: bystanderConn,
      }),
    ]);
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        ['guest-sender', senderConn],
        ['guest-target', targetConn],
        ['guest-bystander', bystanderConn],
      ]),
    );

    await handleData(
      {
        type: MSG.CHAT_WHISPER,
        senderId: 'host-id',
        senderLabel: 'HOST',
        targetId: 'guest-target',
        text: 'bounded whisper',
        ts: 1234,
        joinOrder: 999,
        junk: 'x'.repeat(100_000),
        nested: { junk: 'y'.repeat(100_000) },
      },
      senderConn,
    );

    expect(targetSend).toHaveBeenCalledTimes(1);
    expect(targetSend).toHaveBeenCalledWith({
      type: MSG.CHAT_WHISPER,
      senderId: 'guest-sender',
      senderLabel: 'GUEST 1',
      targetId: 'guest-target',
      text: 'bounded whisper',
      ts: 1234,
      joinOrder: 1,
    });
    expect(senderSend).not.toHaveBeenCalled();
    expect(bystanderSend).not.toHaveBeenCalled();
    expect(roomSend).not.toHaveBeenCalled();
    expect(addWhisperMessage).not.toHaveBeenCalled();
  });

  function enterPair(senderId: string) {
    const connection = (peer: string) =>
      ({ peer, open: true, send: vi.fn() }) as unknown as DataConnection;
    const sender = connection(senderId);
    const target = connection('guest-target');
    setState('network.connectedPeers', [
      connectedPeer({ id: senderId, conn: sender }),
      connectedPeer({ id: 'guest-target', conn: target }),
    ]);
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        [senderId, sender],
        ['guest-target', target],
      ]),
    );
    let ts = 0;
    const whisper = (targetId: string) =>
      handleData(
        {
          type: MSG.CHAT_WHISPER,
          senderId,
          senderLabel: '',
          targetId,
          text: 'psst',
          ts: ++ts,
        },
        sender,
      );
    return { sender, target, whisper };
  }

  it('drops the whispers of a muted person until the mute is lifted', async () => {
    const { target, whisper } = enterPair('guest-muted-whisper');

    setPersonChatMuted('guest-muted-whisper', true);
    await whisper('guest-target');
    await whisper('host-id');
    expect(target.send).not.toHaveBeenCalled();
    expect(addWhisperMessage).not.toHaveBeenCalled();

    setPersonChatMuted('guest-muted-whisper', false);
    await whisper('guest-target');
    await whisper('host-id');
    expect(target.send).toHaveBeenCalledOnce();
    expect(addWhisperMessage).toHaveBeenCalledOnce();
  });

  it('drops what comes after a burst, whispers and messages counted together', async () => {
    vi.useFakeTimers();
    try {
      const { sender, target, whisper } = enterPair('guest-whisper-burst');
      const relayed = vi.fn();
      bus.on('network:broadcast-except', relayed);
      const chat = (ts: number) => handleData({ type: MSG.CHAT, text: 'line', ts }, sender);

      for (let index = 0; index < 9; index += 1) await whisper('guest-target');
      await chat(1);
      expect(target.send).toHaveBeenCalledTimes(9);
      expect(relayed).toHaveBeenCalledOnce();

      await whisper('guest-target');
      await chat(2);
      expect(target.send).toHaveBeenCalledTimes(9);
      expect(relayed).toHaveBeenCalledOnce();

      vi.advanceTimersByTime(1_000);
      await whisper('guest-target');
      expect(target.send).toHaveBeenCalledTimes(10);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells the sender alone that the other person is not connected', async () => {
    const senderSend = vi.fn();
    const targetSend = vi.fn();
    const senderConn = {
      peer: 'guest-sender',
      open: true,
      send: senderSend,
    } as unknown as DataConnection;
    const targetConn = {
      peer: 'guest-target',
      open: false,
      send: targetSend,
    } as unknown as DataConnection;
    setState('network.activeHostConnByPeerId', new Map([['guest-sender', senderConn]]));
    setState('network.connectedPeers', [
      connectedPeer({ id: 'guest-sender', conn: senderConn }),
      connectedPeer({ id: 'guest-target', conn: targetConn }),
    ]);
    for (const targetId of ['guest-target', 'guest-gone']) {
      await handleData(
        { type: MSG.CHAT_WHISPER, senderId: '', senderLabel: '', targetId, text: 'psst', ts: 1 },
        senderConn,
      );
      expect(senderSend).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          type: MSG.CHAT_SYSTEM,
          i18nKey: 'chat.whisper_not_delivered',
        }),
      );
      senderSend.mockClear();
    }
    expect(targetSend).not.toHaveBeenCalled();
    expect(addWhisperMessage).not.toHaveBeenCalled();
    expect(addSystemChatMessage).not.toHaveBeenCalled();
  });

  it.each(['host-id', 'host-laptop'])(
    'shows a whisper to %s on the host and on the other device of its account',
    async (targetId) => {
      const ownerMemberId = 'member_aaaaaaaaaaaaaaaaaaaaaa';
      const senderConn = { peer: 'guest-sender', open: true } as DataConnection;
      const laptopSend = vi.fn();
      setState('network.myMemberId', ownerMemberId);
      setState('network.myMemberAuthenticated', true);
      setState('network.activeHostConnByPeerId', new Map([['guest-sender', senderConn]]));
      setState('network.connectedPeers', [
        connectedPeer({ id: 'guest-sender', label: 'GUEST 1', conn: senderConn }),
        connectedPeer({
          id: 'host-laptop',
          memberId: ownerMemberId,
          isAuthenticated: true,
          conn: { peer: 'host-laptop', open: true, send: laptopSend } as unknown as DataConnection,
        }),
      ]);

      await handleData(
        { type: MSG.CHAT_WHISPER, senderId: '', senderLabel: '', targetId, text: 'psst', ts: 1 },
        senderConn,
      );

      expect(addWhisperMessage).toHaveBeenCalledExactlyOnceWith('GUEST 1', 'psst', false);
      expect(laptopSend).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ type: MSG.CHAT_WHISPER, targetId: 'host-laptop', text: 'psst' }),
      );
    },
  );
});

describe('PRO BOT chat correlation', () => {
  const requestId = (suffix: string): string => `mxqr-pro-${suffix.repeat(48).slice(0, 48)}`;

  function enterBotRoom(role: 'coordinator' | 'member', roomId = '000002'): void {
    setState('room.context', {
      kind: 'pro',
      roomId,
      role,
      coordinatorId: role === 'coordinator' ? 'host-bot' : 'remote-host',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
  }

  beforeEach(() => {
    resetState();
    bus.clear();
    vi.clearAllMocks();
    registerChatProtocolHandlers();
  });

  it('accepts the compact // request and relays its authoritative BOT correlation id', async () => {
    enterBotRoom('coordinator');
    setState('network.myId', 'host-bot');
    const conn = { peer: 'guest-bot-ordinary', open: true } as DataConnection;
    setState('network.connectedPeers', [
      {
        id: conn.peer,
        label: 'GUEST 1',
        conn,
        isOp: true,
        joinOrder: 1,
        status: 'connected',
        isDataTarget: true,
        slot: 1,
        connectionType: 'local',
        lastHeartbeat: 0,
        preloadedQueueItemIds: new Set(),
      },
    ]);
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) =>
      relayed.push(data as Record<string, unknown>),
    );
    const id = requestId('a');

    await handleData(
      {
        type: MSG.CHAT,
        senderId: 'spoofed-owner',
        senderLabel: 'SPOOFED',
        text: '//셔플재생 켜줘',
        ts: 20_001,
        botRequestId: id,
      },
      conn,
    );

    expect(upsertBotChatMessage).toHaveBeenCalledWith(id, 'typing');
    expect(addChatMessage).toHaveBeenCalledWith(
      'GUEST 1',
      expect.any(String),
      false,
      'op',
      1,
      conn.peer,
    );
    expect(relayed).toHaveLength(1);
    expect(relayed[0]).toMatchObject({
      type: MSG.CHAT,
      senderId: conn.peer,
      senderLabel: 'GUEST 1',
      botRequestId: id,
    });
  });

  it('accepts one terminal result only from the participant that created the request', async () => {
    enterBotRoom('coordinator');
    setState('network.myId', 'host-bot');
    const owner = { peer: 'guest-bot-owner', open: true } as DataConnection;
    const attacker = { peer: 'guest-bot-attacker', open: true } as DataConnection;
    const id = requestId('b');
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) =>
      relayed.push(data as Record<string, unknown>),
    );

    await handleData(
      {
        type: MSG.CHAT,
        senderId: owner.peer,
        senderLabel: 'OWNER',
        text: '/bot jazz 재생',
        ts: 20_002,
        botRequestId: id,
      },
      owner,
    );
    relayed.length = 0;

    const terminal = {
      type: MSG.CHAT_BOT_RESULT,
      requestId: id,
      senderId: owner.peer,
      result: { kind: 'answer', text: '재생을 시작했어요' },
    } as const;
    await handleData(terminal, attacker);
    expect(upsertBotChatMessage).toHaveBeenCalledTimes(1);
    expect(relayed).toHaveLength(0);

    await handleData(terminal, owner);
    await handleData(terminal, owner);
    expect(upsertBotChatMessage).toHaveBeenCalledTimes(2);
    expect(upsertBotChatMessage).toHaveBeenLastCalledWith(id, 'complete', '재생을 시작했어요');
    expect(relayed).toHaveLength(1);
    expect(relayed[0]).toMatchObject(terminal);
  });

  it('words a fixed BOT answer in the app language and relays it as it came', () => {
    enterBotRoom('coordinator');
    setState('network.myId', 'bot-owner');
    const id = requestId('t');
    expect(beginLocalBotChatRequest(id)).toBe(true);
    const text = '트랙 3개를 삭제했어요.';
    expect(publishBotChatResult(id, { kind: 'answer', text })).toBe(true);
    expect(upsertBotChatMessage).toHaveBeenLastCalledWith(
      id,
      'complete',
      t('toast.deleted_tracks', { count: 3 }),
    );
    expect(realtimeMocks.send).toHaveBeenLastCalledWith(
      'chat',
      expect.objectContaining({ kind: 'bot-result', result: { kind: 'answer', text } }),
    );
  });

  it('tells only its own device that it is offline', () => {
    enterBotRoom('coordinator');
    setState('network.myId', 'bot-owner');
    const id = requestId('u');
    expect(beginLocalBotChatRequest(id)).toBe(true);
    expect(publishBotChatResult(id, { kind: 'failed', offline: true })).toBe(true);
    expect(upsertBotChatMessage).toHaveBeenLastCalledWith(id, 'complete', t('error.network_issue'));
    expect(realtimeMocks.send).toHaveBeenLastCalledWith(
      'chat',
      expect.objectContaining({ kind: 'bot-result', result: { kind: 'failed' } }),
    );
  });

  it('lets a member accept the terminal update only from its current host connection', async () => {
    enterBotRoom('member');
    setState('network.myId', 'member-bot');
    const host = { peer: 'remote-host', open: true } as DataConnection;
    const rogue = { peer: 'rogue-host', open: true } as DataConnection;
    setState('network.hostConn', host);
    const id = requestId('c');

    await handleData(
      {
        type: MSG.CHAT,
        senderId: 'request-owner',
        senderLabel: 'PEER 2',
        text: '/bot 다음 곡',
        ts: 20_003,
        botRequestId: id,
      },
      host,
    );
    const terminal = {
      type: MSG.CHAT_BOT_RESULT,
      requestId: id,
      senderId: 'request-owner',
      result: { kind: 'failed' },
    } as const;

    await handleData(terminal, rogue);
    expect(upsertBotChatMessage).toHaveBeenCalledTimes(1);
    await handleData(terminal, host);
    expect(upsertBotChatMessage).toHaveBeenCalledTimes(2);
    expect(upsertBotChatMessage).toHaveBeenLastCalledWith(id, 'complete', expect.any(String));
  });

  it('keeps request ownership when a member becomes coordinator mid-request', async () => {
    enterBotRoom('member');
    setState('network.myId', 'coordinator-successor');
    const oldHost = { peer: 'old-host', open: true } as DataConnection;
    setState('network.hostConn', oldHost);
    const id = requestId('i');

    await handleData(
      {
        type: MSG.CHAT,
        senderId: 'request-owner-handoff',
        senderLabel: 'PEER 3',
        text: '/bot 핸드오프 중 요청',
        ts: 20_007,
        botRequestId: id,
      },
      oldHost,
    );

    enterBotRoom('coordinator');
    setState('network.hostConn', null);
    await handleData(
      {
        type: MSG.CHAT_BOT_RESULT,
        requestId: id,
        senderId: 'request-owner-handoff',
        result: { kind: 'answer', text: '이어받았어요' },
      },
      { peer: 'request-owner-handoff', open: true } as DataConnection,
    );

    expect(upsertBotChatMessage).toHaveBeenCalledTimes(2);
    expect(upsertBotChatMessage).toHaveBeenLastCalledWith(id, 'complete', '이어받았어요');
  });

  it('completes and sends a requester-owned local result through the server exactly once', () => {
    enterBotRoom('member');
    setState('network.myId', 'member-local');
    const send = vi.fn();
    setState('network.hostConn', {
      peer: 'remote-host',
      open: true,
      send,
    } as unknown as DataConnection);
    const id = requestId('d');

    expect(beginLocalBotChatRequest(id)).toBe(true);
    expect(publishBotChatResult(id, { kind: 'added', count: 2, playbackChanged: true })).toBe(true);
    expect(publishBotChatResult(id, { kind: 'failed' })).toBe(false);

    expect(upsertBotChatMessage).toHaveBeenNthCalledWith(1, id, 'typing');
    expect(upsertBotChatMessage).toHaveBeenNthCalledWith(2, id, 'complete', expect.any(String));
    expect(send).not.toHaveBeenCalled();
    expect(realtimeMocks.send).toHaveBeenCalledTimes(1);
    expect(realtimeMocks.send).toHaveBeenCalledWith('chat', {
      kind: 'bot-result',
      requestId: id,
      result: { kind: 'added', count: 2, playbackChanged: true },
    });
  });

  it('rejects an over-one-hour retry and completes for the exact maximum', () => {
    enterBotRoom('member');
    setState('network.myId', 'member-hourly-limit');
    const send = vi.fn();
    setState('network.hostConn', {
      peer: 'remote-host',
      open: true,
      send,
    } as unknown as DataConnection);
    const id = requestId('j');

    expect(beginLocalBotChatRequest(id)).toBe(true);
    expect(publishBotChatResult(id, { kind: 'rate_limited', retryAfterSeconds: 3_601 })).toBe(
      false,
    );
    expect(publishBotChatResult(id, { kind: 'rate_limited', retryAfterSeconds: 3_600 })).toBe(true);

    expect(upsertBotChatMessage).toHaveBeenNthCalledWith(1, id, 'typing');
    expect(upsertBotChatMessage).toHaveBeenNthCalledWith(2, id, 'complete', expect.any(String));
    expect(send).not.toHaveBeenCalled();
    expect(realtimeMocks.send).toHaveBeenCalledWith('chat', {
      kind: 'bot-result',
      requestId: id,
      result: { kind: 'rate_limited', retryAfterSeconds: 3_600 },
    });
  });

  it('relays one terminal result when an equal participant is the requester', () => {
    enterBotRoom('coordinator');
    setState('network.myId', 'host-bot-local');
    const send = vi.fn();
    setState('network.connectedPeers', [
      {
        id: 'guest-bot-observer',
        label: 'GUEST 1',
        conn: {
          peer: 'guest-bot-observer',
          open: true,
          send,
        } as unknown as DataConnection,
        isOp: false,
        joinOrder: 1,
        status: 'connected',
        isDataTarget: true,
        slot: 1,
        connectionType: 'local',
        lastHeartbeat: 0,
        preloadedQueueItemIds: new Set(),
      },
    ]);
    const id = requestId('f');

    expect(beginLocalBotChatRequest(id)).toBe(true);
    expect(publishBotChatResult(id, { kind: 'failed' })).toBe(true);
    expect(publishBotChatResult(id, { kind: 'failed' })).toBe(false);

    expect(send).not.toHaveBeenCalled();
    expect(realtimeMocks.send).toHaveBeenCalledTimes(1);
    expect(realtimeMocks.send).toHaveBeenCalledWith('chat', {
      kind: 'bot-result',
      requestId: id,
      result: { kind: 'failed' },
    });
  });

  it('fails a bubble quietly when its pending window expires, then drops the late result', async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      enterBotRoom('coordinator');
      setState('network.myId', 'host-bot');
      const owner = { peer: 'guest-bot-stale', open: true } as DataConnection;
      const id = requestId('g');
      const relayed: unknown[] = [];
      bus.on('network:broadcast-except', (_peerId, data) => relayed.push(data));

      await handleData(
        {
          type: MSG.CHAT,
          senderId: owner.peer,
          senderLabel: 'OWNER',
          text: '/bot 오래된 요청',
          ts: 20_005,
          botRequestId: id,
        },
        owner,
      );
      vi.advanceTimersByTime(59_999);
      expect(upsertBotChatMessage).toHaveBeenCalledTimes(1);
      expect(upsertBotChatMessage).toHaveBeenCalledWith(id, 'typing');

      vi.advanceTimersByTime(1);
      expect(upsertBotChatMessage).toHaveBeenCalledTimes(2);
      expect(upsertBotChatMessage).toHaveBeenLastCalledWith(id, 'expired', t('chat.bot_failed'));

      await handleData(
        {
          type: MSG.CHAT_BOT_RESULT,
          requestId: id,
          senderId: owner.peer,
          result: { kind: 'answer', text: 'too late' },
        },
        owner,
      );

      expect(upsertBotChatMessage).toHaveBeenCalledTimes(2);
      // Only the original CHAT row was relayed, never the late result.
      expect(relayed).toHaveLength(1);
    } finally {
      clearAllManagedTimers();
      vi.useRealTimers();
    }
  });

  it('times each pending request separately and stops a completed one', () => {
    vi.useFakeTimers();
    try {
      enterBotRoom('member');
      setState('network.myId', 'member-bot-timers');
      setState('network.hostConn', {
        peer: 'remote-host',
        open: true,
        send: vi.fn(),
      } as unknown as DataConnection);
      const answered = requestId('m');
      const unanswered = requestId('n');
      const expired = (id: string) =>
        vi
          .mocked(upsertBotChatMessage)
          .mock.calls.filter(([callId, state]) => callId === id && state === 'expired');

      expect(beginLocalBotChatRequest(answered)).toBe(true);
      vi.advanceTimersByTime(30_000);
      expect(beginLocalBotChatRequest(unanswered)).toBe(true);
      expect(publishBotChatResult(answered, { kind: 'answer', text: '켰어요' })).toBe(true);
      vi.advanceTimersByTime(30_000);
      expect(expired(answered)).toHaveLength(0);
      expect(expired(unanswered)).toHaveLength(0);

      vi.advanceTimersByTime(30_000);
      expect(expired(unanswered)).toEqual([[unanswered, 'expired', t('chat.bot_failed')]]);
      expect(expired(answered)).toHaveLength(0);
    } finally {
      clearAllManagedTimers();
      vi.useRealTimers();
    }
  });

  it('settles a superseded request without relaying anything', () => {
    enterBotRoom('member');
    setState('network.myId', 'member-bot-superseded');
    const id = requestId('p');
    try {
      expect(beginLocalBotChatRequest(id)).toBe(true);
      expireBotChatRequest(id);
      expect(publishBotChatResult(id, { kind: 'answer', text: 'stale result' })).toBe(false);

      expect(upsertBotChatMessage).toHaveBeenCalledTimes(2);
      expect(upsertBotChatMessage).toHaveBeenLastCalledWith(id, 'expired', t('chat.bot_failed'));
      expect(realtimeMocks.send).not.toHaveBeenCalled();
    } finally {
      clearAllManagedTimers();
    }
  });

  it('strips a BOT request id from ordinary non-command text inside a PRO room', async () => {
    enterBotRoom('coordinator');
    setState('network.myId', 'host-bot');
    const conn = { peer: 'guest-bot-non-command', open: true } as DataConnection;
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) =>
      relayed.push(data as Record<string, unknown>),
    );

    await handleData(
      {
        type: MSG.CHAT,
        senderId: conn.peer,
        senderLabel: 'GUEST',
        text: '이건 일반 메시지예요',
        ts: 20_006,
        botRequestId: requestId('h'),
      },
      conn,
    );

    expect(relayed).toHaveLength(1);
    expect(relayed[0]).not.toHaveProperty('botRequestId');
    expect(upsertBotChatMessage).not.toHaveBeenCalled();
  });

  it('strips BOT metadata outside a PRO room before coordinator fan-out', async () => {
    setState('network.myId', 'host-standard');
    const conn = { peer: 'guest-standard', open: true } as DataConnection;
    const relayed: Array<Record<string, unknown>> = [];
    bus.on('network:broadcast-except', (_peerId, data) =>
      relayed.push(data as Record<string, unknown>),
    );

    await handleData(
      {
        type: MSG.CHAT,
        senderId: conn.peer,
        senderLabel: 'GUEST',
        text: '/bot should stay unavailable',
        ts: 20_004,
        botRequestId: requestId('e'),
      },
      conn,
    );

    expect(relayed).toHaveLength(1);
    expect(relayed[0]).not.toHaveProperty('botRequestId');
    expect(upsertBotChatMessage).not.toHaveBeenCalled();
  });

  it('binds a local BOT result to the PRO room where its placeholder began', () => {
    enterBotRoom('member', '000001');
    setState('network.myId', 'member-room-bound');
    const id = requestId('k');

    expect(beginLocalBotChatRequest(id)).toBe(true);
    enterBotRoom('member', '000002');
    expect(publishBotChatResult(id, { kind: 'answer', text: 'late result' })).toBe(false);

    expect(upsertBotChatMessage).toHaveBeenCalledTimes(1);
    expect(upsertBotChatMessage).toHaveBeenCalledWith(id, 'typing');
  });
});
