import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { MAX_GUEST_SLOTS, MAX_SYSTEM_AUDIO_DEVICES, MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { t } from '../../i18n/index.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { ConnectedPeer, DataConnection } from '../../types/index.ts';
import type { StandardRoomMemberIdentity } from '../transport/types.ts';
import { isCoordinator } from '../../rooms/authority.ts';
import { STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES } from '../standard-room-authority.ts';
import { JOIN_BOOTSTRAP_TIMEOUT_MS } from '../join-bootstrap.ts';
import { initHeartbeatMonitor, recordPeerHeartbeat } from '../heartbeat-monitor.ts';

const mocks = vi.hoisted(() => ({
  showToast: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../../ui/toast.ts', () => ({
  showToast: mocks.showToast,
}));

// This suite has no document to render a chat row into.
vi.mock('../../ui/chat-render.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui/chat-render.ts')>()),
  addChatMessage: vi.fn(),
}));

vi.mock('../../core/log.ts', () => ({
  log: {
    warn: mocks.warn,
    debug: mocks.debug,
    info: mocks.info,
    error: mocks.error,
  },
}));

import { handleHostIncomingConnection } from '../host.ts';
import { handleData } from '../protocol.ts';
import { registerChatProtocolHandlers } from '../../chat/protocol.ts';
import { muteRoomPeer, slowRoomChat } from '../../chat/moderation.ts';
import { broadcastDeviceList } from '../peer-state.ts';

function makeConn(send: ReturnType<typeof vi.fn>): DataConnection {
  return {
    peer: 'guest-1',
    open: true,
    send,
  } as unknown as DataConnection;
}

function makePeer(conn: DataConnection): ConnectedPeer {
  return {
    id: 'guest-1',
    slot: 1,
    label: '#1 Guest',
    conn,
    isOp: false,
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 1,
    connectionType: 'local',
    lastHeartbeat: 0,
  };
}

beforeEach(() => {
  resetState();
  vi.clearAllMocks();
  setState('network.myId', 'host-1');
});

it('uses a fixed 100-device room ceiling including the host', () => {
  expect(MAX_GUEST_SLOTS).toBe(99);
  expect(getState('network.peerSlots')).toHaveLength(100);
});

function makeSlottedPeer(id: string, slot: number, send: ReturnType<typeof vi.fn>): ConnectedPeer {
  return {
    id,
    slot,
    label: `#${slot} Guest`,
    conn: { peer: id, open: true, send } as unknown as DataConnection,
    isOp: false,
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: slot,
    connectionType: 'local',
    lastHeartbeat: 0,
  };
}

type FiringConn = DataConnection & {
  send: Mock<(data: unknown) => void>;
  close: Mock<() => void>;
  fire: (event: string, ...args: unknown[]) => void;
};

function makeIncomingConn(peerId: string): FiringConn {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    peer: peerId,
    open: true,
    send: vi.fn<(data: unknown) => void>(),
    close: vi.fn<() => void>(),
    on(event: string, cb: (...args: unknown[]) => void) {
      const list = handlers.get(event) ?? [];
      list.push(cb);
      handlers.set(event, list);
    },
    fire(event: string, ...args: unknown[]) {
      for (const cb of [...(handlers.get(event) ?? [])]) cb(...args);
    },
  } as unknown as FiringConn;
}

const BOOTSTRAP_ID_A = '12345678-1234-4abc-8def-1234567890ab';
const BOOTSTRAP_ID_B = '87654321-4321-4cba-9fed-ba0987654321';

function joinBootstrapHello(bootstrapId = BOOTSTRAP_ID_A) {
  return {
    type: MSG.JOIN_BOOTSTRAP_HELLO,
    version: 1 as const,
    bootstrapId,
  };
}

function joinBootstrapApplied(bootstrapId = BOOTSTRAP_ID_A) {
  return {
    type: MSG.JOIN_BOOTSTRAP_APPLIED,
    version: 1 as const,
    bootstrapId,
  };
}

function installStandardBootstrapResponder(
  expectedConn: FiringConn,
  onBootstrap?: () => void,
): () => void {
  return bus.on('network:peer-bootstrap', (conn, send, acknowledge) => {
    if (conn !== expectedConn) return;
    onBootstrap?.();
    const sent =
      send({
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 0,
        currentQueueItemId: null,
        bootstrap: true,
      }) &&
      send({ type: MSG.REPEAT_MODE, value: 0, _bootstrap: true }) &&
      send({ type: MSG.SHUFFLE_MODE, value: false, _bootstrap: true });
    acknowledge(sent);
  });
}

function completeStandardJoin(conn: FiringConn, bootstrapId = BOOTSTRAP_ID_A): void {
  const stopBootstrap = installStandardBootstrapResponder(conn);
  try {
    conn.fire('open');
    conn.fire('data', joinBootstrapHello(bootstrapId));
    conn.fire('data', joinBootstrapApplied(bootstrapId));
  } finally {
    stopBootstrap();
  }
}

function verifiedIdentity(
  memberId = 'member_abcdefghijklmnopqrstuv',
  nickname = 'Minsu',
  memberDisplayNumber = 1,
): StandardRoomMemberIdentity {
  return {
    memberId,
    memberDisplayNumber,
    nickname,
    isAuthenticated: true,
  };
}

function makeVerifiedIncomingConn(
  peerId: string,
  identity: StandardRoomMemberIdentity = verifiedIdentity(),
): FiringConn {
  const conn = makeIncomingConn(peerId);
  conn.roomIdentity = identity;
  return conn;
}

function setAuthenticatedPhysicalHost(identity: StandardRoomMemberIdentity): void {
  setState('network.appRole', 'host');
  setState('network.myDeviceLabel', identity.nickname);
  setState('network.myMemberId', identity.memberId);
  setState('network.myMemberDisplayNumber', identity.memberDisplayNumber);
  setState('network.myMemberAuthenticated', true);
}

function sentDeviceLists(send: Mock<(data: unknown) => void>): string[][] {
  return send.mock.calls
    .map(([frame]) => frame as { type?: string; list?: Array<{ id: string }> })
    .filter((frame) => frame.type === MSG.DEVICE_LIST_UPDATE)
    .map((frame) => (frame.list ?? []).map((device) => device.id));
}

describe('chat mutes by person', () => {
  const MINSU = 'member_abcdefghijklmnopqrstuv';
  const JISU = 'member_zyxwvutsrqponmlkjihgfe';

  beforeEach(() => {
    vi.useFakeTimers();
    setState('network.myId', `host-${crypto.randomUUID()}`);
    setState('network.appRole', 'host');
    registerChatProtocolHandlers();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  function join(peerId: string, memberId?: string): FiringConn {
    const conn = memberId
      ? makeVerifiedIncomingConn(peerId, verifiedIdentity(memberId, memberId.slice(-4)))
      : makeIncomingConn(peerId);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    return conn;
  }

  let messageTime = 0;
  /** Whether what this device says in the chat reaches the others. */
  async function canChat(conn: FiringConn): Promise<boolean> {
    const relay = vi.fn();
    const stop = bus.on('network:broadcast-except', relay);
    messageTime += 1;
    await handleData({ type: MSG.CHAT, text: 'hi', ts: messageTime }, conn);
    stop();
    return relay.mock.calls.length > 0;
  }

  /** What the last frame about its own mute told a device. */
  function lastMuteState(conn: FiringConn): boolean | null {
    const states = conn.send.mock.calls
      .map(([frame]) => frame as { type: string; targetId?: string; chatMuted?: boolean })
      .filter((frame) => frame.type === MSG.WELCOME || frame.targetId === conn.peer)
      .map((frame) =>
        frame.type === MSG.WELCOME ? !!frame.chatMuted : frame.type === MSG.CHAT_MUTE,
      );
    return states.at(-1) ?? null;
  }

  function mute(peerId: string, on = true): void {
    muteRoomPeer({ peerId, label: 'Minsu' }, on);
  }

  it('mutes and unmutes every device of the account and nobody else', async () => {
    const phone = join('minsu-phone', MINSU);
    const laptop = join('minsu-laptop', MINSU);
    const jisu = join('jisu', JISU);

    mute('minsu-phone');
    expect([await canChat(phone), await canChat(laptop), await canChat(jisu)]).toEqual([
      false,
      false,
      true,
    ]);
    expect([phone, laptop, jisu].map(lastMuteState)).toEqual([true, true, false]);

    // Either device stands for the person.
    mute('minsu-laptop', false);
    expect([await canChat(phone), await canChat(laptop)]).toEqual([true, true]);
    expect([phone, laptop].map(lastMuteState)).toEqual([false, false]);
  });

  it('says the mute once in each chat', () => {
    const phone = join('minsu-phone', MINSU);
    const laptop = join('minsu-laptop', MINSU);

    mute('minsu-phone');

    for (const conn of [phone, laptop]) {
      const lines = conn.send.mock.calls
        .map(([frame]) => frame as { type: string; silent?: boolean })
        .filter((frame) => frame.type === MSG.CHAT_MUTE && !frame.silent);
      expect(lines).toHaveLength(1);
    }
  });

  it('reaches every device when the nickname is long emoji', async () => {
    const nickname = '\u{1f3b5}'.repeat(20);
    const phone = makeVerifiedIncomingConn('minsu-phone', verifiedIdentity(MINSU, nickname));
    const laptop = makeVerifiedIncomingConn('minsu-laptop', verifiedIdentity(MINSU, nickname));
    for (const conn of [phone, laptop]) {
      handleHostIncomingConnection(conn);
      completeStandardJoin(conn);
    }
    const jisu = join('jisu', JISU);

    for (const on of [true, false]) {
      muteRoomPeer({ peerId: 'minsu-phone', label: nickname }, on);
      expect([await canChat(phone), await canChat(laptop)]).toEqual([!on, !on]);
    }

    const frames = [phone, laptop, jisu].flatMap((conn) =>
      conn.send.mock.calls
        .map(([frame]) => frame as Record<string, unknown>)
        .filter((frame) => frame.type === MSG.CHAT_MUTE || frame.type === MSG.CHAT_UNMUTE),
    );
    // On and off: a line for each of the three devices, and a silent frame for the laptop.
    expect(frames).toHaveLength(8);
    for (const frame of frames) {
      expect(frame.targetLabel).toBe('\u{1f3b5}'.repeat(15));
    }
  });

  it('keeps the mute of an account that leaves and comes back, and of a new device of it', async () => {
    join('minsu-phone', MINSU).fire('close');
    const phone = join('minsu-phone-2', MINSU);
    mute('minsu-phone-2');
    phone.fire('close');

    const back = join('minsu-phone-3', MINSU);
    const laptop = join('minsu-laptop', MINSU);

    expect([await canChat(back), await canChat(laptop)]).toEqual([false, false]);
    expect([back, laptop].map(lastMuteState)).toEqual([true, true]);
  });

  it('keeps the mute of a device without an account while it reconnects', async () => {
    join('guest-a').fire('close');
    const other = join('guest-b');
    const guest = join('guest-a');
    mute('guest-a');
    guest.fire('close');

    const back = join('guest-a');
    expect([await canChat(back), await canChat(other)]).toEqual([false, true]);
    expect(lastMuteState(back)).toBe(true);
  });

  it('tells a device whose account becomes known after it is in', async () => {
    const phone = join('minsu-phone', MINSU);
    mute('minsu-phone');
    const laptop = join('laptop');
    expect(await canChat(laptop)).toBe(true);

    laptop.fire('identity', verifiedIdentity(MINSU));

    expect(await canChat(laptop)).toBe(false);
    expect([phone, laptop].map(lastMuteState)).toEqual([true, true]);
  });

  it('does not lift a mute when the person signs in or out', async () => {
    const guest = join('guest-a');
    mute('guest-a');
    guest.fire('identity', verifiedIdentity(MINSU));
    expect(await canChat(guest)).toBe(false);
    guest.fire('identity', null, 'explicit');
    expect(await canChat(guest)).toBe(false);

    guest.fire('identity', verifiedIdentity(MINSU));
    mute('guest-a', false);
    guest.fire('identity', null, 'explicit');
    expect(await canChat(guest)).toBe(true);
    expect(lastMuteState(guest)).toBe(false);
  });

  it('brings a whisper to every device of the person', async () => {
    const phone = join('minsu-phone', MINSU);
    const laptop = join('minsu-laptop', MINSU);
    const jisu = join('jisu', JISU);
    const whispers = (conn: FiringConn): unknown[] =>
      conn.send.mock.calls
        .map(([frame]) => frame as { type: string; text?: string })
        .filter((frame) => frame.type === MSG.CHAT_WHISPER)
        .map((frame) => frame.text);

    await handleData(
      {
        type: MSG.CHAT_WHISPER,
        senderId: 'jisu',
        senderLabel: 'Jisu',
        targetId: 'minsu-phone',
        text: 'psst',
        ts: 1,
        joinOrder: 3,
      },
      jisu,
    );

    expect([phone, laptop, jisu].map(whispers)).toEqual([['psst'], ['psst'], []]);
  });
});

describe('slow mode on the host', () => {
  const MINSU = 'member_abcdefghijklmnopqrstuv';
  let text = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    setState('network.myId', `host-${crypto.randomUUID()}`);
    setState('network.appRole', 'host');
    registerChatProtocolHandlers();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  function enter(peerId: string, memberId?: string): FiringConn {
    const conn = memberId
      ? makeVerifiedIncomingConn(peerId, verifiedIdentity(memberId))
      : makeIncomingConn(peerId);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    return conn;
  }

  async function say(conn: FiringConn): Promise<boolean> {
    const relay = vi.fn();
    const stop = bus.on('network:broadcast-except', relay);
    text += 1;
    await handleData({ type: MSG.CHAT, text: `line ${text}`, ts: text }, conn);
    stop();
    return relay.mock.calls.length > 0;
  }

  function waits(conn: FiringConn): unknown[] {
    return conn.send.mock.calls
      .map(([frame]) => frame as { i18nKey?: string; i18nParams?: { sec: number } })
      .filter((frame) => frame.i18nKey === 'chat.cmd_slowmode_wait')
      .map((frame) => frame.i18nParams?.sec);
  }

  it('holds an account to it after a reload and on another device, and nobody else', async () => {
    slowRoomChat(30);
    const phone = enter('slow-phone', MINSU);
    expect(await say(phone)).toBe(true);
    phone.fire('close');

    vi.advanceTimersByTime(10_000);
    const reloaded = enter('slow-phone-2', MINSU);
    const laptop = enter('slow-laptop', MINSU);
    const other = enter('slow-other');
    expect([await say(reloaded), await say(laptop), await say(other)]).toEqual([
      false,
      false,
      true,
    ]);
    expect([reloaded, laptop, other].map(waits)).toEqual([[20], [20], []]);

    // A refused message does not start the wait over.
    vi.advanceTimersByTime(20_000);
    expect(await say(laptop)).toBe(true);
    expect(await say(reloaded)).toBe(false);
  });

  it('takes a message that comes a moment early because the one before it was late', async () => {
    slowRoomChat(10);
    const guest = enter('slow-guest');
    expect(await say(guest)).toBe(true);
    vi.advanceTimersByTime(9_000);
    expect(await say(guest)).toBe(true);
    expect(waits(guest)).toEqual([]);

    slowRoomChat(1);
    vi.advanceTimersByTime(400);
    expect(await say(guest)).toBe(false);
  });

  it('leaves administrators out, and everybody once it is off', async () => {
    slowRoomChat(30);
    const guest = enter('slow-guest-2');
    bus.emit('network:toggle-operator', 'slow-guest-2');
    expect([await say(guest), await say(guest)]).toEqual([true, true]);
    bus.emit('network:toggle-operator', 'slow-guest-2');
    expect(await say(guest)).toBe(false);
    slowRoomChat(0);
    expect(await say(guest)).toBe(true);
  });
});

describe('departure toasts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setState('setup.sessionStarted', true);
    mocks.showToast.mockClear();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  function joinMembers(count: number): FiringConn[] {
    return Array.from({ length: count }, (_, index) => {
      const conn = makeIncomingConn(`guest-${index}`);
      handleHostIncomingConnection(conn);
      completeStandardJoin(conn);
      return conn;
    });
  }
  const toasts = () => mocks.showToast.mock.calls.map(([text]) => text);

  it('names one leaving device and says nothing more about it', () => {
    const [conn] = joinMembers(1);
    const label = getState('network.connectedPeers')[0]?.label;
    conn.fire('close');
    vi.advanceTimersByTime(10_000);
    expect(toasts()).toEqual([t('toast.device_disconnected', { name: label ?? '' })]);
  });

  it('counts the devices that leave right after the first in one toast at a time', () => {
    const conns = joinMembers(9);
    mocks.showToast.mockClear();
    conns[0].fire('close');
    for (const conn of conns.slice(1, 5)) {
      vi.advanceTimersByTime(250);
      conn.fire('close');
    }
    conns[5].fire('error', new Error('transport lost'));
    expect(toasts()).toHaveLength(1);
    vi.advanceTimersByTime(1_000);
    conns[6].fire('close');
    conns[7].fire('close');
    vi.advanceTimersByTime(10_000);
    expect(toasts().slice(1)).toEqual([
      t('toast.devices_disconnected', { count: 6 }),
      t('toast.devices_disconnected', { count: 8 }),
    ]);

    // After a quiet moment a leaving device is named again.
    const lastLabel = getState('network.connectedPeers')[0]?.label ?? '';
    conns[8].fire('close');
    vi.advanceTimersByTime(10_000);
    expect(toasts().slice(3)).toEqual([t('toast.device_disconnected', { name: lastLabel })]);
  });
});

describe('device list publication', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  function joinMember(peerId: string): FiringConn {
    const conn = makeIncomingConn(peerId);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    return conn;
  }

  it('dates a joined device on the clock the heartbeat monitor reads', () => {
    vi.advanceTimersByTime(3_000);
    joinMember('guest-member');
    expect(getState('network.connectedPeers')[0]?.lastHeartbeat).toBe(performance.now());
  });

  it('tells the room once about several joins and each new device at once about itself', () => {
    const member = joinMember('guest-member');
    vi.advanceTimersByTime(1_000);
    member.send.mockClear();
    const hostLists = vi.fn();
    const stop = bus.on('network:device-list', hostLists);
    try {
      const joined = ['guest-a', 'guest-b', 'guest-c'].map((peerId) => {
        const conn = joinMember(peerId);
        expect(sentDeviceLists(conn.send)).toHaveLength(1);
        expect(sentDeviceLists(conn.send)[0]).toContain(peerId);
        // Signaling repeats the identity it admitted the device with.
        conn.fire('identity', null);
        vi.advanceTimersByTime(50);
        return conn;
      });
      expect(sentDeviceLists(member.send)).toEqual([]);

      vi.advanceTimersByTime(50);
      const everyone = ['host-1', 'guest-member', 'guest-a', 'guest-b', 'guest-c'];
      expect(sentDeviceLists(member.send)).toEqual([everyone]);
      for (const conn of joined) expect(sentDeviceLists(conn.send).at(-1)).toEqual(everyone);
      expect(hostLists).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1_000);
      expect(sentDeviceLists(member.send)).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it('gives a device its connection type before file routing starts and tells the room later', async () => {
    const member = joinMember('guest-member');
    await vi.advanceTimersByTimeAsync(20_000);
    member.send.mockClear();
    const conn = makeIncomingConn('guest-typed');
    conn.peerConnection = {
      sctp: {
        transport: {
          iceTransport: {
            getSelectedCandidatePair: () => ({
              local: { type: 'host' },
              remote: { type: 'host' },
            }),
          },
        },
      },
    } as unknown as RTCPeerConnection;
    const typesAtRouting: unknown[] = [];
    const stop = bus.on('orchestrator:peer-type-detected', (peerId) => {
      const last = conn.send.mock.calls
        .map(([frame]) => frame as { type?: string; list?: Array<Record<string, unknown>> })
        .filter((frame) => frame.type === MSG.DEVICE_LIST_UPDATE)
        .at(-1);
      typesAtRouting.push(last?.list?.find((device) => device.id === peerId)?.connectionType);
    });
    try {
      handleHostIncomingConnection(conn);
      completeStandardJoin(conn);
      await vi.advanceTimersByTimeAsync(0);
      expect(typesAtRouting).toEqual(['local']);
      expect(sentDeviceLists(member.send)).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(sentDeviceLists(member.send)).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it('publishes a departure at once, together with a join that was still waiting', () => {
    const member = joinMember('guest-member');
    const leaving = joinMember('guest-leaving');
    vi.advanceTimersByTime(1_000);
    member.send.mockClear();

    joinMember('guest-new');
    leaving.fire('close');
    expect(sentDeviceLists(member.send)).toEqual([['host-1', 'guest-member', 'guest-new']]);
    vi.advanceTimersByTime(1_000);
    expect(sentDeviceLists(member.send)).toHaveLength(1);
  });

  it('publishes a changed identity at once and stays quiet for an unchanged one', () => {
    const member = joinMember('guest-member');
    const signedIn = joinMember('guest-signed-in');
    vi.advanceTimersByTime(1_000);
    member.send.mockClear();

    signedIn.fire('identity', verifiedIdentity());
    expect(sentDeviceLists(member.send)).toHaveLength(1);
    signedIn.fire('identity', verifiedIdentity());
    expect(sentDeviceLists(member.send)).toHaveLength(1);
    signedIn.fire('identity', null, 'expired');
    expect(sentDeviceLists(member.send)).toHaveLength(2);
  });

  it('answers a repeated sign-in with the list for that device alone', () => {
    const member = joinMember('guest-member');
    const signedIn = joinMember('guest-signed-in');
    signedIn.fire('identity', verifiedIdentity());
    vi.advanceTimersByTime(1_000);
    member.send.mockClear();
    signedIn.send.mockClear();

    signedIn.fire('identity', verifiedIdentity());

    expect(sentDeviceLists(signedIn.send)).toEqual([['host-1', 'guest-member', 'guest-signed-in']]);
    expect(sentDeviceLists(member.send)).toEqual([]);
  });

  it('drops a waiting list when its room is gone', () => {
    joinMember('guest-member');
    const hostLists = vi.fn();
    const stop = bus.on('network:device-list', hostLists);
    try {
      setState('network.myId', null);
      vi.advanceTimersByTime(1_000);
      expect(hostLists).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });
});

describe('duplicate guest connection handoff', () => {
  it('publishes a recovered selected ICE path in both local and remote directions', async () => {
    const conn = makeIncomingConn('guest-migrating');
    let remoteType = 'host';
    conn.peerConnection = {
      sctp: {
        transport: {
          iceTransport: {
            getSelectedCandidatePair: () => ({
              local: { type: 'host' },
              remote: { type: remoteType },
            }),
          },
        },
      },
    } as unknown as RTCPeerConnection;
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    await vi.advanceTimersByTimeAsync(0);
    expect(getState('network.connectedPeers')[0]?.connectionType).toBe('local');
    conn.send.mockClear();
    remoteType = 'srflx';
    conn.fire('ice-recovered');
    expect(getState('network.connectedPeers')[0]?.connectionType).toBe('unknown');
    await vi.advanceTimersByTimeAsync(1_600);
    expect(getState('network.connectedPeers')[0]?.connectionType).toBe('remote');
    expect(
      conn.send.mock.calls.some(
        ([frame]) => (frame as { type?: string }).type === MSG.DEVICE_LIST_UPDATE,
      ),
    ).toBe(true);
    remoteType = 'host';
    conn.fire('ice-recovered');
    await vi.advanceTimersByTimeAsync(0);
    expect(getState('network.connectedPeers')[0]?.connectionType).toBe('local');
  });

  it('announces ICE recovery only for the exact active connection', async () => {
    const recovered: DataConnection[] = [];
    const stop = bus.on('network:peer-ice-recovered', (conn) => recovered.push(conn));
    const first = makeIncomingConn('guest-recovering');
    const replacement = makeIncomingConn('guest-recovering');
    try {
      handleHostIncomingConnection(first);
      first.fire('ice-recovered');
      handleHostIncomingConnection(replacement);
      first.fire('ice-recovered');
      replacement.fire('ice-recovered');
      replacement.open = false;
      replacement.fire('ice-recovered');
      await vi.advanceTimersByTimeAsync(1_600);
    } finally {
      stop();
    }
    expect(recovered).toEqual([first, replacement]);
  });

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  it('replaces the active connection through a reconnect storm and ignores stale closes', () => {
    const disconnected = vi.fn();
    const replaced = vi.fn();
    bus.on('network:peer-disconnected', disconnected);
    bus.on('network:peer-connection-replaced', replaced);

    const first = makeIncomingConn('guest-re');
    const second = makeIncomingConn('guest-re');
    const third = makeIncomingConn('guest-re');
    handleHostIncomingConnection(first);
    handleHostIncomingConnection(second);
    handleHostIncomingConnection(third);

    expect(first.send).toHaveBeenCalledWith({ type: MSG.FORCE_CLOSE_DUPLICATE });
    expect(second.send).toHaveBeenCalledWith({ type: MSG.FORCE_CLOSE_DUPLICATE });
    expect(first.close).toHaveBeenCalled();
    expect(second.close).toHaveBeenCalled();

    // Browsers can deliver the replaced connections' close/error events late —
    // they must not tear down the record now bound to the live connection or
    // surface a false connection-failed toast.
    first.fire('close');
    first.fire('error', new Error('late close error'));
    second.fire('close');
    second.fire('error', new Error('late close error'));

    expect(disconnected).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(replaced).toHaveBeenNthCalledWith(1, 'guest-re');
    expect(replaced).toHaveBeenNthCalledWith(2, 'guest-re');
    const records = getState('network.connectedPeers').filter((p) => p.id === 'guest-re');
    expect(records).toHaveLength(1);
    expect(records[0].conn).toBe(third);
    expect(getState('network.activeHostConnByPeerId').get('guest-re')).toBe(third);
    // The slot follows the peer id across the storm instead of leaking one per attempt.
    expect(getState('network.peerSlotByPeerId').get('guest-re')).toBe(1);
    expect(getState('network.peerSlots').filter((s) => s === 'guest-re')).toHaveLength(1);
    expect(third.close).not.toHaveBeenCalled();
  });

  it('does not bootstrap a replaced connection whose open event arrives late', () => {
    const bootstrapped: DataConnection[] = [];
    const connected: DataConnection[] = [];
    const stopBootstrap = bus.on('network:peer-bootstrap', (conn) => bootstrapped.push(conn));
    const stopConnected = bus.on('network:peer-connected', (conn) => connected.push(conn));
    const first = makeIncomingConn('guest-late-open');
    const replacement = makeIncomingConn('guest-late-open');

    try {
      handleHostIncomingConnection(first);
      handleHostIncomingConnection(replacement);
      first.fire('open');
      expect(bootstrapped).toEqual([]);
      expect(connected).toEqual([]);

      completeStandardJoin(replacement);
    } finally {
      stopBootstrap();
      stopConnected();
    }

    expect(bootstrapped).toEqual([replacement]);
    expect(connected).toEqual([replacement]);
  });

  it('announces a join once in chat without a duplicate toast when a connection is replaced', () => {
    setState('setup.sessionStarted', true);
    const systemMessages: string[] = [];
    const stop = bus.on('chat:system-message', (text) => systemMessages.push(text));
    const first = makeIncomingConn('guest-rejoin');
    const replacement = makeIncomingConn('guest-rejoin');

    try {
      handleHostIncomingConnection(first);
      completeStandardJoin(first);
      handleHostIncomingConnection(replacement);
      completeStandardJoin(replacement, BOOTSTRAP_ID_B);
    } finally {
      stop();
    }

    expect(systemMessages).toHaveLength(1);
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('still announces the first join when a stalled pre-open connection is replaced', () => {
    const systemMessages: string[] = [];
    const stop = bus.on('chat:system-message', (text) => systemMessages.push(text));
    const stalled = makeIncomingConn('guest-stalled');
    const replacement = makeIncomingConn('guest-stalled');

    try {
      handleHostIncomingConnection(stalled);
      handleHostIncomingConnection(replacement);
      completeStandardJoin(replacement);
    } finally {
      stop();
    }

    expect(systemMessages).toHaveLength(1);
  });

  it('keeps only an allowlisted coarse platform from untrusted connection metadata', () => {
    const ios = makeIncomingConn('guest-ios');
    (ios as unknown as { metadata: unknown }).metadata = {
      devicePlatform: 'ios',
      userAgent: 'must-not-enter-room-state',
    };
    const invalid = makeIncomingConn('guest-invalid-platform');
    (invalid as unknown as { metadata: unknown }).metadata = { devicePlatform: 'freebsd' };

    handleHostIncomingConnection(ios);
    handleHostIncomingConnection(invalid);

    expect(
      getState('network.connectedPeers').find((peer) => peer.id === 'guest-ios')?.devicePlatform,
    ).toBe('ios');
    expect(
      getState('network.connectedPeers').find((peer) => peer.id === 'guest-invalid-platform')
        ?.devicePlatform,
    ).toBe('other');
    expect(getState('network.connectedPeers')).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ userAgent: expect.anything() })]),
    );
  });

  it('rejects a connection over capacity with SESSION_FULL and a deferred close, leaving no record', () => {
    const ids = Array.from({ length: MAX_GUEST_SLOTS }, (_, index) => `g${index + 1}`);
    setState('network.peerSlots', [null, ...ids]);
    setState('network.peerSlotByPeerId', new Map(ids.map((id, index) => [id, index + 1])));
    setState(
      'network.connectedPeers',
      ids.map((id, index) => makeSlottedPeer(id, index + 1, vi.fn())),
    );

    const overflow = makeIncomingConn('guest-overflow');
    handleHostIncomingConnection(overflow);

    // The exact frame: only the key, which every guest on the 789 build floor
    // translates in its own language (Phase 5.5 train 3 stopped sending the
    // host-language `message`).
    expect(overflow.send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.SESSION_FULL,
      i18nKey: 'network.session_full_detail',
    });
    // Close is deferred so the rejection frame can flush first.
    expect(overflow.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(overflow.close).toHaveBeenCalledTimes(1);

    expect(getState('network.connectedPeers')).toHaveLength(MAX_GUEST_SLOTS);
    expect(getState('network.activeHostConnByPeerId').has('guest-overflow')).toBe(false);
    expect(getState('network.peerLabels')['guest-overflow']).toBeUndefined();
  });

  it('rejects a connection with SESSION_FULL and an immediate close when another peer holds every slot, leaving no record', () => {
    // Fewer connected peers than the ceiling, but no free presentation slot.
    const holders = Array.from({ length: MAX_GUEST_SLOTS }, (_, index) => `holder-${index + 1}`);
    setState('network.peerSlots', [null, ...holders]);
    setState('network.peerSlotByPeerId', new Map(holders.map((id, index) => [id, index + 1])));

    const unslotted = makeIncomingConn('guest-unslotted');
    handleHostIncomingConnection(unslotted);

    expect(unslotted.send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.SESSION_FULL,
      i18nKey: 'network.session_full_detail',
    });
    expect(unslotted.close).toHaveBeenCalledTimes(1);
    expect(unslotted.send.mock.invocationCallOrder[0]).toBeLessThan(
      unslotted.close.mock.invocationCallOrder[0]!,
    );

    expect(getState('network.connectedPeers')).toEqual([]);
    expect(getState('network.activeHostConnByPeerId').has('guest-unslotted')).toBe(false);
    expect(getState('network.peerLabels')['guest-unslotted']).toBeUndefined();
    expect(getState('network.peerSlotByPeerId').has('guest-unslotted')).toBe(false);
  });

  it('rejects a connection with SESSION_FULL and an immediate close when the room fills while its slot is assigned, leaving no record', () => {
    const racing = Array.from({ length: MAX_GUEST_SLOTS }, (_, index) =>
      makeSlottedPeer(`racing-${index + 1}`, index + 1, vi.fn()),
    );
    let filled = false;
    // Label assignment publishes synchronously; concurrent joins fill the room
    // between the slot allocation and the re-check before this peer is added.
    const stop = bus.on('state:network.peerLabels', () => {
      if (filled) return;
      filled = true;
      setState('network.connectedPeers', racing);
    });
    const late = makeIncomingConn('guest-late');
    try {
      handleHostIncomingConnection(late);
    } finally {
      stop();
    }

    expect(filled).toBe(true);
    expect(late.send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.SESSION_FULL,
      i18nKey: 'network.session_full_detail',
    });
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(late.send.mock.invocationCallOrder[0]).toBeLessThan(
      late.close.mock.invocationCallOrder[0]!,
    );

    expect(getState('network.connectedPeers')).toEqual(racing);
    expect(getState('network.activeHostConnByPeerId').has('guest-late')).toBe(false);
    expect(getState('network.peerLabels')['guest-late']).toBeUndefined();
    expect(getState('network.peerSlotByPeerId').has('guest-late')).toBe(false);
  });

  it('suppresses the transient connection toast when the fifth device ends system audio', () => {
    const ids = ['guest-1', 'guest-2', 'guest-3'];
    const slots = [...getState('network.peerSlots')];
    for (const [index, id] of ids.entries()) slots[index + 1] = id;
    setState('network.peerSlots', slots);
    setState('network.peerSlotByPeerId', new Map(ids.map((id, index) => [id, index + 1])));
    setState(
      'network.connectedPeers',
      ids.map((id, index) => makeSlottedPeer(id, index + 1, vi.fn())),
    );
    setState('playback.mode', 'system-audio');

    const fifthDevice = makeIncomingConn('guest-4');
    handleHostIncomingConnection(fifthDevice);
    completeStandardJoin(fifthDevice);

    expect(getState('network.connectedPeers')).toHaveLength(MAX_SYSTEM_AUDIO_DEVICES);
    expect(mocks.showToast).not.toHaveBeenCalled();
  });
});

describe('account-grouped presence announcements', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setState('setup.sessionStarted', true);
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  it('announces only the first join and last departure across the same account devices', () => {
    const systemMessages: string[] = [];
    const stop = bus.on('chat:system-message', (text) => systemMessages.push(text));
    const first = makeVerifiedIncomingConn('minsu-phone');
    const second = makeVerifiedIncomingConn('minsu-laptop');

    try {
      handleHostIncomingConnection(first);
      completeStandardJoin(first);
      handleHostIncomingConnection(second);
      completeStandardJoin(second, BOOTSTRAP_ID_B);

      expect(systemMessages).toHaveLength(1);
      first.fire('close');
      expect(systemMessages).toHaveLength(1);
      second.fire('close');
      expect(systemMessages).toHaveLength(2);
    } finally {
      stop();
    }
  });

  it('does not announce a guest device when the physical host already represents that account', () => {
    const identity = verifiedIdentity();
    setState('network.appRole', 'host');
    setState('network.myDeviceLabel', identity.nickname);
    setState('network.myMemberId', identity.memberId);
    setState('network.myMemberDisplayNumber', identity.memberDisplayNumber);
    setState('network.myMemberAuthenticated', true);
    const systemMessages: string[] = [];
    const stop = bus.on('chat:system-message', (text) => systemMessages.push(text));
    const secondDevice = makeVerifiedIncomingConn('host-account-phone', identity);

    try {
      handleHostIncomingConnection(secondDevice);
      completeStandardJoin(secondDevice);
      secondDevice.fire('close');
    } finally {
      stop();
    }

    expect(systemMessages).toEqual([]);
  });

  it('keeps physical slots while account rows use the first device slot', () => {
    const minsu = [0, 1, 2].map((index) =>
      makeVerifiedIncomingConn(
        `minsu-${index}`,
        verifiedIdentity('member_abcdefghijklmnopqrstuv', 'Minsu', 1),
      ),
    );
    const jisu = [0, 1].map((index) =>
      makeVerifiedIncomingConn(
        `jisu-${index}`,
        verifiedIdentity('member_zyxwvutsrqponmlkjihgfe', 'Jisu', 4),
      ),
    );
    const anonymous = makeIncomingConn('anonymous-6');
    setState('network.myId', 'host-with-six-devices');

    for (const conn of [...minsu, ...jisu, anonymous]) {
      handleHostIncomingConnection(conn);
      completeStandardJoin(conn);
    }

    const peers = getState('network.connectedPeers');
    expect(peers.map((peer) => peer.slot)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(peers.map((peer) => peer.memberDisplayNumber)).toEqual([1, 1, 1, 4, 4, 6]);
    expect(peers.at(-1)?.label).toBe('Peer 6');
  });
});

describe('one number for one person', () => {
  const MINSU = 'member_abcdefghijklmnopqrstuv';
  const JISU = 'member_zyxwvutsrqponmlkjihgfe';

  beforeEach(() => {
    vi.useFakeTimers();
    setState('network.myId', `host-${crypto.randomUUID()}`);
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  function join(conn: FiringConn): FiringConn {
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    return conn;
  }

  function people(): Record<string, [number: number | undefined, label: string]> {
    return Object.fromEntries(
      getState('network.connectedPeers').map((peer) => [
        peer.id,
        [peer.memberDisplayNumber, peer.label],
      ]),
    );
  }

  it('does not give an account the number an anonymous device already has', () => {
    join(makeIncomingConn('guest-a'));
    // Signaling counts only what it sees; the host has the last word.
    join(makeVerifiedIncomingConn('minsu', verifiedIdentity(MINSU, 'Minsu', 1)));

    expect(people()).toEqual({ 'guest-a': [1, 'Peer 1'], minsu: [2, 'Minsu'] });
  });

  it('names an anonymous device after its own number when an account has its seat number', () => {
    join(makeVerifiedIncomingConn('minsu', verifiedIdentity(MINSU, 'Minsu', 2)));
    join(makeIncomingConn('guest-a'));

    expect(people()).toEqual({ minsu: [2, 'Minsu'], 'guest-a': [1, 'Peer 1'] });
    expect(getState('network.connectedPeers').map((peer) => peer.slot)).toEqual([1, 2]);
  });

  it('keeps the number of a person who signs in and out in the room', () => {
    join(makeIncomingConn('guest-a'));
    const conn = join(makeIncomingConn('guest-b'));

    conn.fire('identity', verifiedIdentity(MINSU, 'Minsu', 1));
    expect(people()['guest-b']).toEqual([2, 'Minsu']);
    conn.fire('identity', null, 'explicit');
    expect(people()['guest-b']).toEqual([2, 'Peer 2']);
  });

  it('splits and joins the number when one of two devices signs out and in again', () => {
    join(makeVerifiedIncomingConn('minsu-a', verifiedIdentity(MINSU, 'Minsu', 1)));
    const second = join(makeVerifiedIncomingConn('minsu-b', verifiedIdentity(MINSU, 'Minsu', 1)));
    expect(people()).toMatchObject({ 'minsu-a': [1, 'Minsu'], 'minsu-b': [1, 'Minsu'] });

    second.fire('identity', null, 'explicit');
    expect(people()['minsu-b']).toEqual([2, 'Peer 2']);
    second.fire('identity', verifiedIdentity(MINSU, 'Minsu', 1));
    expect(people()['minsu-b']).toEqual([1, 'Minsu']);
  });

  it('gives a returning account its number back unless somebody took it', () => {
    join(makeIncomingConn('guest-a'));
    const minsu = join(makeVerifiedIncomingConn('minsu-a', verifiedIdentity(MINSU, 'Minsu', 1)));
    join(makeVerifiedIncomingConn('jisu', verifiedIdentity(JISU, 'Jisu', 3)));
    minsu.fire('close');

    join(makeVerifiedIncomingConn('minsu-b', verifiedIdentity(MINSU, 'Minsu', 1)));

    expect(people()).toMatchObject({ jisu: [3, 'Jisu'], 'minsu-b': [2, 'Minsu'] });
  });

  it('does not give the number of somebody who just left to the next person', () => {
    const first = join(makeIncomingConn('guest-a'));
    join(makeIncomingConn('guest-b'));
    first.fire('close');

    join(makeIncomingConn('guest-c'));
    expect(people()).toEqual({ 'guest-b': [2, 'Peer 2'], 'guest-c': [3, 'Peer 3'] });

    vi.advanceTimersByTime(10 * 60_000);
    join(makeIncomingConn('guest-d'));
    expect(people()['guest-d']).toEqual([1, 'Peer 1']);
  });

  it('gives a device that reconnects its own number back', () => {
    const first = join(makeIncomingConn('guest-a'));
    join(makeIncomingConn('guest-b'));
    first.fire('close');
    join(makeIncomingConn('guest-c'));

    join(makeIncomingConn('guest-a'));

    expect(people()['guest-a']).toEqual([1, 'Peer 1']);
  });

  /** A connection of the tab whose visit has this key, as the guest page announces it. */
  function makeVisitConn(peerId: string, visitKey: unknown): FiringConn {
    return Object.assign(makeIncomingConn(peerId), {
      metadata: { devicePlatform: 'ios', visitKey },
    });
  }

  it('gives a tab that reloads its own number back, and nobody else', () => {
    const visit = 'a'.repeat(32);
    join(makeVisitConn('before-reload', visit)).fire('close');
    join(makeVisitConn('stranger', 'b'.repeat(32)));

    join(makeVisitConn('after-reload', visit));

    expect(people()).toEqual({ stranger: [2, 'Peer 2'], 'after-reload': [1, 'Peer 1'] });
  });

  it('gives a tab the number it had last when two are kept for it', () => {
    const visit = 'a'.repeat(32);
    const lost = join(makeVisitConn('lost-connection', visit));
    // Back before the host sees that the first connection is gone.
    const second = join(makeVisitConn('second-connection', visit));
    expect(people()['second-connection']).toEqual([2, 'Peer 2']);
    lost.fire('close');
    second.fire('close');

    join(makeVisitConn('after-reload', visit));

    expect(people()).toEqual({ 'after-reload': [2, 'Peer 2'] });
  });

  it('gives a copied tab a number of its own', () => {
    const visit = 'a'.repeat(32);
    join(makeVisitConn('tab', visit));
    join(makeVisitConn('copied-tab', visit));

    expect(people()).toEqual({ tab: [1, 'Peer 1'], 'copied-tab': [2, 'Peer 2'] });
  });

  it.each([['too short'], ['A'.repeat(32)], [7], [undefined]])(
    'reads no visit from a key that no guest page makes: %s',
    (visitKey) => {
      join(makeVisitConn('before-reload', visitKey)).fire('close');
      join(makeVisitConn('after-reload', visitKey));

      expect(people()).toEqual({ 'after-reload': [2, 'Peer 2'] });
    },
  );

  it('does not tell the other devices the visit key', () => {
    const guest = join(makeVisitConn('guest-a', 'a'.repeat(32)));
    const other = join(makeIncomingConn('guest-b'));
    vi.runOnlyPendingTimers();

    expect(getState('network.connectedPeers')[0]?.visitKey).toBe('a'.repeat(32));
    const sent = JSON.stringify([guest, other].map((conn) => conn.send.mock.calls));
    expect(sent).toContain(MSG.DEVICE_LIST_UPDATE);
    expect(sent).toContain('Peer 1');
    expect(sent).not.toContain('a'.repeat(32));
  });

  it.each([
    [
      'an account on a new connection',
      () => makeVerifiedIncomingConn('minsu-a', verifiedIdentity(MINSU, 'Minsu', 1)),
      (attempt: number) =>
        makeVerifiedIncomingConn(`minsu-back-${attempt}`, verifiedIdentity(MINSU, 'Minsu', 1)),
      'Minsu',
    ],
    [
      'a device with the same identity',
      () => makeIncomingConn('guest-a'),
      () => makeIncomingConn('guest-a'),
      'Peer 1',
    ],
  ])(
    'keeps the number held when the first try to return fails: %s',
    (_name, first, back, label) => {
      const departed = join(first());
      join(makeIncomingConn('guest-b'));
      departed.fire('close');

      const failed = back(1);
      handleHostIncomingConnection(failed);
      join(makeIncomingConn('stranger-1'));
      failed.fire('close');
      join(makeIncomingConn('stranger-2'));
      const returned = join(back(2));

      expect(people()).toEqual({
        'guest-b': [2, 'Peer 2'],
        'stranger-1': [3, 'Peer 3'],
        'stranger-2': [4, 'Peer 4'],
        [returned.peer]: [1, label],
      });
    },
  );

  it('keeps the number held when an account returns before its old connection closes and fails', () => {
    const old = join(makeVerifiedIncomingConn('minsu-a', verifiedIdentity(MINSU, 'Minsu', 1)));
    const failed = makeVerifiedIncomingConn('minsu-b', verifiedIdentity(MINSU, 'Minsu', 1));
    handleHostIncomingConnection(failed);
    old.fire('close');
    failed.fire('close');

    join(makeIncomingConn('stranger'));
    join(makeVerifiedIncomingConn('minsu-c', verifiedIdentity(MINSU, 'Minsu', 1)));

    expect(people()).toEqual({ stranger: [2, 'Peer 2'], 'minsu-c': [1, 'Minsu'] });
  });

  it('keeps the number held when the replacement of a live connection fails', () => {
    join(makeIncomingConn('guest-a'));
    const failed = makeIncomingConn('guest-a');
    handleHostIncomingConnection(failed);
    failed.fire('close');

    join(makeIncomingConn('stranger'));
    join(makeIncomingConn('guest-a'));

    expect(people()).toEqual({ stranger: [2, 'Peer 2'], 'guest-a': [1, 'Peer 1'] });
  });

  it('keeps the number of a person who came back and then signs in and out', () => {
    join(makeIncomingConn('guest-a')).fire('close');
    const conn = join(makeIncomingConn('guest-a'));

    conn.fire('identity', verifiedIdentity(MINSU, 'Minsu', 5));
    expect(people()).toEqual({ 'guest-a': [1, 'Minsu'] });
    conn.fire('identity', null, 'explicit');
    expect(people()).toEqual({ 'guest-a': [1, 'Peer 1'] });
  });

  it('does not hold the number of a device that never got in', () => {
    const conn = makeIncomingConn('guest-a');
    handleHostIncomingConnection(conn);
    conn.fire('close');

    join(makeIncomingConn('guest-b'));

    expect(people()).toEqual({ 'guest-b': [1, 'Peer 1'] });
  });

  it('uses the longest-held number when every other number is taken', () => {
    const guests = Array.from({ length: MAX_GUEST_SLOTS }, (_, index) =>
      join(makeIncomingConn(`guest-${index + 1}`)),
    );
    guests[4]!.fire('close');
    guests[1]!.fire('close');

    join(makeIncomingConn('newcomer'));
    expect(people()['newcomer']).toEqual([5, 'Peer 5']);
    join(makeIncomingConn('newcomer-2'));
    expect(people()['newcomer-2']).toEqual([2, 'Peer 2']);
  });

  it('does not give away the number of a person who came back', () => {
    const guests = Array.from({ length: MAX_GUEST_SLOTS }, (_, index) =>
      join(makeIncomingConn(`guest-${index + 1}`)),
    );
    guests[4]!.fire('close');
    join(makeIncomingConn('guest-5'));
    guests[1]!.fire('close');

    join(makeIncomingConn('newcomer'));

    expect(people()).toMatchObject({ 'guest-5': [5, 'Peer 5'], newcomer: [2, 'Peer 2'] });
  });

  it('moves the other devices of the host to zero and back with the host account', () => {
    setState('network.appRole', 'host');
    join(makeIncomingConn('guest-a'));
    join(makeVerifiedIncomingConn('minsu', verifiedIdentity(MINSU, 'Minsu', 2)));
    expect(people()).toMatchObject({ minsu: [2, 'Minsu'] });

    setAuthenticatedPhysicalHost(verifiedIdentity(MINSU, 'Minsu', 0));
    expect(people()).toMatchObject({ 'guest-a': [1, 'Peer 1'], minsu: [0, 'Minsu'] });

    setState('network.myMemberAuthenticated', false);
    expect(people()).toMatchObject({ minsu: [2, 'Minsu'] });
  });
});

describe('ordered host bootstrap phases', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  it('does not publish a standard-room peer from transport open alone', () => {
    const conn = makeIncomingConn('guest-open-only');
    const connected = vi.fn();
    const stopConnected = bus.on('network:peer-connected', connected);

    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');

      expect(connected).not.toHaveBeenCalled();
      expect(getState('network.connectedPeers')).toEqual([
        expect.objectContaining({ id: conn.peer, conn, status: 'connecting' }),
      ]);
      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: MSG.WELCOME }));
    } finally {
      stopConnected();
    }
  });

  it('welcomes a guest with only the fields the guest WELCOME handler reads', () => {
    const conn = makeIncomingConn('guest-welcome-shape');

    handleHostIncomingConnection(conn);
    conn.fire('open');

    const welcome = conn.send.mock.calls
      .map(([frame]) => frame as Record<string, unknown>)
      .find((frame) => frame.type === MSG.WELCOME);
    // Receivers validate only a string label, so the slimmer frame stays valid.
    expect(welcome).toEqual({
      type: MSG.WELCOME,
      label: expect.any(String),
      chatFrozen: false,
      slowmodeSeconds: 0,
      filterEnabled: false,
      settingsEdits: true,
      chatMuted: false,
    });
  });

  it('activates bulk credit only after APPLIED and before the file bootstrap event', () => {
    const conn = makeIncomingConn('guest-credit-boundary');
    const phases: string[] = [];
    const activate = vi.fn(() => {
      expect(getState('network.connectedPeers')[0]?.status).toBe('connecting');
      phases.push('credit');
    });
    conn.startBulkFlowControl = activate;
    const stopBootstrap = installStandardBootstrapResponder(conn, () => phases.push('queue'));
    const stopConnected = bus.on('network:peer-connected', (current) => {
      if (current !== conn) return;
      expect(activate).toHaveBeenCalledOnce();
      phases.push('file');
      current.send({ type: MSG.FILE_PREPARE });
    });
    try {
      handleHostIncomingConnection(conn);
      expect(activate).not.toHaveBeenCalled();
      conn.fire('open');
      expect(activate).not.toHaveBeenCalled();
      conn.fire('data', joinBootstrapHello());
      expect(phases).toEqual(['queue']);
      expect(activate).not.toHaveBeenCalled();
      conn.fire('data', joinBootstrapApplied());
      expect(phases).toEqual(['queue', 'credit', 'file']);
      expect(activate).toHaveBeenCalledOnce();
      expect(getState('network.connectedPeers')[0]?.status).toBe('connected');
    } finally {
      stopBootstrap();
      stopConnected();
    }
  });

  it('does not publish the peer or start file bootstrap when credit activation closes it', () => {
    const conn = makeIncomingConn('guest-credit-failed');
    const connected = vi.fn();
    const activate = vi.fn(() => {
      conn.open = false;
      conn.fire('close');
    });
    conn.startBulkFlowControl = activate;
    const stopBootstrap = installStandardBootstrapResponder(conn);
    const stopConnected = bus.on('network:peer-connected', connected);
    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');
      conn.fire('data', joinBootstrapHello());
      expect(activate).not.toHaveBeenCalled();
      conn.fire('data', joinBootstrapApplied());
      expect(activate).toHaveBeenCalledOnce();
      expect(connected).not.toHaveBeenCalled();
      expect(getState('network.connectedPeers')).toHaveLength(0);
      expect(getState('network.activeHostConnByPeerId').has(conn.peer)).toBe(false);
    } finally {
      stopBootstrap();
      stopConnected();
    }
  });

  it('closes and detaches a standard peer that never sends HELLO after exactly 10s', () => {
    const conn = makeIncomingConn('guest-no-hello');
    const connected = vi.fn();
    const stopConnected = bus.on('network:peer-connected', connected);

    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');

      vi.advanceTimersByTime(JOIN_BOOTSTRAP_TIMEOUT_MS - 1);
      expect(conn.close).not.toHaveBeenCalled();
      expect(connected).not.toHaveBeenCalled();
      expect(getState('network.connectedPeers')).toEqual([
        expect.objectContaining({ id: conn.peer, conn, status: 'connecting' }),
      ]);
      expect(getState('network.activeHostConnByPeerId').get(conn.peer)).toBe(conn);

      vi.advanceTimersByTime(1);
    } finally {
      stopConnected();
    }

    expect(conn.close).toHaveBeenCalledOnce();
    expect(connected).not.toHaveBeenCalled();
    expect(getState('network.connectedPeers')).toHaveLength(0);
    expect(getState('network.activeHostConnByPeerId').has(conn.peer)).toBe(false);
  });

  it('fails closed when an application frame precedes the exact HELLO', () => {
    const conn = makeIncomingConn('guest-early-application-frame');
    const connected = vi.fn();
    const stopConnected = bus.on('network:peer-connected', connected);

    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');
      conn.fire('data', { type: MSG.SYNC_PING, pingId: 1, guestTime: 1 });
    } finally {
      stopConnected();
    }

    expect(connected).not.toHaveBeenCalled();
    expect(conn.close).toHaveBeenCalledOnce();
    expect(getState('network.connectedPeers')).toHaveLength(0);
  });

  it.each(['zero', 'one', 'wrong', 'extra'] as const)(
    'fails closed when the bootstrap listener acknowledges a %s-frame sequence',
    (variant) => {
      const conn = makeIncomingConn(`guest-invalid-bootstrap-${variant}`);
      const connected = vi.fn();
      const stopConnected = bus.on('network:peer-connected', connected);
      const stopBootstrap = bus.on('network:peer-bootstrap', (current, send, acknowledge) => {
        if (current !== conn) return;
        const playlist = {
          type: MSG.PLAYLIST_UPDATE,
          list: [],
          revision: 0,
          currentQueueItemId: null,
          bootstrap: true,
        };
        if (variant === 'one') send(playlist);
        if (variant === 'wrong') send({ type: MSG.REPEAT_MODE, value: 0, _bootstrap: true });
        if (variant === 'extra') {
          send(playlist);
          send({ type: MSG.REPEAT_MODE, value: 0, _bootstrap: true });
          send({ type: MSG.SHUFFLE_MODE, value: false, _bootstrap: true });
          send({ type: MSG.SHUFFLE_MODE, value: false, _bootstrap: true });
        }
        acknowledge(true);
      });

      try {
        handleHostIncomingConnection(conn);
        conn.fire('open');
        conn.fire('data', joinBootstrapHello());
      } finally {
        stopBootstrap();
        stopConnected();
      }

      expect(connected).not.toHaveBeenCalled();
      expect(conn.close).toHaveBeenCalledOnce();
      expect(getState('network.connectedPeers')).toHaveLength(0);
    },
  );

  it('requires HELLO, an acknowledged queue bootstrap, then matching APPLIED before playback', () => {
    const conn = makeIncomingConn('guest-bootstrap');
    const phases: string[] = [];
    const stopBootstrap = installStandardBootstrapResponder(conn, () => phases.push('queue'));
    const stopConnected = bus.on('network:peer-connected', (current) => {
      phases.push('playback');
      current.send({ type: MSG.PLAY } as never);
    });

    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');

      expect(phases).toEqual([]);
      conn.fire('data', joinBootstrapHello());
      expect(phases).toEqual(['queue']);
      expect(getState('network.connectedPeers')[0]?.status).toBe('connecting');

      conn.fire('data', joinBootstrapApplied());
    } finally {
      stopBootstrap();
      stopConnected();
    }

    expect(phases).toEqual(['queue', 'playback']);
    const sentTypes = vi
      .mocked(conn.send)
      .mock.calls.map(([message]) => (message as { type?: string }).type);
    expect(sentTypes.indexOf(MSG.WELCOME)).toBeLessThan(sentTypes.indexOf(MSG.PLAYLIST_UPDATE));
    expect(sentTypes.indexOf(MSG.PLAYLIST_UPDATE)).toBeLessThan(sentTypes.indexOf(MSG.CHAT_SYSTEM));
    expect(sentTypes.indexOf(MSG.PLAYLIST_UPDATE)).toBeLessThan(sentTypes.indexOf(MSG.PLAY));
  });

  it('queues one exact pre-open HELLO and applies it only after transport open', () => {
    const conn = makeIncomingConn('guest-pre-open-hello');
    const bootstrapped = vi.fn();
    const connected = vi.fn();
    const stopBootstrap = installStandardBootstrapResponder(conn, bootstrapped);
    const stopConnected = bus.on('network:peer-connected', connected);

    try {
      handleHostIncomingConnection(conn);
      conn.fire('data', joinBootstrapHello());
      expect(bootstrapped).not.toHaveBeenCalled();
      expect(connected).not.toHaveBeenCalled();

      conn.fire('open');
      expect(bootstrapped).toHaveBeenCalledOnce();
      expect(connected).not.toHaveBeenCalled();

      conn.fire('data', joinBootstrapApplied());
      expect(connected).toHaveBeenCalledOnce();
      expect(connected).toHaveBeenCalledWith(conn);
    } finally {
      stopBootstrap();
      stopConnected();
    }

    const sentTypes = conn.send.mock.calls.map(([message]) => (message as { type?: string }).type);
    expect(sentTypes.indexOf(MSG.WELCOME)).toBeLessThan(sentTypes.indexOf(MSG.PLAYLIST_UPDATE));
  });

  it('fails closed when APPLIED does not match the HELLO for this connection', () => {
    const conn = makeIncomingConn('guest-wrong-applied');
    const connected = vi.fn();
    const stopBootstrap = installStandardBootstrapResponder(conn);
    const stopConnected = bus.on('network:peer-connected', connected);

    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');
      conn.fire('data', joinBootstrapHello(BOOTSTRAP_ID_A));
      conn.fire('data', joinBootstrapApplied(BOOTSTRAP_ID_B));
    } finally {
      stopBootstrap();
      stopConnected();
    }

    expect(connected).not.toHaveBeenCalled();
    expect(conn.close).toHaveBeenCalledOnce();
    expect(getState('network.connectedPeers')).toHaveLength(0);
    expect(getState('network.activeHostConnByPeerId').has(conn.peer)).toBe(false);
  });

  it('ignores stale APPLIED from a replaced exact connection', () => {
    const first = makeIncomingConn('guest-stale-applied');
    const replacement = makeIncomingConn('guest-stale-applied');
    const connected: DataConnection[] = [];
    const stopConnected = bus.on('network:peer-connected', (conn) => connected.push(conn));
    const stopFirstBootstrap = installStandardBootstrapResponder(first);

    try {
      handleHostIncomingConnection(first);
      first.fire('open');
      first.fire('data', joinBootstrapHello(BOOTSTRAP_ID_A));
      stopFirstBootstrap();

      handleHostIncomingConnection(replacement);
      first.fire('data', joinBootstrapApplied(BOOTSTRAP_ID_A));
      completeStandardJoin(replacement, BOOTSTRAP_ID_B);
    } finally {
      stopFirstBootstrap();
      stopConnected();
    }

    expect(connected).toEqual([replacement]);
    expect(getState('network.connectedPeers')).toEqual([
      expect.objectContaining({ id: replacement.peer, conn: replacement, status: 'connected' }),
    ]);
    expect(getState('network.activeHostConnByPeerId').get(replacement.peer)).toBe(replacement);
  });

  it('closes and detaches a standard peer that never sends APPLIED', () => {
    const conn = makeIncomingConn('guest-bootstrap-timeout');
    const connected = vi.fn();
    const stopBootstrap = installStandardBootstrapResponder(conn);
    const stopConnected = bus.on('network:peer-connected', connected);

    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');
      conn.fire('data', joinBootstrapHello());
      vi.advanceTimersByTime(JOIN_BOOTSTRAP_TIMEOUT_MS);
    } finally {
      stopBootstrap();
      stopConnected();
    }

    expect(connected).not.toHaveBeenCalled();
    expect(conn.close).toHaveBeenCalledOnce();
    expect(getState('network.connectedPeers')).toHaveLength(0);
    expect(getState('network.activeHostConnByPeerId').has(conn.peer)).toBe(false);
  });

  it('refuses a data connection that reaches a PRO room before it gets a slot or authority', () => {
    // PRO rooms have no browser data connections since d4b208cc: the room
    // server owns authority and every participant fetches media itself. A
    // connection could reach a PRO endpoint only through a Peer that outlived
    // its Standard room, and it must not be admitted as an operator without
    // the Standard join bootstrap.
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });
    const conn = makeIncomingConn('pro-controller');
    const bootstrapped = vi.fn();
    const connected = vi.fn();
    const data = vi.fn();
    const stopBootstrap = bus.on('network:peer-bootstrap', bootstrapped);
    const stopConnected = bus.on('network:peer-connected', connected);
    const stopData = bus.on('network:data', data);

    try {
      handleHostIncomingConnection(conn);
      conn.fire('open');
      conn.fire('data', { type: MSG.SYNC_PING, pingId: 1 });
      vi.advanceTimersByTime(JOIN_BOOTSTRAP_TIMEOUT_MS);
    } finally {
      stopBootstrap();
      stopConnected();
      stopData();
    }

    expect(conn.close).toHaveBeenCalledExactlyOnceWith();
    expect(mocks.info).toHaveBeenCalledWith(
      '[Host] Refused a data connection in a PRO room:',
      conn.peer,
    );
    expect(conn.send).not.toHaveBeenCalled();
    expect(bootstrapped).not.toHaveBeenCalled();
    expect(connected).not.toHaveBeenCalled();
    expect(data).not.toHaveBeenCalled();
    expect(getState('network.connectedPeers')).toEqual([]);
    expect(getState('network.activeHostConnByPeerId').has(conn.peer)).toBe(false);
    expect(getState('network.peerSlotByPeerId').has(conn.peer)).toBe(false);
    expect(getState('network.peerLabels')).not.toHaveProperty(conn.peer);
  });
});

describe('host operator toggle', () => {
  it('ignores the legacy operator toggle in a PRO room', () => {
    const send = vi.fn();
    const conn = makeConn(send);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });
    setState('network.connectedPeers', [{ ...makePeer(conn), isOp: true }]);

    bus.emit('network:toggle-operator', 'guest-1');

    expect(getState('network.connectedPeers')[0].isOp).toBe(true);
    expect(send).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('grants operator only after the target connection receives the message', () => {
    const send = vi.fn();
    const conn = makeConn(send);
    setState('network.connectedPeers', [makePeer(conn)]);

    bus.emit('network:toggle-operator', 'guest-1');

    expect(getState('network.connectedPeers')[0].isOp).toBe(true);
    expect(send).toHaveBeenNthCalledWith(1, {
      type: MSG.OPERATOR_GRANT,
      capabilities: [
        'effects.control',
        'media.add',
        'queue.mutate',
        'asset.upload',
        'playback.control',
        'members.manage',
        'chat.notice',
      ],
    });
  });

  it('answers a grant and a revoke with one chat line that names the person', () => {
    const lines: string[] = [];
    const stop = bus.on('chat:system-message', (text) => lines.push(text));
    const conn = makeConn(vi.fn());
    setState('network.connectedPeers', [makePeer(conn)]);

    try {
      bus.emit('network:toggle-operator', 'guest-1');
      bus.emit('network:toggle-operator', 'guest-1');
    } finally {
      stop();
    }

    expect(lines).toEqual([
      t('chat.cmd_op_granted', { name: '#1 Guest' }),
      t('chat.cmd_op_revoked', { name: '#1 Guest' }),
    ]);
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('keeps the canonical grant when its first projection cannot be sent', () => {
    const send = vi.fn(() => {
      throw new Error('send failed');
    });
    const conn = makeConn(send);
    setState('network.connectedPeers', [makePeer(conn)]);

    bus.emit('network:toggle-operator', 'guest-1');

    expect(getState('network.connectedPeers')[0].isOp).toBe(true);
    expect(getState('network.standardRoomAdministrators').has('peer:guest-1')).toBe(true);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: MSG.OPERATOR_GRANT }));
  });

  // OPERATOR_REVOKE re-baselines a demoted guest: the effects snapshot reconciles
  // any raced changes, but repeat/shuffle go through the
  // same optimistic-apply → verifyOperator-silent-drop path and were not
  // covered. The revoke must also resend both as _bootstrap (toast-silent)
  // frames on the same ordered channel.
  it('revoke re-baselines the demoted guest: effects resync + repeat/shuffle bootstrap frames', () => {
    const send = vi.fn();
    const conn = makeConn(send);
    setState('network.connectedPeers', [{ ...makePeer(conn), isOp: true }]);
    setState('playlist.repeatMode', 2);
    setState('playlist.isShuffle', true);
    const resyncSpy = vi.fn();
    bus.on('effects:resync-peer', resyncSpy);

    bus.emit('network:toggle-operator', 'guest-1');

    expect(getState('network.connectedPeers')[0].isOp).toBe(false);
    expect(send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE });
    expect(resyncSpy).toHaveBeenCalledExactlyOnceWith(conn);
    expect(send).toHaveBeenCalledWith({ type: MSG.REPEAT_MODE, value: 2, _bootstrap: true });
    expect(send).toHaveBeenCalledWith({ type: MSG.SHUFFLE_MODE, value: true, _bootstrap: true });
    expect(send.mock.calls.filter(([frame]) => frame.type === MSG.REPEAT_MODE)).toHaveLength(1);
    expect(send.mock.calls.filter(([frame]) => frame.type === MSG.SHUFFLE_MODE)).toHaveLength(1);
  });

  it('grant sends no re-baseline frames (nothing was dropped for a promoted guest)', () => {
    const send = vi.fn();
    const conn = makeConn(send);
    setState('network.connectedPeers', [makePeer(conn)]);
    const resyncSpy = vi.fn();
    bus.on('effects:resync-peer', resyncSpy);

    bus.emit('network:toggle-operator', 'guest-1');

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.OPERATOR_GRANT,
        capabilities: expect.arrayContaining(['media.add', 'playback.control']),
      }),
    );
    expect(resyncSpy).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.REPEAT_MODE }));
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.SHUFFLE_MODE }));
  });
});

describe('standard-room account authority', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  it('tells the host once when a sign-in ends the rights of an administrator', () => {
    const conn = makeIncomingConn('guest-1');
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    bus.emit('network:toggle-operator', conn.peer);
    expect(getState('network.connectedPeers')[0].isOp).toBe(true);
    mocks.showToast.mockClear();

    conn.fire('identity', verifiedIdentity());
    expect(getState('network.connectedPeers')[0].isOp).toBe(false);
    conn.fire('identity', verifiedIdentity());
    expect(mocks.showToast.mock.calls).toEqual([
      [t('network.op_ended_by_login', { name: 'Minsu' })],
    ]);
  });

  it('says nothing to the host when an account check ends and comes back', () => {
    const conn = makeIncomingConn('guest-1');
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    const identity = verifiedIdentity();
    conn.fire('identity', identity);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });
    expect(getState('network.connectedPeers')[0].isOp).toBe(true);
    mocks.showToast.mockClear();

    conn.fire('identity', null, 'expired');
    conn.fire('identity', identity);
    expect(getState('network.connectedPeers')[0].isOp).toBe(true);
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it.each(['grant', 'revoke'] as const)(
    'defers a same-member %s until the second device completes its ordered bootstrap',
    (action) => {
      const identity = verifiedIdentity();
      const first = makeVerifiedIncomingConn('member-live-device', identity);
      handleHostIncomingConnection(first);
      completeStandardJoin(first);
      if (action === 'revoke') {
        bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });
      }
      const joining = makeVerifiedIncomingConn('member-joining-device', identity);
      handleHostIncomingConnection(joining);
      joining.fire('open');
      first.send.mockClear();
      joining.send.mockClear();

      // The first device is visible in the host's member UI. Its room-scoped
      // authority edit also reaches this member's second, still-joining link.
      if (action === 'grant') {
        bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });
      } else {
        bus.emit('network:revoke-standard-room-administrator', { memberId: identity.memberId });
      }
      const expectedType = action === 'grant' ? MSG.OPERATOR_GRANT : MSG.OPERATOR_REVOKE;
      expect(first.send).toHaveBeenCalledWith(expect.objectContaining({ type: expectedType }));
      expect(getState('network.connectedPeers').find((peer) => peer.conn === joining)?.isOp).toBe(
        action === 'grant',
      );
      expect(joining.send).not.toHaveBeenCalled();

      const stopBootstrap = installStandardBootstrapResponder(joining);
      try {
        joining.fire('data', joinBootstrapHello());
        joining.fire('data', joinBootstrapApplied());
      } finally {
        stopBootstrap();
      }
      const frames = joining.send.mock.calls.map(([message]) => message as { type: string });
      expect(frames.slice(0, 3).map((frame) => frame.type)).toEqual([
        MSG.PLAYLIST_UPDATE,
        MSG.REPEAT_MODE,
        MSG.SHUFFLE_MODE,
      ]);
      expect(joining.send).toHaveBeenCalledWith(
        expect.objectContaining({ type: expectedType, silent: true }),
      );
    },
  );

  const systemRows = (conn: FiringConn, i18nKey: string) =>
    conn.send.mock.calls
      .map(([frame]) => frame as Record<string, unknown>)
      .filter((frame) => frame.type === MSG.CHAT_SYSTEM && frame.i18nKey === i18nKey);

  it('tells the others once when a member with two devices takes a new nickname', () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    const phone = makeVerifiedIncomingConn('renaming-phone');
    const tablet = makeVerifiedIncomingConn('renaming-tablet');
    const other = makeIncomingConn('other-guest');
    for (const conn of [phone, tablet, other]) {
      handleHostIncomingConnection(conn);
      completeStandardJoin(conn);
    }
    const lines: string[] = [];
    const stop = bus.on('chat:system-message', (text) => lines.push(text));
    const renamed = verifiedIdentity(undefined, 'Jiwoo');

    try {
      tablet.fire('identity', renamed);
      phone.fire('identity', renamed);
      phone.fire('identity', renamed);
    } finally {
      stop();
    }

    expect(lines).toEqual([t('chat.peer_renamed', { old: 'Minsu', name: 'Jiwoo' })]);
    expect(systemRows(other, 'chat.peer_renamed')).toEqual([
      expect.objectContaining({ i18nParams: { old: 'Minsu', name: 'Jiwoo' } }),
    ]);
    // The person who renamed already has an answer of their own.
    expect(systemRows(phone, 'chat.peer_renamed')).toEqual([]);
    expect(systemRows(tablet, 'chat.peer_renamed')).toEqual([]);
  });

  it('tells the guests when the host takes a new nickname, but not of a sign-in', () => {
    const guest = makeIncomingConn('watching-guest');
    setState('network.appRole', 'host');
    handleHostIncomingConnection(guest);
    completeStandardJoin(guest);
    const lines: string[] = [];
    const stop = bus.on('chat:system-message', (text) => lines.push(text));

    try {
      setAuthenticatedPhysicalHost(verifiedIdentity(undefined, 'Minsu', 0));
      broadcastDeviceList();
      expect(systemRows(guest, 'chat.peer_renamed')).toEqual([]);

      setState('network.myDeviceLabel', 'Jiwoo');
      broadcastDeviceList();
    } finally {
      stop();
    }

    expect(systemRows(guest, 'chat.peer_renamed')).toEqual([
      expect.objectContaining({ i18nParams: { old: 'Minsu', name: 'Jiwoo' } }),
    ]);
    expect(lines).toEqual([]);
  });

  it.each(['close', 'error'])(
    'blames no guest whose connection ends by %s because the host leaves',
    (event) => {
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
      const first = makeIncomingConn('first-guest');
      const second = makeIncomingConn('second-guest');
      const third = makeIncomingConn('third-guest');
      for (const conn of [first, second, third]) {
        handleHostIncomingConnection(conn);
        completeStandardJoin(conn);
      }
      mocks.showToast.mockClear();

      first.fire(event);
      expect(systemRows(third, 'chat.peer_disconnected')).toHaveLength(1);
      expect(mocks.showToast).toHaveBeenCalledOnce();

      setState('network.isIntentionalDisconnect', true);
      second.fire(event);
      expect(systemRows(third, 'chat.peer_disconnected')).toHaveLength(1);
      expect(mocks.showToast).toHaveBeenCalledOnce();
      expect(getState('network.connectedPeers').map((peer) => peer.id)).toEqual(['third-guest']);
    },
  );

  it('marks an unchanged ordinary member identity refresh as a silent projection', () => {
    const identity = verifiedIdentity();
    const conn = makeVerifiedIncomingConn('ordinary-refresh-device', identity);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    conn.send.mockClear();

    conn.fire('identity', identity);

    expect(getState('network.connectedPeers')[0]).toMatchObject({
      memberId: identity.memberId,
      isAuthenticated: true,
      isOp: false,
    });
    expect(conn.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE, silent: true });
  });

  it('projects one persistent grant to every live device and restores it after reconnect', () => {
    const first = makeVerifiedIncomingConn('member-device-a');
    const second = makeVerifiedIncomingConn('member-device-b');
    handleHostIncomingConnection(first);
    completeStandardJoin(first);
    handleHostIncomingConnection(second);
    completeStandardJoin(second);

    bus.emit('network:grant-standard-room-administrator', {
      memberId: verifiedIdentity().memberId,
    });

    expect(getState('network.connectedPeers').map((peer) => peer.isOp)).toEqual([true, true]);
    expect(first.send).toHaveBeenCalledWith(expect.objectContaining({ type: MSG.OPERATOR_GRANT }));
    expect(second.send).toHaveBeenCalledWith(expect.objectContaining({ type: MSG.OPERATOR_GRANT }));
    const firstGrant = first.send.mock.calls.find(
      ([message]) => (message as { type?: string }).type === MSG.OPERATOR_GRANT,
    )?.[0] as { silent?: boolean } | undefined;
    const secondGrant = second.send.mock.calls.find(
      ([message]) => (message as { type?: string }).type === MSG.OPERATOR_GRANT,
    )?.[0] as { silent?: boolean } | undefined;
    expect(firstGrant?.silent).toBeUndefined();
    expect(secondGrant?.silent).toBeUndefined();

    first.fire('close');
    second.fire('close');
    expect(getState('network.standardRoomAdministrators').has(verifiedIdentity().memberId)).toBe(
      true,
    );

    const reconnected = makeVerifiedIncomingConn('member-device-c');
    handleHostIncomingConnection(reconnected);
    completeStandardJoin(reconnected);
    expect(getState('network.connectedPeers')).toEqual([
      expect.objectContaining({
        id: 'member-device-c',
        memberId: verifiedIdentity().memberId,
        isOp: true,
      }),
    ]);
    expect(reconnected.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.OPERATOR_GRANT, silent: true }),
    );
  });

  it('sends a definitive silent revoke after an ordinary member reconnects', () => {
    const identity = verifiedIdentity();
    const reconnected = makeVerifiedIncomingConn('revoked-member-reconnect', identity);

    handleHostIncomingConnection(reconnected);
    // Clear projections produced while identity was resolved before RTC open.
    // The post-open frame is the definitive acknowledgement that lets a guest
    // discard any disconnected settings takeover it may have retained.
    reconnected.send.mockClear();
    completeStandardJoin(reconnected);

    expect(getState('network.connectedPeers')[0]).toMatchObject({
      id: 'revoked-member-reconnect',
      memberId: identity.memberId,
      isOp: false,
    });
    expect(reconnected.send).toHaveBeenCalledWith({
      type: MSG.OPERATOR_REVOKE,
      silent: true,
    });
  });

  it('revokes one account grant from every live device at once', () => {
    const identity = verifiedIdentity();
    const first = makeVerifiedIncomingConn('revoke-device-a', identity);
    const second = makeVerifiedIncomingConn('revoke-device-b', identity);
    handleHostIncomingConnection(first);
    completeStandardJoin(first);
    handleHostIncomingConnection(second);
    completeStandardJoin(second);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });
    first.send.mockClear();
    second.send.mockClear();

    bus.emit('network:revoke-standard-room-administrator', { memberId: identity.memberId });

    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(false);
    expect(getState('network.connectedPeers')).toEqual([
      expect.objectContaining({ id: 'revoke-device-a', isOp: false, roomCapabilities: [] }),
      expect.objectContaining({ id: 'revoke-device-b', isOp: false, roomCapabilities: [] }),
    ]);
    expect(first.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE });
    expect(second.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE });
  });

  it('projects full host-routed product authority to an exact verified sibling device', () => {
    const identity = verifiedIdentity();
    setAuthenticatedPhysicalHost(identity);
    const sameAccountGuest = makeVerifiedIncomingConn('host-account-second-device', identity);
    handleHostIncomingConnection(sameAccountGuest);
    completeStandardJoin(sameAccountGuest);

    expect(getState('network.connectedPeers')[0]).toMatchObject({
      memberId: identity.memberId,
      isAuthenticated: true,
      isOp: true,
      roomCapabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
    });
    expect(sameAccountGuest.send).toHaveBeenCalledWith({
      type: MSG.OPERATOR_GRANT,
      capabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
      silent: true,
    });
    expect(STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES).not.toContain('system-audio.publish');
    expect(STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES).not.toContain('coordinator.eligible');
    expect(isCoordinator()).toBe(true);
    expect(getState('network.appRole')).toBe('host');
    expect(getState('network.hostConn')).toBeNull();
  });

  it('does not project owner authority from a matching nickname or a different member id', () => {
    const owner = verifiedIdentity('member_abcdefghijklmnopqrstuv', 'Shared name', 1);
    const impostor = verifiedIdentity('member_vutsrqponmlkjihgfedcba', 'Shared name', 2);
    setAuthenticatedPhysicalHost(owner);
    const differentAccount = makeVerifiedIncomingConn('different-account-device', impostor);

    handleHostIncomingConnection(differentAccount);

    expect(getState('network.connectedPeers')[0]).toMatchObject({
      memberId: impostor.memberId,
      label: owner.nickname,
      isAuthenticated: true,
      isOp: false,
      roomCapabilities: [],
    });
  });

  it('fails closed across host login, logout, and account deletion state changes', () => {
    const identity = verifiedIdentity();
    setState('network.appRole', 'host');
    const sibling = makeVerifiedIncomingConn('account-lifecycle-sibling', identity);
    handleHostIncomingConnection(sibling);
    completeStandardJoin(sibling);
    sibling.send.mockClear();

    expect(getState('network.connectedPeers')[0].isOp).toBe(false);

    setState('network.myMemberId', identity.memberId);
    setState('network.myMemberAuthenticated', true);
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isOp: true,
      roomCapabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
    });
    expect(sibling.send).toHaveBeenCalledWith({
      type: MSG.OPERATOR_GRANT,
      capabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
      silent: true,
    });

    setState('network.myMemberAuthenticated', false);
    setState('network.myMemberId', null);
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isOp: false,
      roomCapabilities: [],
    });
    expect(sibling.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE, silent: true });

    setState('network.myMemberId', identity.memberId);
    setState('network.myMemberAuthenticated', true);
    expect(getState('network.connectedPeers')[0].isOp).toBe(true);

    // Account deletion clears the signed local projection. Sibling product
    // authority disappears immediately; the physical host transport remains.
    setState('network.myMemberAuthenticated', false);
    setState('network.myMemberId', null);
    expect(getState('network.connectedPeers')[0].isOp).toBe(false);
    expect(isCoordinator()).toBe(true);
  });

  it('removes owner projection when a sibling proof expires and restores it only after reassertion', () => {
    const identity = verifiedIdentity();
    setAuthenticatedPhysicalHost(identity);
    const sibling = makeVerifiedIncomingConn('owner-proof-lifecycle', identity);
    handleHostIncomingConnection(sibling);
    completeStandardJoin(sibling);

    expect(getState('network.connectedPeers')[0].isOp).toBe(true);
    sibling.send.mockClear();

    sibling.fire('identity', null, 'expired');
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isAuthenticated: false,
      isOp: false,
      roomCapabilities: [],
    });
    expect(sibling.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE, silent: true });
    sibling.send.mockClear();

    sibling.fire('identity', identity);
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      memberId: identity.memberId,
      isAuthenticated: true,
      isOp: true,
      roomCapabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
    });
    expect(sibling.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.OPERATOR_GRANT, silent: true }),
    );
    sibling.send.mockClear();

    sibling.fire('identity', null, 'deleted');
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isAuthenticated: false,
      isOp: false,
      roomCapabilities: [],
    });
    expect(sibling.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE, silent: true });
    expect(isCoordinator()).toBe(true);
  });

  it('ignores legacy operator toggles for a verified owner sibling', () => {
    const identity = verifiedIdentity();
    setAuthenticatedPhysicalHost(identity);
    const sibling = makeVerifiedIncomingConn('owner-legacy-toggle', identity);
    handleHostIncomingConnection(sibling);
    completeStandardJoin(sibling);
    sibling.send.mockClear();
    mocks.showToast.mockClear();

    bus.emit('network:toggle-operator', sibling.peer);

    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isOp: true,
      roomCapabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
    });
    expect(sibling.send).not.toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE });
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('re-baselines stateful controls when owner projection narrows to an explicit admin grant', () => {
    const identity = verifiedIdentity();
    setAuthenticatedPhysicalHost(identity);
    const sibling = makeVerifiedIncomingConn('owner-to-admin', identity);
    handleHostIncomingConnection(sibling);
    completeStandardJoin(sibling);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });
    sibling.send.mockClear();
    setState('playlist.repeatMode', 2);
    setState('playlist.isShuffle', true);
    const resync = vi.fn();
    bus.on('effects:resync-peer', resync);

    setState('network.myMemberAuthenticated', false);

    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isOp: true,
      roomCapabilities: [
        'effects.control',
        'media.add',
        'queue.mutate',
        'asset.upload',
        'playback.control',
        'members.manage',
        'chat.notice',
      ],
    });
    expect(resync).toHaveBeenCalledWith(sibling);
    expect(sibling.send).toHaveBeenCalledWith({
      type: MSG.REPEAT_MODE,
      value: 2,
      _bootstrap: true,
    });
    expect(sibling.send).toHaveBeenCalledWith({
      type: MSG.SHUFFLE_MODE,
      value: true,
      _bootstrap: true,
    });
  });

  it('removes an anonymous one-session grant when that physical connection leaves', () => {
    const anonymous = makeIncomingConn('anonymous-admin');
    handleHostIncomingConnection(anonymous);
    bus.emit('network:grant-standard-room-administrator', {
      memberId: 'peer:anonymous-admin',
    });
    expect(getState('network.standardRoomAdministrators').has('peer:anonymous-admin')).toBe(true);

    anonymous.fire('close');

    expect(getState('network.standardRoomAdministrators').has('peer:anonymous-admin')).toBe(false);
  });

  it('removes an anonymous grant when the connection never opens and times out', () => {
    const anonymous = makeIncomingConn('anonymous-timeout');
    handleHostIncomingConnection(anonymous);
    bus.emit('network:grant-standard-room-administrator', {
      memberId: 'peer:anonymous-timeout',
    });

    vi.advanceTimersByTime(15_000);

    expect(getState('network.standardRoomAdministrators').has('peer:anonymous-timeout')).toBe(
      false,
    );
    expect(getState('network.connectedPeers')).toHaveLength(0);
    expect(getState('network.activeHostConnByPeerId').has('anonymous-timeout')).toBe(false);
    expect(anonymous.close).toHaveBeenCalledTimes(1);
  });

  it('names open-timeout as the cause when a connection never opens', () => {
    const conn = makeIncomingConn('never-opens');
    handleHostIncomingConnection(conn);

    vi.advanceTimersByTime(15_000);

    expect(conn.close).toHaveBeenCalledExactlyOnceWith('open-timeout');
  });

  it('does not transfer an anonymous grant to a replacement connection with the same peer ID', () => {
    const original = makeIncomingConn('anonymous-replaced');
    handleHostIncomingConnection(original);
    bus.emit('network:grant-standard-room-administrator', {
      memberId: 'peer:anonymous-replaced',
    });

    const replacement = makeIncomingConn('anonymous-replaced');
    handleHostIncomingConnection(replacement);

    expect(getState('network.standardRoomAdministrators').has('peer:anonymous-replaced')).toBe(
      false,
    );
    expect(getState('network.connectedPeers')).toEqual([
      expect.objectContaining({
        id: 'anonymous-replaced',
        conn: replacement,
        isAuthenticated: false,
        isOp: false,
      }),
    ]);
    expect(getState('network.activeHostConnByPeerId').get('anonymous-replaced')).toBe(replacement);
  });

  it('projects a retained account grant onto an authenticated replacement connection', () => {
    const identity = verifiedIdentity();
    const original = makeVerifiedIncomingConn('authenticated-replaced', identity);
    handleHostIncomingConnection(original);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    const replacement = makeVerifiedIncomingConn('authenticated-replaced', identity);
    handleHostIncomingConnection(replacement);

    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);
    expect(getState('network.connectedPeers')).toEqual([
      expect.objectContaining({
        id: 'authenticated-replaced',
        conn: replacement,
        memberId: identity.memberId,
        isAuthenticated: true,
        isOp: true,
      }),
    ]);
  });

  it('retains an authenticated grant when its pre-open connection times out', () => {
    const identity = verifiedIdentity();
    const authenticated = makeVerifiedIncomingConn('authenticated-timeout', identity);
    handleHostIncomingConnection(authenticated);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    vi.advanceTimersByTime(15_000);

    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);
    expect(getState('network.connectedPeers')).toHaveLength(0);
    expect(authenticated.close).toHaveBeenCalledTimes(1);
  });

  it('downgrades an expired identity but restores its remembered grant after reassertion', () => {
    const identity = verifiedIdentity();
    const conn = makeVerifiedIncomingConn('expiring-device', identity);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    conn.fire('identity', null, 'expired');
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      id: 'expiring-device',
      isAuthenticated: false,
      isOp: false,
    });
    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);
    expect(conn.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE, silent: true });

    conn.fire('identity', identity);
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      memberId: identity.memberId,
      isAuthenticated: true,
      isOp: true,
    });
    expect(
      conn.send.mock.calls
        .map(([message]) => message)
        .filter((message) => (message as { type?: string }).type === MSG.OPERATOR_GRANT)
        .at(-1),
    ).toEqual(expect.objectContaining({ type: MSG.OPERATOR_GRANT, silent: true }));
  });

  it('retains an account grant across explicit logout after its lease expired', () => {
    const identity = verifiedIdentity();
    const conn = makeVerifiedIncomingConn('logout-after-expiry', identity);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    conn.fire('identity', null, 'expired');
    conn.send.mockClear();
    conn.fire('identity', null, 'explicit');

    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isAuthenticated: false,
      isOp: false,
    });
    expect(conn.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE, silent: true });
  });

  it('revokes a remembered grant when the server confirms account deletion after lease expiry', () => {
    const identity = verifiedIdentity();
    const conn = makeVerifiedIncomingConn('deleted-after-expiry', identity);
    handleHostIncomingConnection(conn);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    conn.fire('identity', null, 'expired');
    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);

    bus.emit('network:standard-room-account-deleted', { memberId: identity.memberId });

    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(false);
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isAuthenticated: false,
      isOp: false,
    });
  });

  it('keeps a remembered account grant after every live device logs out', () => {
    const identity = verifiedIdentity();
    const first = makeVerifiedIncomingConn('logout-device-a', identity);
    const second = makeVerifiedIncomingConn('logout-device-b', identity);
    handleHostIncomingConnection(first);
    handleHostIncomingConnection(second);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    first.fire('identity', null, 'explicit');
    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);
    expect(
      getState('network.connectedPeers').find((peer) => peer.id === 'logout-device-b'),
    ).toMatchObject({
      isOp: true,
    });

    second.fire('identity', null, 'explicit');
    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);
    expect(
      getState('network.connectedPeers').filter((peer) => peer.isOp || peer.isAuthenticated),
    ).toHaveLength(0);
  });

  it('revokes the account grant only for a trusted account-deleted identity event', () => {
    const identity = verifiedIdentity();
    const conn = makeVerifiedIncomingConn('deleted-account-device', identity);
    handleHostIncomingConnection(conn);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    conn.fire('identity', null, 'deleted');

    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(false);
    expect(getState('network.connectedPeers')[0]).toMatchObject({
      isAuthenticated: false,
      isOp: false,
    });
  });

  it('keeps delegated permissions narrow when updating an administrator', () => {
    const identity = verifiedIdentity();
    const conn = makeVerifiedIncomingConn('limited-admin', identity);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    bus.emit('network:grant-standard-room-administrator', {
      memberId: identity.memberId,
      permissions: {
        'media.add': true,
        'playback.control': false,
        'members.kick': false,
        'chat.notice': false,
      },
    });

    expect(getState('network.connectedPeers')[0].roomCapabilities).toEqual([
      'effects.control',
      'media.add',
      'queue.mutate',
      'asset.upload',
    ]);

    bus.emit('network:update-standard-room-administrator', {
      memberId: identity.memberId,
      permissions: {
        'media.add': false,
        'playback.control': true,
        'members.kick': false,
        'chat.notice': false,
      },
    });

    expect(getState('network.connectedPeers')[0].roomCapabilities).toEqual([
      'effects.control',
      'playback.control',
    ]);
    expect(
      conn.send.mock.calls
        .map(([message]) => message)
        .filter((message) => (message as { type?: string }).type === MSG.OPERATOR_GRANT)
        .at(-1),
    ).toEqual({
      type: MSG.OPERATOR_GRANT,
      capabilities: ['effects.control', 'playback.control'],
      silent: true,
    });
  });

  it('kicks all live devices for one verified member and revokes the grant', () => {
    const identity = verifiedIdentity();
    const first = makeVerifiedIncomingConn('kick-device-a', identity);
    const second = makeVerifiedIncomingConn('kick-device-b', identity);
    const other = makeVerifiedIncomingConn(
      'other-account-device',
      verifiedIdentity('member_zyxwvutsrqponmlkjihgfe', 'Jisu', 2),
    );
    handleHostIncomingConnection(first);
    handleHostIncomingConnection(second);
    handleHostIncomingConnection(other);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    bus.emit('network:request-kick-standard-room-member', { memberId: identity.memberId });

    expect(first.send).toHaveBeenCalledWith({ type: MSG.KICK_DEVICE });
    expect(second.send).toHaveBeenCalledWith({ type: MSG.KICK_DEVICE });
    expect(other.send).not.toHaveBeenCalledWith({ type: MSG.KICK_DEVICE });
    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(false);
    vi.advanceTimersByTime(300);
    expect(first.close).toHaveBeenCalled();
    expect(second.close).toHaveBeenCalled();
    expect(other.close).not.toHaveBeenCalled();
  });

  it("keeps the host's own devices when a kick names the host's own account", () => {
    const identity = verifiedIdentity();
    setAuthenticatedPhysicalHost(identity);
    const ownerSibling = makeVerifiedIncomingConn('owner-sibling-device', identity);
    handleHostIncomingConnection(ownerSibling);

    bus.emit('network:request-kick-standard-room-member', { memberId: identity.memberId });

    vi.advanceTimersByTime(300);
    expect(ownerSibling.send).not.toHaveBeenCalledWith({ type: MSG.KICK_DEVICE });
    expect(ownerSibling.close).not.toHaveBeenCalled();
  });

  it('removes every connected device after a committed "Everyone rejoins" and keeps account grants', () => {
    const identity = verifiedIdentity();
    setAuthenticatedPhysicalHost(identity);
    // The owner's other device, an account administrator, and an anonymous guest.
    const ownerSibling = makeVerifiedIncomingConn('owner-sibling-device', identity);
    const administrator = makeVerifiedIncomingConn(
      'administrator-device',
      verifiedIdentity('member_zyxwvutsrqponmlkjihgfe', 'Jisu', 2),
    );
    const anonymous = makeIncomingConn('anonymous-device');
    handleHostIncomingConnection(ownerSibling);
    handleHostIncomingConnection(administrator);
    handleHostIncomingConnection(anonymous);
    completeStandardJoin(ownerSibling);
    completeStandardJoin(administrator, BOOTSTRAP_ID_B);
    bus.emit('network:grant-standard-room-administrator', {
      memberId: 'member_zyxwvutsrqponmlkjihgfe',
    });
    const closed = makeIncomingConn('closed-device');
    setState('network.connectedPeers', [
      ...getState('network.connectedPeers'),
      { ...makePeer(closed), id: 'closed-device', conn: { ...closed, open: false } },
    ]);

    bus.emit('network:room-pin-revoke-present', 'room-pin-changed');

    for (const conn of [ownerSibling, administrator, anonymous]) {
      expect(conn.send).toHaveBeenCalledWith({
        type: MSG.KICK_DEVICE,
        reason: 'room-pin-changed',
      });
      expect(conn.close).not.toHaveBeenCalled();
    }
    expect(closed.send).not.toHaveBeenCalled();
    // People regain an account-linked grant when they re-enter with the new PIN.
    expect(
      getState('network.standardRoomAdministrators').has('member_zyxwvutsrqponmlkjihgfe'),
    ).toBe(true);
    vi.advanceTimersByTime(300);
    for (const conn of [ownerSibling, administrator, anonymous]) {
      expect(conn.close).toHaveBeenCalledOnce();
    }
  });

  it('ignores a PIN revoke request outside a Standard-room host', () => {
    const conn = makeIncomingConn('guest-device');
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    conn.send.mockClear();
    setState('room.context', { ...getState('room.context'), kind: 'pro' });

    bus.emit('network:room-pin-revoke-present', 'room-pin-enabled');

    expect(conn.send).not.toHaveBeenCalled();
  });

  it('disconnects one physical device while preserving its sibling and member grant', () => {
    const identity = verifiedIdentity();
    const first = makeVerifiedIncomingConn('physical-device-a', identity);
    const second = makeVerifiedIncomingConn('physical-device-b', identity);
    handleHostIncomingConnection(first);
    handleHostIncomingConnection(second);
    completeStandardJoin(first);
    completeStandardJoin(second, BOOTSTRAP_ID_B);
    bus.emit('network:grant-standard-room-administrator', { memberId: identity.memberId });

    bus.emit('network:request-kick-standard-room-device', { peerId: 'physical-device-a' });

    expect(first.send).toHaveBeenCalledWith({ type: MSG.KICK_DEVICE });
    expect(second.send).not.toHaveBeenCalledWith({ type: MSG.KICK_DEVICE });
    expect(getState('network.standardRoomAdministrators').has(identity.memberId)).toBe(true);
    vi.advanceTimersByTime(300);
    expect(first.close).toHaveBeenCalled();
    expect(second.close).not.toHaveBeenCalled();
  });
});

describe('removal notices', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setState('setup.sessionStarted', true);
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  const otherDeviceName = (code: string) => t('connect.device_label_other', { code });

  function joinGuest(peerId: string, bootstrapId = BOOTSTRAP_ID_A): FiringConn {
    const conn = makeVerifiedIncomingConn(peerId);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn, bootstrapId);
    mocks.showToast.mockClear();
    return conn;
  }

  it.each([
    [
      'a member',
      () => {
        bus.emit('network:request-kick-standard-room-member', {
          memberId: verifiedIdentity().memberId,
        });
      },
      () => t('toast.device_kicked', { name: 'Minsu' }),
    ],
    [
      'one device',
      () => {
        bus.emit('network:request-kick-standard-room-device', { peerId: 'removed-device' });
      },
      () => t('toast.physical_device_kicked', { name: otherDeviceName('VICE') }),
    ],
  ])('tells the host once that it removed %s', (_label, remove, notice) => {
    const conn = joinGuest('removed-device');

    remove();
    vi.advanceTimersByTime(300);
    conn.fire('close');

    expect(mocks.showToast.mock.calls).toEqual([[notice()]]);
  });

  it('removes an administrator without a second notice about the permission', () => {
    const conn = joinGuest('removed-device');
    const { memberId } = verifiedIdentity();
    bus.emit('network:grant-standard-room-administrator', { memberId });
    conn.send.mockClear();

    bus.emit('network:request-kick-standard-room-member', { memberId });

    const types = conn.send.mock.calls.map(([message]) => (message as { type: string }).type);
    expect(conn.send).toHaveBeenCalledWith({ type: MSG.OPERATOR_REVOKE, silent: true });
    // A removed device reads nothing after the kick.
    expect(types.indexOf(MSG.KICK_DEVICE)).toBeLessThan(types.indexOf(MSG.OPERATOR_REVOKE));
    expect(types.filter((type) => type === MSG.OPERATOR_REVOKE)).toHaveLength(1);
    // Requests in the moment before the close are refused.
    expect(getState('network.connectedPeers')[0]).toMatchObject({ isOp: false });
  });

  it.each([
    ['without an account', null],
    ['with an account', verifiedIdentity()],
  ])('shows a removed administrator %s nothing beside the removal', async (_label, identity) => {
    const { initGuestProtocolHandlers } = await import('../guest.ts');
    const conn = makeIncomingConn('removed-device');
    conn.roomIdentity = identity;
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn);
    const memberId = identity?.memberId ?? 'peer:removed-device';
    bus.emit('network:grant-standard-room-administrator', { memberId });
    bus.emit('network:request-kick-standard-room-member', { memberId });
    const frames = conn.send.mock.calls.map(([frame]) => frame);

    // The same frames on the device of the removed person.
    clearAllManagedTimers();
    resetState();
    mocks.showToast.mockClear();
    initGuestProtocolHandlers();
    const hostConn = makeIncomingConn('host-1');
    setState('network.appRole', 'guest');
    setState('network.myId', 'removed-device');
    setState('network.hostConn', hostConn);
    const removed = vi.fn();
    const stopListening = bus.on('network:kicked-explicitly', removed);
    for (const frame of frames) await handleData(frame, hostConn);
    stopListening();

    expect(removed).toHaveBeenCalledOnce();
    expect(mocks.showToast.mock.calls).toEqual([[t('network.op_granted')]]);
  });

  it.each(['network:kick-device', 'network:kick-physical-device'] as const)(
    'leaves the notice of an administrator’s removal to that administrator (%s)',
    (event) => {
      const conn = joinGuest('removed-device');

      bus.emit(event, 'removed-device');
      conn.fire('error', new Error('channel closed'));

      expect(conn.send).toHaveBeenCalledWith({ type: MSG.KICK_DEVICE });
      expect(mocks.showToast).not.toHaveBeenCalled();
    },
  );

  it('does not call people disconnected when a new PIN sends them out', () => {
    const conn = joinGuest('removed-device');

    bus.emit('network:room-pin-revoke-present', 'room-pin-changed');
    conn.fire('close');

    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('still announces a removed person who comes back and then loses the connection', () => {
    const removed = joinGuest('removed-device');
    bus.emit('network:request-kick-standard-room-device', { peerId: 'removed-device' });
    removed.fire('close');
    const back = joinGuest('removed-device', BOOTSTRAP_ID_B);

    back.fire('close');

    expect(mocks.showToast.mock.calls).toEqual([
      [t('toast.device_disconnected', { name: 'Minsu' })],
    ]);
  });
});

describe('departure notices', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setState('setup.sessionStarted', true);
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  const deviceName = (code: string) => t('connect.device_label_other', { code });

  function join(peerId: string, bootstrapId: string, identity = verifiedIdentity()): FiringConn {
    const conn = makeVerifiedIncomingConn(peerId, identity);
    handleHostIncomingConnection(conn);
    completeStandardJoin(conn, bootstrapId);
    return conn;
  }

  function leaveRows(conn: FiringConn): unknown[] {
    return conn.send.mock.calls
      .map(([message]) => message as { i18nKey?: string })
      .filter((message) => message.i18nKey === 'chat.peer_disconnected');
  }

  it.each([
    ['close', 'toast.device_disconnected'],
    ['error', 'toast.device_conn_error'],
  ] as const)(
    'names only the device while the person is still here on another one (%s)',
    (event, toastKey) => {
      const laptop = join('laptop-AB12', BOOTSTRAP_ID_A);
      const phone = join('phone-CD34', BOOTSTRAP_ID_B);
      mocks.showToast.mockClear();

      laptop.fire(event, new Error('gone'));
      expect(mocks.showToast.mock.calls).toEqual([[t(toastKey, { name: deviceName('AB12') })]]);
      expect(leaveRows(phone)).toEqual([]);

      // Later than the devices that share one counting toast.
      vi.advanceTimersByTime(2000);
      mocks.showToast.mockClear();
      phone.fire(event, new Error('gone'));
      expect(mocks.showToast.mock.calls).toEqual([[t(toastKey, { name: 'Minsu' })]]);
    },
  );

  it('does not tell the host that the host lost the connection', () => {
    setAuthenticatedPhysicalHost(verifiedIdentity());
    const laptop = join('laptop-AB12', BOOTSTRAP_ID_A);
    mocks.showToast.mockClear();

    laptop.fire('close');

    expect(mocks.showToast.mock.calls).toEqual([
      [t('toast.device_disconnected', { name: deviceName('AB12') })],
    ]);
  });

  it('announces a guest whose App stopped answering once, as any lost connection', () => {
    const other = join(
      'other-device',
      BOOTSTRAP_ID_A,
      verifiedIdentity('member_zyxwvutsrqponmlkjihgfe', 'Jisu', 2),
    );
    const frozen = join('frozen-device', BOOTSTRAP_ID_B);
    // Both links still look alive, as when only the App on the other side stopped.
    for (const conn of [other, frozen]) {
      Object.assign(conn, { peerConnection: { connectionState: 'connected' } });
    }
    mocks.showToast.mockClear();
    initHeartbeatMonitor();

    vi.advanceTimersByTime(80_000);
    recordPeerHeartbeat(other);
    vi.advanceTimersByTime(20_000);
    expect(getState('network.connectedPeers').map((peer) => peer.id)).toEqual(['other-device']);
    frozen.fire('close');

    expect(mocks.showToast.mock.calls).toEqual([
      [t('toast.device_disconnected', { name: 'Minsu' })],
    ]);
    expect(leaveRows(other)).toHaveLength(1);
  });
});

describe('a guest that carries the host id', () => {
  it('is closed before it can enter the device list', () => {
    const guest = makeIncomingConn('guest-honest');
    handleHostIncomingConnection(guest);
    const listUpdate = vi.fn();
    const stop = bus.on('network:device-list', listUpdate);

    const impostor = makeIncomingConn('host-1');
    handleHostIncomingConnection(impostor);
    completeStandardJoin(impostor);
    stop();

    expect(impostor.close).toHaveBeenCalledOnce();
    expect(listUpdate).not.toHaveBeenCalled();
    expect(getState('network.connectedPeers').map((peer) => peer.id)).toEqual(['guest-honest']);
  });
});

describe('host close causes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearAllManagedTimers();
    vi.useRealTimers();
  });

  it('names transport-error when the host closes a connection after its error', () => {
    const conn = makeIncomingConn('guest-errored');
    handleHostIncomingConnection(conn);
    conn.fire('open');

    conn.fire('error', new Error('channel failed'));

    expect(conn.close).toHaveBeenCalledExactlyOnceWith('transport-error');
    expect(getState('network.connectedPeers')).toHaveLength(0);
    expect(getState('network.activeHostConnByPeerId').has(conn.peer)).toBe(false);
  });

  it('names transport-error when a replaced connection reports a late error', () => {
    const replaced = makeIncomingConn('guest-errored-replaced');
    const replacement = makeIncomingConn('guest-errored-replaced');
    handleHostIncomingConnection(replaced);
    handleHostIncomingConnection(replacement);

    replaced.fire('error', new Error('late channel failure'));

    // The replacement's close is deliberate and names nothing; only the close
    // that the error drives names a cause.
    expect(replaced.close.mock.calls).toEqual([[], ['transport-error']]);
    expect(replacement.close).not.toHaveBeenCalled();
    expect(getState('network.activeHostConnByPeerId').get(replacement.peer)).toBe(replacement);
  });

  it.each([
    {
      failure: 'no HELLO before the bootstrap deadline',
      run: (conn: FiringConn) => {
        conn.fire('open');
        vi.advanceTimersByTime(JOIN_BOOTSTRAP_TIMEOUT_MS);
      },
    },
    {
      failure: 'an application frame before HELLO',
      run: (conn: FiringConn) => {
        conn.fire('open');
        conn.fire('data', { type: MSG.SYNC_PING, pingId: 1, guestTime: 1 });
      },
    },
    {
      failure: 'a WELCOME that cannot be sent',
      run: (conn: FiringConn) => {
        conn.send.mockImplementation(() => {
          throw new Error('send failed');
        });
        conn.fire('open');
      },
    },
  ])('names join-bootstrap-failed when a standard join fails on $failure', ({ run }) => {
    const conn = makeIncomingConn('guest-bootstrap-failed');
    handleHostIncomingConnection(conn);

    run(conn);

    expect(conn.close).toHaveBeenCalledExactlyOnceWith('join-bootstrap-failed');
    expect(getState('network.connectedPeers')).toHaveLength(0);
  });
});
