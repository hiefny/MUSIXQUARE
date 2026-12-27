import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { isLazyFeatureLoadError } from '../../core/lazy-feature-failure.ts';
import { MSG } from '../../core/constants.ts';
import { t } from '../../i18n/index.ts';
import type { TransportDataConnection } from '../../network/transport/types.ts';
import { initRoomControl } from '../../network/room-control.ts';
import { standardRoomAuthorityKey } from '../../network/standard-room-authority.ts';
import { handleData } from '../../network/protocol.ts';
import type { ConnectedPeer } from '../../types/index.ts';

function hostConnection(peer = 'host'): TransportDataConnection {
  return {
    peer,
    open: true,
    send: vi.fn(),
    close: vi.fn(),
    on: vi.fn(),
  };
}

const mocks = vi.hoisted(() => ({
  addSystemChatMessage: vi.fn(),
  addWhisperMessage: vi.fn(),
  addNoticeChatMessage: vi.fn(),
  sendToHost: vi.fn(),
  cmdDebug: vi.fn(),
  sendProRoomRealtime: vi.fn(() => true),
  rememberPinnedNotice: vi.fn(),
  showToast: vi.fn(),
  requestActiveProRoomBotCommand: vi.fn(),
  beginLocalBotChatRequest: vi.fn(() => true),
  expireBotChatRequest: vi.fn(),
  publishBotChatResult: vi.fn(() => true),
  sendWhisperToPerson: vi.fn(() => true),
}));

vi.mock('../../ui/chat-render.ts', () => ({
  addSystemChatMessage: mocks.addSystemChatMessage,
  addWhisperMessage: mocks.addWhisperMessage,
  addNoticeChatMessage: mocks.addNoticeChatMessage,
}));
vi.mock('../../network/peer.ts', () => ({ sendToHost: mocks.sendToHost }));
vi.mock('../debug-console.ts', () => ({ cmdDebug: mocks.cmdDebug }));
vi.mock('../protocol.ts', async (importOriginal) => ({
  // The host's refusals of a delegated command go out as they do in the app.
  sendSystemMessage: (await importOriginal<typeof import('../protocol.ts')>()).sendSystemMessage,
  rememberPinnedNotice: mocks.rememberPinnedNotice,
  isNoticeOff: (text: string) => text.trim().toLowerCase() === 'off',
  beginLocalBotChatRequest: mocks.beginLocalBotChatRequest,
  expireBotChatRequest: mocks.expireBotChatRequest,
  publishBotChatResult: mocks.publishBotChatResult,
  sendWhisperToPerson: mocks.sendWhisperToPerson,
}));
vi.mock('../../pro-room/realtime-sender.ts', () => ({
  sendProRoomRealtime: mocks.sendProRoomRealtime,
}));
vi.mock('../../ui/toast.ts', () => ({ showToast: mocks.showToast }));
vi.mock('../../pro-room/runtime.ts', () => ({
  requestActiveProRoomBotCommand: mocks.requestActiveProRoomBotCommand,
}));

import {
  parseCommand,
  executeCommand,
  getAvailableCommands,
  getCommandArgHint,
  isWhisperCommand,
  shouldBroadcastCommand,
  runNoticeOffCommand,
} from '../commands.ts';

beforeEach(() => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
});

describe('local screensaver command', () => {
  const openScreensaver = vi.fn();
  beforeEach(() => {
    bus.on('ui:open-screensaver', openScreensaver);
  });
  it.each(['/screensaver', '/SCREENSAVER', '/스크린세이버'])(
    'opens lazily for %s without broadcasting',
    async (input) => {
      setState('network.appRole', 'guest');
      const parsed = parseCommand(input)!;
      expect(parsed.name).toBe('screensaver');
      expect(shouldBroadcastCommand(parsed)).toBe(false);
      executeCommand(parsed);
      await vi.dynamicImportSettled();
      expect(openScreensaver).toHaveBeenCalledOnce();
      expect(mocks.sendToHost).not.toHaveBeenCalled();
    },
  );

  it('keeps the command text over YouTube, including paused playback', () => {
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');
    expect(executeCommand(parseCommand('/screensaver')!)).toBe(false);
  });

  it('keeps the command text for a YouTube track selected before playback mode catches up', () => {
    setState('player.currentTrackMeta', { type: 'youtube', name: 'Video' });
    expect(executeCommand(parseCommand('/스크린세이버')!)).toBe(false);
  });
});

describe.each([
  {
    scenario: 'grouped public member number',
    target: '#1',
    siblingOrder: 1,
    listenerOrder: 2,
    legacy: false,
    availability: 'live',
  },
  {
    scenario: 'aligned member and device numbers',
    target: '#1',
    siblingOrder: 2,
    listenerOrder: 1,
    legacy: false,
    availability: 'live',
  },
  {
    scenario: 'legacy anonymous device number',
    target: '#2',
    siblingOrder: 1,
    listenerOrder: 2,
    legacy: true,
    availability: 'live',
  },
  {
    scenario: 'nickname target',
    target: 'Listener',
    siblingOrder: 1,
    listenerOrder: 2,
    legacy: false,
    availability: 'live',
  },
  {
    scenario: 'protected host number zero',
    target: '#0',
    siblingOrder: 1,
    listenerOrder: 2,
    legacy: false,
    availability: 'host',
  },
  {
    scenario: 'retired exact connection',
    target: '#1',
    siblingOrder: 1,
    listenerOrder: 2,
    legacy: false,
    availability: 'retired',
  },
  {
    scenario: 'not yet connected representative',
    target: '#1',
    siblingOrder: 1,
    listenerOrder: 2,
    legacy: false,
    availability: 'connecting',
  },
])(
  'owner-sibling moderation through the real host protocol: $scenario',
  ({ target, siblingOrder, listenerOrder, legacy, availability }) => {
    it.each(['mute', 'unmute'] as const)(
      'keeps the public member number for /%s after device and member numbers diverge',
      async (command) => {
        const sibling = hostConnection('owner-phone');
        const listener = hostConnection('listener-laptop');
        const peers: ConnectedPeer[] = [
          {
            id: sibling.peer,
            conn: sibling,
            slot: siblingOrder,
            joinOrder: siblingOrder,
            memberId: 'member_aaaaaaaaaaaaaaaaaaaaaa',
            memberDisplayNumber: 0,
            label: 'Owner',
            isAuthenticated: true,
            isOp: true,
            roomCapabilities: ['room.configure'],
            status: 'connected',
            connectionType: 'local',
            isDataTarget: true,
            preloadedQueueItemIds: new Set(),
            lastHeartbeat: 0,
          },
          {
            id: listener.peer,
            conn: listener,
            slot: listenerOrder,
            joinOrder: listenerOrder,
            ...(legacy
              ? {}
              : { memberId: 'member_bbbbbbbbbbbbbbbbbbbbbb', memberDisplayNumber: 1 }),
            label: 'Listener',
            isAuthenticated: true,
            isOp: false,
            roomCapabilities: [],
            status: 'connected',
            connectionType: 'local',
            isDataTarget: true,
            preloadedQueueItemIds: new Set(),
            lastHeartbeat: 0,
          },
        ];
        setState('network.appRole', 'guest');
        setState('network.myId', sibling.peer);
        setState('network.myJoinOrder', siblingOrder);
        setState('network.myMemberDisplayNumber', 0);
        setState('network.hostConn', hostConnection('physical-host'));
        setState('network.isOperator', true);
        setState('network.standardRoomCapabilities', ['room.configure']);
        setState(
          'network.lastKnownDeviceList',
          peers.map((peer) => ({ ...peer, isHost: false })),
        );

        executeCommand(parseCommand(`/${command} ${target}`)!);
        if (availability === 'host' && command === 'mute') {
          // Number zero is the owner, so this device's own account too.
          expect(mocks.sendToHost).not.toHaveBeenCalled();
          expect(mocks.addSystemChatMessage).toHaveBeenCalledWith(t('chat.cmd_self_refused'));
          return;
        }
        expect(mocks.sendToHost).toHaveBeenCalledOnce();
        const [frame] = mocks.sendToHost.mock.calls[0]!;

        // Transfer the actual serialized producer frame to the physical host's state.
        setState('network.appRole', 'host');
        setState('network.myId', 'physical-host');
        setState('network.hostConn', null);
        if (availability === 'connecting') peers[1]!.status = 'connecting';
        setState('network.connectedPeers', peers);
        const activeConnections = new Map(peers.map((peer) => [peer.id, peer.conn!]));
        if (availability === 'retired')
          activeConnections.set(listener.peer, hostConnection(listener.peer));
        setState('network.activeHostConnByPeerId', activeConnections);
        const listenerKey = standardRoomAuthorityKey(peers[1]!);
        setState('network.mutedPeers', command === 'unmute' ? new Set([listenerKey]) : new Set());
        initRoomControl(() => null);
        await handleData(frame, sibling);

        const applied = availability === 'live';
        expect([...getState('network.mutedPeers')]).toEqual(
          (applied ? command === 'mute' : command === 'unmute') ? [listenerKey] : [],
        );
        if (!applied) {
          // Only the device that asked hears why nothing happened.
          expect(sibling.send).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
              type: MSG.CHAT_SYSTEM,
              i18nKey: 'chat.cmd_target_not_found',
              i18nParams: { target },
            }),
          );
          expect(listener.send).not.toHaveBeenCalled();
          return;
        }
        expect(sibling.send).toHaveBeenCalledWith(
          expect.objectContaining({
            type: command === 'mute' ? MSG.CHAT_MUTE : MSG.CHAT_UNMUTE,
            targetId: listener.peer,
          }),
        );
      },
    );
  },
);

describe('parseCommand', () => {
  it('parses name (lowercased), args, and rawArgs', () => {
    expect(parseCommand('/kick Foo bar')).toEqual({
      name: 'kick',
      args: ['Foo', 'bar'],
      rawArgs: 'Foo bar',
    });
  });

  it('handles a no-arg command', () => {
    expect(parseCommand('/help')).toEqual({ name: 'help', args: [], rawArgs: '' });
  });

  it('lowercases the command name but preserves argument case', () => {
    const parsed = parseCommand('/DEBUG Screen');
    expect(parsed?.name).toBe('debug');
    expect(parsed?.args).toEqual(['Screen']);
  });

  it('returns null for non-commands', () => {
    expect(parseCommand('hello world')).toBeNull();
    expect(parseCommand('')).toBeNull();
  });

  it('reads the full-width slash, space and letters a Japanese keyboard types', () => {
    expect(parseCommand('/notice\u3000お知らせ　です')).toEqual({
      name: 'notice',
      args: ['お知らせ', 'です'],
      rawArgs: 'お知らせ　です',
    });
    const whisper = parseCommand('／ｗ　＃１　ひみつ')!;
    expect(whisper).toMatchObject({ name: 'w', args: ['#1', 'ひみつ'] });
    expect(isWhisperCommand(whisper)).toBe(true);
    expect(parseCommand('／／次の曲')).toMatchObject({ name: 'bot', rawArgs: '次の曲' });
  });

  it('takes more than one space after the command name', () => {
    expect(parseCommand('/kick  #1 ')).toMatchObject({ name: 'kick', args: ['#1'] });
    expect(parseCommand('/freeze  on')).toMatchObject({ name: 'freeze', args: ['on'] });
    expect(parseCommand('/slowmode  10')).toMatchObject({ name: 'slowmode', args: ['10'] });
  });

  it('parses the compact // BOT alias without exposing its slashes to the prompt', () => {
    expect(parseCommand('//강남스타일 틀어줘')).toEqual({
      name: 'bot',
      args: ['강남스타일', '틀어줘'],
      rawArgs: '강남스타일 틀어줘',
    });
    expect(parseCommand('// 셔플 켜줘')).toEqual({
      name: 'bot',
      args: ['셔플', '켜줘'],
      rawArgs: ' 셔플 켜줘',
    });
    expect(shouldBroadcastCommand(parseCommand('//')!)).toBe(false);
    expect(parseCommand('///not-a-bot')?.name).toBe('//not-a-bot');
  });
});

describe('executeCommand permission gating', () => {
  it.each(['constructor', '__proto__'])(
    'treats inherited registry key %s as an unknown command',
    (name) => {
      expect(getCommandArgHint(name)).toBe('');
      executeCommand({ name, args: [], rawArgs: '' });
      expect(mocks.addSystemChatMessage).toHaveBeenCalledWith(t('chat.cmd_unknown', { cmd: name }));
    },
  );

  it('names the exact member-management permission required by /kick', () => {
    setState('network.hostConn', hostConnection());
    executeCommand({ name: 'kick', args: ['someone'], rawArgs: 'someone' });
    expect(mocks.sendToHost).not.toHaveBeenCalled();
    expect(mocks.addSystemChatMessage).toHaveBeenCalledWith(t('toast.member_management_required'));
  });

  it('names the missing right, and the host for every host command of a Standard room', () => {
    setState('network.hostConn', hostConnection());

    executeCommand({ name: 'notice', args: ['hello'], rawArgs: 'hello' });
    expect(mocks.addSystemChatMessage).toHaveBeenLastCalledWith(t('toast.chat_notice_required'));

    executeCommand({ name: 'clear', args: [], rawArgs: '' });
    expect(mocks.addSystemChatMessage).toHaveBeenLastCalledWith(t('toast.host_setting_required'));

    executeCommand({ name: 'op', args: ['#1'], rawArgs: '#1' });
    expect(mocks.addSystemChatMessage).toHaveBeenLastCalledWith(t('toast.host_setting_required'));
  });

  it('lazy-loads /debug (permission "all") before routing to its entry point', async () => {
    setState('network.hostConn', hostConnection());
    executeCommand({ name: 'debug', args: ['screen'], rawArgs: 'screen' });
    await vi.waitFor(() => {
      expect(mocks.cmdDebug).toHaveBeenCalledWith(['screen']);
    });
  });

  it('keeps hidden /debug contrast local while routing it to the lazy entry point', async () => {
    setState('network.hostConn', hostConnection());
    const command = parseCommand('/debug contrast on')!;

    expect(shouldBroadcastCommand(command)).toBe(false);
    executeCommand(command);

    await vi.waitFor(() => {
      expect(mocks.cmdDebug).toHaveBeenCalledWith(['contrast', 'on']);
    });
    expect(mocks.sendToHost).not.toHaveBeenCalled();
  });

  it('asks for a refresh when /debug cannot be loaded, and tries again on the next one', async () => {
    setState('network.hostConn', hostConnection());
    const failures: unknown[][] = [];
    bus.on('app:lazy-feature-load-failed', (...failure) => failures.push(failure));
    let failed = false;
    vi.doMock('../debug-console.ts', () => {
      if (!failed) {
        failed = true;
        throw new TypeError('Failed to fetch dynamically imported module');
      }
      return { cmdDebug: mocks.cmdDebug };
    });

    executeCommand({ name: 'debug', args: ['screen'], rawArgs: 'screen' });
    await vi.waitFor(() => expect(failures).toHaveLength(1));
    expect(failures[0]?.[0]).toBe('debug-console');
    expect(isLazyFeatureLoadError(failures[0]?.[1])).toBe(true);
    expect(mocks.cmdDebug).not.toHaveBeenCalled();

    executeCommand({ name: 'debug', args: ['screen'], rawArgs: 'screen' });
    await vi.waitFor(() => expect(mocks.cmdDebug).toHaveBeenCalledWith(['screen']));
    expect(failures).toHaveLength(1);
  });

  it('reports an unknown command', () => {
    executeCommand({ name: 'nonsense', args: [], rawArgs: '' });
    expect(mocks.addSystemChatMessage).toHaveBeenCalledTimes(1);
    expect(mocks.cmdDebug).not.toHaveBeenCalled();
  });
});

describe('commands that do not run', () => {
  const broadcast = vi.fn();
  beforeEach(() => {
    bus.on('network:broadcast', broadcast);
    setState('network.appRole', 'host');
    setState('network.myId', 'host');
    setState('network.lastKnownDeviceList', [
      {
        id: 'guest-1',
        label: 'Minsu',
        isOp: false,
        isHost: false,
        status: 'connected',
        joinOrder: 1,
      },
    ]);
  });

  it.each([
    '/notce Doors open at nine',
    '/notice',
    '/w #7 A long private message',
    '/w #1',
    '/kick',
    '/mute #7',
    '/op #7',
    '/freeze maybe',
    '/filter',
    '/nick',
    '/nick Minsu',
    '/bot play something',
  ])('reports %s as not run, so the composer keeps it', (text) => {
    expect(executeCommand(parseCommand(text)!)).toBe(false);
    expect(broadcast).not.toHaveBeenCalled();
  });

  it.each(['/help', '/users', '/freeze on', '/w #1 hello', '/w ＃１ hello', '/slowmode 0'])(
    'does not hold back %s',
    (text) => {
      expect(executeCommand(parseCommand(text)!)).not.toBe(false);
    },
  );

  it.each(['/freeze', '/filter'])('answers a bare %s with the usage the help shows', (text) => {
    executeCommand(parseCommand(text)!);
    const usage = getAvailableCommands(text.slice(1))[0]!.usage;
    expect(mocks.addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(
      t('chat.cmd_usage', { usage }),
    );
  });

  it.each(['/slowmode', '/slowmode off', '/slowmode 61', '/slowmode -5', '/slowmode 1.5'])(
    'leaves slow mode alone after %s and says how to set it and turn it off',
    (text) => {
      setState('network.slowmodeSeconds', 10);
      expect(executeCommand(parseCommand(text)!)).toBe(false);
      expect(getState('network.slowmodeSeconds')).toBe(10);
      expect(broadcast).not.toHaveBeenCalled();
      expect(mocks.addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(
        t('chat.cmd_usage', {
          usage: `${t('chat.cmd_u_slowmode')} - ${t('chat.cmd_d_slowmode')}`,
        }),
      );
    },
  );

  it.each([
    ['/slowmode 10', 10],
    ['/slowmode １０', 10],
    ['/slowmode 10초', 10],
    ['/slowmode 0', 0],
  ])('sets slow mode with %s', (text, seconds) => {
    setState('network.slowmodeSeconds', 5);
    executeCommand(parseCommand(text)!);
    expect(getState('network.slowmodeSeconds')).toBe(seconds);
  });
});

describe('/notice off', () => {
  const withdrawn = vi.fn();
  const broadcast = vi.fn();
  beforeEach(() => {
    bus.on('chat:room-notice-withdrawn', withdrawn);
    bus.on('network:broadcast', broadcast);
  });

  it('takes the notice down for every guest of a standard room', () => {
    setState('network.appRole', 'host');
    const listener = hostConnection('listener');
    setState('network.connectedPeers', [
      { id: 'listener', conn: listener, status: 'connected' } as ConnectedPeer,
    ]);
    executeCommand(parseCommand('/notice OFF')!);
    expect(listener.send).toHaveBeenCalledExactlyOnceWith({ type: MSG.CHAT_NOTICE_CLEAR });
    expect(withdrawn).toHaveBeenCalledOnce();
    expect(mocks.rememberPinnedNotice).not.toHaveBeenCalled();
    expect(mocks.addSystemChatMessage).toHaveBeenCalledWith(t('chat.cmd_notice_off'));
  });

  it("does the same for the notice's own button, and nothing once the right is gone", () => {
    setState('network.appRole', 'host');
    const listener = hostConnection('listener');
    setState('network.connectedPeers', [
      { id: 'listener', conn: listener, status: 'connected' } as ConnectedPeer,
    ]);
    runNoticeOffCommand();
    expect(listener.send).toHaveBeenCalledExactlyOnceWith({ type: MSG.CHAT_NOTICE_CLEAR });
    expect(withdrawn).toHaveBeenCalledOnce();
    expect(mocks.addSystemChatMessage).toHaveBeenLastCalledWith(t('chat.cmd_notice_off'));

    setState('network.appRole', 'guest');
    runNoticeOffCommand();
    expect(listener.send).toHaveBeenCalledOnce();
    expect(withdrawn).toHaveBeenCalledOnce();
    expect(mocks.addSystemChatMessage).toHaveBeenLastCalledWith(t('toast.chat_notice_required'));
  });

  it('asks the server in a PRO room and keeps the notice when it cannot be asked', () => {
    setState('network.appRole', 'host');
    setState('room.context', {
      ...getState('room.context'),
      kind: 'pro',
      roomId: '000001',
      capabilities: ['chat.notice'],
    });
    mocks.sendProRoomRealtime.mockReturnValueOnce(false);
    expect(executeCommand(parseCommand('/notice off')!)).toBe(false);
    expect(withdrawn).not.toHaveBeenCalled();
    executeCommand(parseCommand('/notice off')!);
    expect(mocks.sendProRoomRealtime).toHaveBeenLastCalledWith('chat', { kind: 'notice-clear' });
    expect(withdrawn).toHaveBeenCalledOnce();
    expect(broadcast).not.toHaveBeenCalled();
  });
});

describe('getAvailableCommands permission filtering', () => {
  it('hides host-only commands from a guest but lists them for the host', () => {
    setState('network.hostConn', hostConnection());
    const guestCmds = getAvailableCommands().map((c) => c.name);
    expect(guestCmds).not.toContain('kick');
    expect(guestCmds).toContain('users');

    setState('network.hostConn', null);
    setState('network.appRole', 'host');
    const hostCmds = getAvailableCommands().map((c) => c.name);
    expect(hostCmds).toContain('kick');
    expect(hostCmds).toContain('notice');
    expect(hostCmds).toContain('op');
    expect(hostCmds).toContain('deop');
  });

  it('hides and disables the legacy operator hierarchy in a PRO room', () => {
    setState('network.hostConn', null);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });
    const toggleOperator = vi.fn();
    bus.on('network:toggle-operator', toggleOperator);

    const commands = getAvailableCommands().map((command) => command.name);
    expect(commands).not.toContain('op');
    expect(commands).not.toContain('deop');

    executeCommand({ name: 'op', args: ['#1'], rawArgs: '#1' });
    executeCommand({ name: 'deop', args: ['#1'], rawArgs: '#1' });

    expect(toggleOperator).not.toHaveBeenCalled();
    expect(mocks.addSystemChatMessage.mock.calls).toEqual([
      [t('chat.cmd_op_pro')],
      [t('chat.cmd_op_pro')],
    ]);
  });

  it('exposes only the explicitly granted standard-room administrator commands', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConnection());
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['members.manage', 'chat.notice']);

    const commands = getAvailableCommands().map((command) => command.name);
    expect(commands).toContain('kick');
    expect(commands).toContain('notice');
    expect(commands).not.toContain('clear');
    expect(commands).not.toContain('mute');
    expect(commands).not.toContain('op');
  });

  it('routes owner-sibling room controls through the physical host and hides admin-directory commands', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConnection('physical-host'));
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
    const broadcast = vi.fn();
    bus.on('network:broadcast', broadcast);

    const commands = getAvailableCommands().map((command) => command.name);
    expect(commands).toEqual(
      expect.arrayContaining(['clear', 'filter', 'freeze', 'slowmode', 'mute', 'notice']),
    );
    expect(commands).not.toContain('op');
    expect(commands).not.toContain('deop');

    executeCommand({ name: 'freeze', args: ['on'], rawArgs: 'on' });
    expect(mocks.sendToHost).toHaveBeenCalledWith({
      type: MSG.REQUEST_CHAT_COMMAND,
      command: 'freeze',
      args: ['on'],
    });
    expect(getState('network.chatFrozen')).toBe(false);
    expect(broadcast).not.toHaveBeenCalled();

    executeCommand({ name: 'op', args: ['#2'], rawArgs: '#2' });
    expect(mocks.addSystemChatMessage).toHaveBeenCalled();
  });

  it('carries out the same moderation as a request when the host types it', () => {
    setState('network.appRole', 'host');
    setState('network.myId', 'physical-host');
    const listener = hostConnection('listener');
    const peer: ConnectedPeer = {
      id: 'listener',
      conn: listener,
      slot: 1,
      joinOrder: 1,
      memberDisplayNumber: 1,
      label: 'Listener',
      isAuthenticated: false,
      isOp: false,
      status: 'connected',
      connectionType: 'local',
      isDataTarget: true,
      preloadedQueueItemIds: new Set(),
      lastHeartbeat: 0,
    };
    setState('network.connectedPeers', [peer]);
    setState('network.lastKnownDeviceList', [{ ...peer, isHost: false }]);
    const lines: string[] = [];
    bus.on('chat:system-message', (text) => lines.push(text));

    for (const command of ['/freeze on', '/mute #1', '/unmute #1', '/filter on', '/slowmode 5']) {
      executeCommand(parseCommand(command)!);
    }

    expect(vi.mocked(listener.send).mock.calls.map(([frame]) => frame)).toEqual([
      { type: MSG.CHAT_FREEZE },
      { type: MSG.CHAT_MUTE, targetId: 'listener', targetLabel: 'Listener' },
      { type: MSG.CHAT_UNMUTE, targetId: 'listener', targetLabel: 'Listener' },
      { type: MSG.CHAT_FILTER, on: true },
      { type: MSG.CHAT_SLOWMODE, seconds: 5 },
    ]);
    expect(lines).toEqual([
      t('chat.cmd_frozen'),
      t('chat.cmd_muted', { name: 'Listener' }),
      t('chat.cmd_unmuted', { name: 'Listener' }),
      t('chat.cmd_filter_on'),
      t('chat.cmd_slowmode_on', { sec: 5 }),
    ]);
  });

  it('routes an account target kick through the account-wide standard member event', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConnection());
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['members.manage']);
    setState('network.lastKnownDeviceList', [
      {
        id: 'minsu-phone',
        label: 'Minsu',
        isOp: false,
        isHost: false,
        status: 'connected',
        joinOrder: 1,
        memberId: 'member_abcdefghijklmnopqrstuv',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
    ]);
    const requested = vi.fn();
    bus.on('network:request-kick-standard-room-member', requested);

    executeCommand({ name: 'kick', args: ['Minsu'], rawArgs: 'Minsu' });

    expect(requested).toHaveBeenCalledWith({
      memberId: 'member_abcdefghijklmnopqrstuv',
    });
  });

  it("resolves the grouped member number after that account's first physical device leaves", () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConnection());
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['members.manage']);
    setState('network.lastKnownDeviceList', [
      {
        id: 'minsu-laptop',
        label: 'Minsu',
        isOp: false,
        isHost: false,
        status: 'connected',
        joinOrder: 2,
        memberId: 'member_abcdefghijklmnopqrstuv',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
    ]);
    const requested = vi.fn();
    bus.on('network:request-kick-standard-room-member', requested);

    executeCommand({ name: 'kick', args: ['#1'], rawArgs: '#1' });

    expect(requested).toHaveBeenCalledWith({
      memberId: 'member_abcdefghijklmnopqrstuv',
    });

    requested.mockClear();
    executeCommand({ name: 'kick', args: ['#2'], rawArgs: '#2' });
    expect(requested).not.toHaveBeenCalled();
  });

  it('takes a nickname that starts with # and a digit as a nickname, not as a number', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConnection());
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['members.manage']);
    setState(
      'network.lastKnownDeviceList',
      ['Minji', 'Jisu', '#1King'].map((label, index) => ({
        id: `device-${index + 1}`,
        label,
        isOp: false,
        isHost: false,
        status: 'connected',
        joinOrder: index + 1,
        memberDisplayNumber: index + 1,
      })),
    );
    const requested = vi.fn();
    bus.on('network:request-kick-standard-room-member', requested);

    executeCommand({ name: 'kick', args: ['#1King'], rawArgs: '#1King' });

    expect(requested).toHaveBeenCalledExactlyOnceWith({ memberId: 'peer:device-3' });
  });

  it('keeps physical joinOrder targeting for a legacy anonymous device projection', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConnection());
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['members.manage']);
    setState('network.lastKnownDeviceList', [
      {
        id: 'legacy-peer-7',
        label: 'Peer 7',
        isOp: false,
        isHost: false,
        status: 'connected',
        joinOrder: 7,
      },
    ]);
    const requested = vi.fn();
    bus.on('network:request-kick-standard-room-member', requested);

    executeCommand({ name: 'kick', args: ['#7'], rawArgs: '#7' });

    expect(requested).toHaveBeenCalledWith({ memberId: 'peer:legacy-peer-7' });
  });

  it('passes a grouped PRO target as its member identity for account-wide removal', () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });
    setState('network.lastKnownDeviceList', [
      {
        id: 'jisu-tablet',
        label: 'Jisu',
        isOp: false,
        isHost: false,
        status: 'connected',
        joinOrder: 5,
        memberId: 'member_zyxwvutsrqponmlkjihgfe',
        memberDisplayNumber: 4,
        isAuthenticated: true,
      },
    ]);
    const requested = vi.fn();
    bus.on('pro-room:kick-member', requested);

    executeCommand({ name: 'kick', args: ['#4'], rawArgs: '#4' });

    expect(requested).toHaveBeenCalledWith('member_zyxwvutsrqponmlkjihgfe');
  });
});

describe('commands aimed at oneself', () => {
  const requests = {
    standardKick: vi.fn(),
    proKick: vi.fn(),
  };

  beforeEach(() => {
    bus.on('network:request-kick-standard-room-member', requests.standardKick);
    bus.on('pro-room:kick-member', requests.proKick);
  });

  function device(id: string, label: string, number: number, memberId?: string) {
    return {
      id,
      label,
      isOp: number === 0,
      isHost: false,
      status: 'connected',
      joinOrder: number,
      memberDisplayNumber: number,
      ...(memberId ? { memberId, isAuthenticated: true } : {}),
    };
  }

  function enterRoom(kind: 'standard host' | 'standard administrator' | 'PRO owner'): void {
    if (kind === 'PRO owner') {
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['members.manage', 'room.configure'],
      });
    } else if (kind === 'standard host') {
      setState('network.appRole', 'host');
    } else {
      setState('network.appRole', 'guest');
      setState('network.hostConn', hostConnection());
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', ['members.manage']);
    }
    setState('network.myId', 'my-phone');
    setState('network.myDeviceLabel', 'Owner');
    setState('network.myMemberId', 'member_owner');
    setState('network.myMemberDisplayNumber', 0);
    setState('network.lastKnownDeviceList', [
      device('my-phone', 'Owner', 0, 'member_owner'),
      device('my-laptop', 'Owner', 0, 'member_owner'),
      device('listener', 'Listener', 1),
    ]);
  }

  it.each([
    ['standard host', '/kick #0'],
    ['standard host', '/kick owner'],
    ['standard host', '/mute #0'],
    ['standard host', '/w #0 hello'],
    ['standard administrator', '/kick #0'],
    ['standard administrator', '/w owner hello'],
    ['PRO owner', '/kick #0'],
    ['PRO owner', '/mute #0'],
    ['PRO owner', '/w #0 hello'],
  ] as const)('refuses in one line and does nothing: %s %s', (kind, command) => {
    enterRoom(kind);

    executeCommand(parseCommand(command)!);

    expect(mocks.addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(t('chat.cmd_self_refused'));
    expect(requests.standardKick).not.toHaveBeenCalled();
    expect(requests.proKick).not.toHaveBeenCalled();
    expect(getState('network.mutedPeers').size).toBe(0);
    expect(mocks.addWhisperMessage).not.toHaveBeenCalled();
    expect(mocks.sendToHost).not.toHaveBeenCalled();
  });

  it.each([true, false])('says when a whisper of the host reached nobody: %s', (delivered) => {
    enterRoom('standard host');
    const roomSend = vi.fn();
    bus.on('network:broadcast', roomSend);
    bus.on('network:broadcast-except', roomSend);
    const other = hostConnection('other-listener');
    setState('network.activeHostConnByPeerId', new Map([['other-listener', other]]));
    mocks.sendWhisperToPerson.mockReturnValueOnce(delivered);
    executeCommand(parseCommand('/w listener hello')!);
    expect(mocks.sendWhisperToPerson).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: MSG.CHAT_WHISPER, targetId: 'listener', text: 'hello' }),
    );
    expect(roomSend).not.toHaveBeenCalled();
    expect(other.send).not.toHaveBeenCalled();
    expect(mocks.addWhisperMessage).toHaveBeenCalledExactlyOnceWith('Listener', 'hello', true);
    expect(mocks.addSystemChatMessage.mock.calls).toEqual(
      delivered ? [] : [[t('chat.whisper_not_delivered')]],
    );
  });

  it.each([
    ['standard administrator', 'host', true],
    ['standard administrator', 'administrator', true],
    ['standard administrator', 'listener', false],
    ['standard host', 'administrator', false],
    ['PRO administrator', 'host', true],
    ['PRO administrator', 'administrator', true],
    ['PRO administrator', 'listener', false],
    ['PRO owner', 'administrator', false],
  ] as const)('says that the target is protected: %s kicks %s (%s)', (sender, target, refused) => {
    enterRoom(sender === 'PRO administrator' ? 'PRO owner' : sender);
    const room = getState('room.context');
    if (sender === 'PRO administrator') {
      setState('room.context', { ...room, capabilities: ['members.manage'] });
    }
    setState('network.myMemberId', 'member_me');
    setState('network.myMemberDisplayNumber', 5);
    const isHost = target === 'host';
    const isOp = target !== 'listener';
    setState('network.lastKnownDeviceList', [
      device('my-phone', 'Me', 5, 'member_me'),
      {
        ...device('target', 'Target', isHost ? 0 : 1, 'member_target'),
        isHost,
        isOp,
        role: isHost ? 'owner' : isOp ? 'controller' : 'member',
      },
    ]);

    executeCommand(parseCommand('/kick target')!);

    const request = room.kind === 'pro' ? requests.proKick : requests.standardKick;
    expect(request).toHaveBeenCalledTimes(refused ? 0 : 1);
    if (refused) {
      // A PRO room calls this person its owner, a Standard room its host.
      expect(mocks.addSystemChatMessage).toHaveBeenCalledExactlyOnceWith(
        t(room.kind === 'pro' ? 'chat.cmd_kick_protected_pro' : 'chat.cmd_kick_protected'),
      );
    } else {
      expect(mocks.addSystemChatMessage).not.toHaveBeenCalled();
    }
  });

  it('still reaches another person', () => {
    enterRoom('standard host');

    executeCommand(parseCommand('/kick #1')!);

    expect(requests.standardKick).toHaveBeenCalledExactlyOnceWith({ memberId: 'peer:listener' });
    expect(mocks.addSystemChatMessage).not.toHaveBeenCalled();
  });
});

describe('/users PRO hierarchy', () => {
  it('marks the owner and the administrators by their role, not by the compatibility flag', () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 3,
      snapshotRevision: 7,
      capabilities: ['members.manage'],
    });
    setState('network.myId', 'participant-me');
    setState('network.myDeviceLabel', 'Studio');
    setState('network.myJoinOrder', 0);
    setState('network.lastKnownDeviceList', [
      {
        id: 'participant-me',
        label: 'Studio',
        isHost: false,
        isOp: true,
        status: 'connected',
        joinOrder: 0,
        connectionType: 'remote',
        role: 'member',
      },
      {
        id: 'participant-friend',
        label: 'Friend',
        isHost: false,
        isOp: true,
        status: 'connected',
        joinOrder: 1,
        connectionType: 'remote',
        role: 'owner',
      },
      {
        id: 'participant-helper',
        label: 'Helper',
        isHost: false,
        isOp: true,
        status: 'connected',
        joinOrder: 2,
        connectionType: 'remote',
        role: 'controller',
      },
    ]);

    executeCommand({ name: 'users', args: [], rawArgs: '' });

    const rendered = String(mocks.addSystemChatMessage.mock.calls[0]?.[0] ?? '');
    expect(rendered.split('\n').slice(1)).toEqual([
      `#0. Studio [${t('chat.cmd_users_me')}]`,
      '#1. Friend [HOST]',
      '#2. Helper [ADMIN]',
    ]);
  });
});

describe('/users member grouping', () => {
  it('lists one visible member number and a device count for one account on several devices', () => {
    setState('network.myId', 'minsu-laptop');
    setState('network.myJoinOrder', 2);
    setState('network.myMemberDisplayNumber', 1);
    setState('network.lastKnownDeviceList', [
      {
        id: 'minsu-phone',
        label: 'Minsu',
        isHost: false,
        isOp: false,
        status: 'connected',
        joinOrder: 1,
        memberId: 'member_abcdefghijklmnopqrstuv',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
      {
        id: 'minsu-laptop',
        label: 'Minsu',
        isHost: false,
        isOp: false,
        status: 'connected',
        joinOrder: 2,
        memberId: 'member_abcdefghijklmnopqrstuv',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
      {
        id: 'peer-3',
        label: 'Peer 3',
        isHost: false,
        isOp: false,
        status: 'connected',
        joinOrder: 3,
      },
    ]);

    executeCommand({ name: 'users', args: [], rawArgs: '' });

    const rendered = String(mocks.addSystemChatMessage.mock.calls[0]?.[0] ?? '');
    expect(rendered).toContain('#1. Minsu (2)');
    expect(rendered).toMatch(/#1\. Minsu \(2\) \[[^\]]+\]/);
    expect(rendered).toContain('#3. Peer 3');
    expect(rendered).not.toContain('#2. Minsu');
  });
});

describe('/bot PRO-room command', () => {
  const requestId = `mxqr-pro-${'a'.repeat(48)}`;

  function enterBotRoom(
    roomId = '000002',
    role: 'owner' | 'controller' | 'member' = 'controller',
  ): void {
    setState('network.myId', 'participant-bot-viewer');
    setState('network.lastKnownDeviceList', [
      {
        id: 'participant-bot-viewer',
        label: 'BOT viewer',
        isOp: role !== 'member',
        isHost: role === 'owner',
        status: 'connected',
        role,
      },
    ]);
    setState('room.context', {
      kind: 'pro',
      roomId,
      role: 'member',
      coordinatorId: 'participant_00001',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['queue.mutate', 'playback.control'],
    });
  }

  it('is suggested in every PRO room and fails locally elsewhere', () => {
    expect(getAvailableCommands().map((command) => command.name)).not.toContain('bot');

    for (const text of ['/bot next', '//next']) executeCommand(parseCommand(text)!);

    expect(mocks.requestActiveProRoomBotCommand).not.toHaveBeenCalled();
    expect(mocks.addSystemChatMessage.mock.calls).toEqual([
      [t('chat.bot_unavailable')],
      [t('chat.bot_unavailable')],
    ]);

    enterBotRoom('000000');
    expect(getAvailableCommands().map((command) => command.name)).toContain('bot');

    enterBotRoom('000002');
    expect(getAvailableCommands().map((command) => command.name)).toContain('bot');
    expect(shouldBroadcastCommand(parseCommand('/bot next')!)).toBe(true);
    expect(shouldBroadcastCommand(parseCommand('/bot')!)).toBe(false);
  });

  it('does not expose or broadcast BOT requests from an ordinary PRO member', () => {
    enterBotRoom('000002', 'member');

    expect(getAvailableCommands().map((command) => command.name)).not.toContain('bot');
    expect(shouldBroadcastCommand(parseCommand('/bot next')!)).toBe(false);

    executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' });

    expect(mocks.beginLocalBotChatRequest).not.toHaveBeenCalled();
    expect(mocks.requestActiveProRoomBotCommand).not.toHaveBeenCalled();
    expect(mocks.addSystemChatMessage).toHaveBeenCalledOnce();
    expect(mocks.addSystemChatMessage).toHaveBeenCalledWith('You do not have permission');
  });

  it('uses the authoritative added count instead of the model summary', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockResolvedValueOnce({
      ok: true,
      summary: 'untrusted model summary',
      addedCount: 3,
      playbackChanged: false,
    });

    executeCommand(
      {
        name: 'bot',
        args: ['인기곡', '3개'],
        rawArgs: '  인기곡 3개 추가해줘  ',
      },
      { botRequestId: requestId },
    );

    expect(mocks.addSystemChatMessage).not.toHaveBeenCalled();
    expect(mocks.beginLocalBotChatRequest).toHaveBeenCalledWith(requestId, '000002');
    await vi.waitFor(() => {
      expect(mocks.requestActiveProRoomBotCommand).toHaveBeenCalledWith(
        '000002',
        '인기곡 3개 추가해줘',
        requestId,
      );
      expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, {
        kind: 'added',
        count: 3,
        playbackChanged: false,
      });
    });
  });

  it('reports when added tracks also started playing', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockResolvedValueOnce({
      ok: true,
      summary: 'untrusted model summary',
      addedCount: 1,
      playbackChanged: true,
    });

    executeCommand(
      { name: 'bot', args: ['play'], rawArgs: '한 곡 추가하고 재생해줘' },
      { botRequestId: requestId },
    );

    await vi.waitFor(() => {
      expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, {
        kind: 'added',
        count: 1,
        playbackChanged: true,
      });
    });
  });

  it('keeps the model summary for requests that add no tracks', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockResolvedValueOnce({
      ok: true,
      summary: '셔플을 켰어요.',
      addedCount: 0,
      playbackChanged: true,
    });

    executeCommand(
      { name: 'bot', args: ['shuffle'], rawArgs: '셔플 켜줘' },
      { botRequestId: requestId },
    );

    await vi.waitFor(() => {
      expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, {
        kind: 'answer',
        text: '셔플을 켰어요.',
      });
    });
  });

  it('shows a localized retry delay for rate-limited API errors', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockRejectedValueOnce({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 12.2,
    });

    executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' }, { botRequestId: requestId });

    await vi.waitFor(() => {
      expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, {
        kind: 'rate_limited',
        retryAfterSeconds: 13,
      });
    });
  });

  it('accepts the exact one-hour rate-limit delay', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockRejectedValueOnce({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 3_600,
    });

    executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' }, { botRequestId: requestId });

    await vi.waitFor(() => {
      expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, {
        kind: 'rate_limited',
        retryAfterSeconds: 3_600,
      });
    });
  });

  it('degrades an out-of-contract rate-limit delay to a generic failure', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockRejectedValueOnce({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 3_601,
    });

    executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' }, { botRequestId: requestId });

    await vi.waitFor(() => {
      expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, { kind: 'failed' });
    });
  });

  it('shows failure feedback without leaking the server error', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockRejectedValueOnce(new Error('secret upstream detail'));

    executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' }, { botRequestId: requestId });

    await vi.waitFor(() => {
      expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, { kind: 'failed' });
    });
    expect(mocks.publishBotChatResult.mock.calls.flat().join(' ')).not.toContain(
      'secret upstream detail',
    );
  });

  it('names the network when this device is offline', async () => {
    enterBotRoom();
    vi.stubGlobal('navigator', { onLine: false });
    try {
      mocks.requestActiveProRoomBotCommand.mockRejectedValueOnce({ code: 'NETWORK_ERROR' });
      executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' }, { botRequestId: requestId });
      await vi.waitFor(() => {
        expect(mocks.publishBotChatResult).toHaveBeenCalledWith(requestId, {
          kind: 'failed',
          offline: true,
        });
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('settles its own bubble without publishing when the BOT session was superseded', async () => {
    enterBotRoom();
    mocks.requestActiveProRoomBotCommand.mockRejectedValueOnce({ code: 'BOT_SESSION_SUPERSEDED' });

    executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' }, { botRequestId: requestId });

    await vi.waitFor(() => {
      expect(mocks.expireBotChatRequest).toHaveBeenCalledExactlyOnceWith(requestId);
    });
    expect(mocks.publishBotChatResult).not.toHaveBeenCalled();
  });

  it('does not publish a late result after moving to another PRO room', async () => {
    let resolveResult!: (value: {
      ok: true;
      summary: string;
      addedCount: number;
      playbackChanged: boolean;
    }) => void;
    mocks.requestActiveProRoomBotCommand.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveResult = resolve;
      }),
    );
    enterBotRoom('000001');

    executeCommand({ name: 'bot', args: ['next'], rawArgs: 'next' }, { botRequestId: requestId });
    await vi.waitFor(() => expect(mocks.requestActiveProRoomBotCommand).toHaveBeenCalledOnce());

    enterBotRoom('000002');
    expect(shouldBroadcastCommand(parseCommand('/bot next')!)).toBe(true);
    enterBotRoom('000001');
    expect(shouldBroadcastCommand(parseCommand('/bot next')!)).toBe(false);
    enterBotRoom('000002');
    resolveResult({
      ok: true,
      summary: 'done',
      addedCount: 0,
      playbackChanged: true,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.publishBotChatResult).not.toHaveBeenCalled();
    expect(shouldBroadcastCommand(parseCommand('/bot next')!)).toBe(true);
  });

  it('shows usage without contacting the server for an empty request', () => {
    enterBotRoom();

    expect(executeCommand({ name: 'bot', args: [], rawArgs: '   ' })).toBe(false);

    expect(mocks.requestActiveProRoomBotCommand).not.toHaveBeenCalled();
    expect(mocks.addSystemChatMessage).toHaveBeenCalledOnce();
  });

  it('reports a request made while the BOT is still working as not run', async () => {
    enterBotRoom();
    let finish!: (value: unknown) => void;
    mocks.requestActiveProRoomBotCommand.mockReturnValueOnce(
      new Promise((resolve) => (finish = resolve)),
    );
    executeCommand(parseCommand('/bot first')!, { botRequestId: requestId });
    expect(executeCommand(parseCommand('/bot second')!)).toBe(false);
    expect(mocks.showToast).toHaveBeenLastCalledWith(t('chat.bot_busy'));
    await vi.waitFor(() => expect(mocks.requestActiveProRoomBotCommand).toHaveBeenCalledOnce());
    finish({ ok: true, summary: 'done', addedCount: 0, playbackChanged: false });
    await vi.waitFor(() => expect(mocks.publishBotChatResult).toHaveBeenCalledOnce());
  });
});
