import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import type { ConnectedPeer, DataConnection, ProtocolMsg } from '../../types/index.ts';
import {
  acceptStandardQueueMutationRequest,
  initStandardQueueMutationAuthority,
  onStandardQueueMutationEnd,
  recordStandardQueueMutationSettlement,
  sendStandardQueueMutationRequest,
  settleStandardQueueMutationRequest,
  standardQueueMutationTimingForTests,
} from '../queue-mutation-authority.ts';
import { handleData } from '../protocol.ts';
import { STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES } from '../standard-room-authority.ts';
import { administratorCapabilities } from './__helpers__/administrator-capabilities.ts';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_REQUEST_ID = '33333333-3333-4333-8333-333333333333';
const THIRD_REQUEST_ID = '40000000-0000-4000-8000-000000000004';
const QUEUE_ITEM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FIRST_QUEUE_ITEM_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function connection(peer = 'peer-1'): DataConnection & { send: ReturnType<typeof vi.fn> } {
  return { peer, open: true, send: vi.fn() } as unknown as DataConnection & {
    send: ReturnType<typeof vi.fn>;
  };
}

function connectedPeer(conn: DataConnection, isOp = true): ConnectedPeer {
  return {
    id: conn.peer,
    slot: 1,
    label: 'Peer 1',
    conn,
    isOp,
    roomCapabilities: isOp ? administratorCapabilities() : [],
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 1,
    connectionType: 'local',
    lastHeartbeat: Date.now(),
  };
}

function configureGuest(conn: DataConnection): void {
  setState('network.appRole', 'guest');
  setState('network.hostConn', conn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', ['media.add']);
}

function configureHost(conn: DataConnection): void {
  setState('network.appRole', 'host');
  setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
  setState('network.connectedPeers', [connectedPeer(conn)]);
}

function addYoutubeRequest(): ProtocolMsg<typeof MSG.REQUEST_PLAYLIST_ADD_YOUTUBE> {
  return {
    type: MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
    requestId: REQUEST_ID,
    baseRevision: 0,
    sourceUrl: 'https://www.youtube.com/watch?v=a1B2c3D4e5F',
    title: 'Test video',
  };
}

function moveRequest(
  requestId: string,
  beforeQueueItemId: string | null,
): ProtocolMsg<typeof MSG.REQUEST_PLAYLIST_REORDER> {
  return {
    type: MSG.REQUEST_PLAYLIST_REORDER,
    requestId,
    baseRevision: 0,
    queueItemId: QUEUE_ITEM_ID,
    beforeQueueItemId,
  };
}

function switchRequest(
  requestId: string,
  slot: number,
): ProtocolMsg<typeof MSG.REQUEST_PLAYLIST_SWITCH> {
  return { type: MSG.REQUEST_PLAYLIST_SWITCH, requestId, baseRevision: 0, slot };
}

beforeEach(() => {
  vi.useFakeTimers();
  resetState();
  initStandardQueueMutationAuthority();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('standard queue mutation result fence', () => {
  it.each([
    'https://www.youtube.com/watch?v=a1B2c3D4e5F',
    'https://www.youtube.com/playlist?list=PLtest',
  ])('reports a silent legacy host without retrying %s', (sourceUrl) => {
    const conn = connection('host');
    configureGuest(conn);
    const failures: Array<[string, string | null]> = [];
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', (reason, code) => {
      failures.push([reason, code]);
    });

    expect(sendStandardQueueMutationRequest({ ...addYoutubeRequest(), sourceUrl })).toBe(true);
    expect(conn.send).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(standardQueueMutationTimingForTests.acceptTimeoutMs);
    expect(failures).toEqual([['accept-timeout', null]]);
    expect(conn.send).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('keeps a request the host has not answered, and sends the same one when it is repeated', async () => {
    const conn = connection('host');
    configureGuest(conn);
    const failures: Array<[string, string | null]> = [];
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', (reason, code) => {
      failures.push([reason, code]);
    });
    const firstApplied = vi.fn();
    const repeatApplied = vi.fn();
    const otherApplied = vi.fn();
    const original = addYoutubeRequest();
    const { acceptTimeoutMs, youtubeAddSettleTimeoutMs } = standardQueueMutationTimingForTests;

    sendStandardQueueMutationRequest(original, { onApplied: firstApplied });
    // A sleeping host is silent for minutes. Nothing claims a failure meanwhile.
    vi.advanceTimersByTime(youtubeAddSettleTimeoutMs * 2);
    expect(failures).toEqual([['accept-timeout', null]]);

    setState('playlist.revision', 3);
    const repeat = { ...original, requestId: OTHER_REQUEST_ID, baseRevision: 3, title: 'Later' };
    const other = {
      ...original,
      requestId: '40000000-0000-4000-8000-000000000004',
      sourceUrl: 'https://www.youtube.com/watch?v=Z1B2c3D4e5F',
    };
    expect(sendStandardQueueMutationRequest(repeat, { onApplied: repeatApplied })).toBe(true);
    expect(sendStandardQueueMutationRequest(other, { onApplied: otherApplied })).toBe(true);
    expect(vi.mocked(conn.send).mock.calls.map(([message]) => message)).toEqual([
      original,
      original,
      other,
    ]);
    vi.advanceTimersByTime(acceptTimeoutMs);
    expect(failures).toEqual(Array(3).fill(['accept-timeout', null]));

    // The host wakes up and answers both copies of the first request.
    const answer = {
      type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
      requestId: original.requestId,
      phase: 'accepted',
      outcome: null,
      revision: 3,
      code: null,
    } as const;
    await handleData(answer, conn);
    await handleData({ ...answer, phase: 'settled', outcome: 'applied', revision: 4 }, conn);
    await handleData(answer, conn);
    await handleData({ ...answer, phase: 'settled', outcome: 'applied', revision: 4 }, conn);
    vi.advanceTimersByTime(youtubeAddSettleTimeoutMs * 2);

    expect(firstApplied).not.toHaveBeenCalled();
    expect(repeatApplied).toHaveBeenCalledOnce();
    expect(otherApplied).not.toHaveBeenCalled();
    expect(failures).toHaveLength(3);
    // Answered: the same track asked for again is a new request.
    sendStandardQueueMutationRequest(repeat);
    expect(conn.send).toHaveBeenLastCalledWith(repeat);
    unsubscribe();
  });

  it.each([
    [
      'move',
      moveRequest(REQUEST_ID, FIRST_QUEUE_ITEM_ID),
      moveRequest(OTHER_REQUEST_ID, null),
      moveRequest(THIRD_REQUEST_ID, FIRST_QUEUE_ITEM_ID),
    ],
    [
      'playlist switch',
      switchRequest(REQUEST_ID, 1),
      switchRequest(OTHER_REQUEST_ID, 2),
      switchRequest(THIRD_REQUEST_ID, 1),
    ],
  ])(
    'sends a late %s again as a new request, so the last one counts',
    (_name, first, other, last) => {
      const conn = connection('host');
      configureGuest(conn);
      setState('network.standardRoomCapabilities', ['queue.mutate']);

      // The host is late. It applies each request ID once, in the order sent.
      sendStandardQueueMutationRequest(first);
      vi.advanceTimersByTime(1_200);
      sendStandardQueueMutationRequest(other);
      vi.advanceTimersByTime(1_800);
      sendStandardQueueMutationRequest(last);

      expect(conn.send.mock.calls.map(([message]) => message)).toEqual([first, other, last]);
    },
  );

  it.each(['asked for', 'arrived'])(
    'sends a late track again as a new request when a playlist switch was %s since',
    (switched) => {
      const conn = connection('host');
      configureGuest(conn);
      setState('network.standardRoomCapabilities', ['media.add', 'queue.mutate']);
      setState('playlist.slots', { activeSlot: 0, slots: [] });
      const first = addYoutubeRequest();
      const again = { ...first, requestId: THIRD_REQUEST_ID };

      // The host adds a track to the playlist that is open when it reads the request.
      sendStandardQueueMutationRequest(first);
      if (switched === 'arrived') {
        setState('playlist.slots', { activeSlot: 2, slots: [] });
      } else {
        sendStandardQueueMutationRequest(switchRequest(OTHER_REQUEST_ID, 2));
      }
      vi.advanceTimersByTime(standardQueueMutationTimingForTests.acceptTimeoutMs);
      sendStandardQueueMutationRequest(again);
      expect(conn.send).toHaveBeenLastCalledWith(again);

      // Nothing was switched since that one, so it is the request to repeat now.
      vi.advanceTimersByTime(standardQueueMutationTimingForTests.acceptTimeoutMs);
      sendStandardQueueMutationRequest({ ...first, requestId: QUEUE_ITEM_ID });
      expect(conn.send).toHaveBeenLastCalledWith(again);
    },
  );

  describe('a late request that the host has accepted but not settled', () => {
    const original = {
      ...addYoutubeRequest(),
      sourceUrl: 'https://www.youtube.com/playlist?list=PLtest',
    };
    const repeat = { ...original, requestId: OTHER_REQUEST_ID, baseRevision: 3 };
    const answer: ProtocolMsg<typeof MSG.OPERATOR_QUEUE_MUTATION_RESULT> = {
      type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
      requestId: original.requestId,
      phase: 'accepted',
      outcome: null,
      revision: 0,
      code: null,
    };
    const applied = { ...answer, phase: 'settled', outcome: 'applied', revision: 1 } as const;
    const { acceptTimeoutMs, youtubeAddSettleTimeoutMs } = standardQueueMutationTimingForTests;
    let conn: ReturnType<typeof connection>;
    let failures: string[];
    let unsubscribe: () => void;

    beforeEach(() => {
      conn = connection('host');
      configureGuest(conn);
      failures = [];
      unsubscribe = bus.on('standard-room:queue-mutation-failed', (reason) => {
        failures.push(reason);
      });
    });

    afterEach(() => unsubscribe());

    const sent = (): unknown[] => vi.mocked(conn.send).mock.calls.map(([message]) => message);

    it('sends the same one when it is repeated, without a second waiting notice', async () => {
      const onApplied = vi.fn();
      sendStandardQueueMutationRequest(original);
      vi.advanceTimersByTime(acceptTimeoutMs);
      await handleData(answer, conn);

      expect(sendStandardQueueMutationRequest(repeat, { onApplied })).toBe(true);
      await handleData(answer, conn);
      vi.advanceTimersByTime(acceptTimeoutMs * 2);
      expect(sent()).toEqual([original, original]);
      expect(failures).toEqual(['accept-timeout']);

      await handleData(applied, conn);
      await handleData(applied, conn);
      vi.advanceTimersByTime(youtubeAddSettleTimeoutMs * 2);
      expect(onApplied).toHaveBeenCalledOnce();
      expect(failures).toEqual(['accept-timeout']);

      sendStandardQueueMutationRequest(repeat);
      expect(conn.send).toHaveBeenLastCalledWith(repeat);
    });

    it('keeps it after the settle time, for a repeat and for a late confirmation', async () => {
      const firstApplied = vi.fn();
      const repeatApplied = vi.fn();
      sendStandardQueueMutationRequest(original, { onApplied: firstApplied });
      await handleData(answer, conn);
      vi.advanceTimersByTime(youtubeAddSettleTimeoutMs);
      expect(failures).toEqual(['settle-timeout']);

      sendStandardQueueMutationRequest(repeat, { onApplied: repeatApplied });
      expect(sent()).toEqual([original, original]);
      // The host is still silent, so the repeat is reported as waiting too.
      vi.advanceTimersByTime(acceptTimeoutMs);
      expect(failures).toEqual(['settle-timeout', 'accept-timeout']);

      await handleData(answer, conn);
      await handleData(applied, conn);
      vi.advanceTimersByTime(youtubeAddSettleTimeoutMs * 2);
      expect(firstApplied).not.toHaveBeenCalled();
      expect(repeatApplied).toHaveBeenCalledOnce();
      expect(failures).toHaveLength(2);
    });

    it('confirms it when the host settles it after the settle time', async () => {
      const onApplied = vi.fn();
      sendStandardQueueMutationRequest(original, { onApplied });
      await handleData(answer, conn);
      vi.advanceTimersByTime(youtubeAddSettleTimeoutMs);
      await handleData(applied, conn);
      expect(onApplied).toHaveBeenCalledOnce();
      expect(failures).toEqual(['settle-timeout']);
    });

    it('keeps it when the host repeats an unchanged grant', () => {
      sendStandardQueueMutationRequest(original);
      vi.advanceTimersByTime(acceptTimeoutMs);
      setState('network.standardRoomCapabilities', ['media.add']);
      sendStandardQueueMutationRequest(repeat);
      expect(sent()).toEqual([original, original]);
    });

    it('ends what it shows when it is reported as late, and shows it again for a repeat', async () => {
      const firstEnded = vi.fn();
      const repeatEnded = vi.fn();
      sendStandardQueueMutationRequest(original);
      onStandardQueueMutationEnd(original.requestId, firstEnded);
      vi.advanceTimersByTime(acceptTimeoutMs - 1);
      expect(firstEnded).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(firstEnded).toHaveBeenCalledOnce();

      sendStandardQueueMutationRequest(repeat);
      onStandardQueueMutationEnd(repeat.requestId, repeatEnded);
      await handleData(answer, conn);
      expect(repeatEnded).not.toHaveBeenCalled();
      await handleData(applied, conn);
      expect(repeatEnded).toHaveBeenCalledOnce();
      expect(firstEnded).toHaveBeenCalledOnce();
    });

    it('tells the latest sender when the host refuses it late', async () => {
      const firstRejected = vi.fn();
      const repeatRejected = vi.fn();
      sendStandardQueueMutationRequest(original, { onRejected: firstRejected });
      vi.advanceTimersByTime(acceptTimeoutMs);
      sendStandardQueueMutationRequest(repeat, { onRejected: repeatRejected });
      await handleData(answer, conn);
      await handleData(
        { ...answer, phase: 'settled', outcome: 'rejected', code: 'demo-active' },
        conn,
      );
      expect(firstRejected).not.toHaveBeenCalled();
      expect(repeatRejected).toHaveBeenCalledOnce();
      expect(failures).toEqual(['accept-timeout', 'rejected']);
    });

    it('keeps it when a repeat cannot be sent', () => {
      const ended = vi.fn();
      sendStandardQueueMutationRequest(original);
      vi.advanceTimersByTime(acceptTimeoutMs);
      conn.send.mockImplementationOnce(() => {
        throw new Error('buffer full');
      });
      expect(sendStandardQueueMutationRequest(repeat)).toBe(false);
      onStandardQueueMutationEnd(repeat.requestId, ended);
      expect(ended).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(acceptTimeoutMs * 2);
      expect(failures).toEqual(['accept-timeout', 'send-failed']);
      sendStandardQueueMutationRequest(repeat);
      expect(sent()).toEqual([original, original, original]);
    });
  });

  it('accepts then settles without writing guest playlist state', async () => {
    const conn = connection('host');
    configureGuest(conn);
    setState('playlist.revision', 4);
    const failures = vi.fn();
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', failures);

    sendStandardQueueMutationRequest(addYoutubeRequest());
    await handleData(
      {
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        requestId: REQUEST_ID,
        phase: 'accepted',
        outcome: null,
        revision: 4,
        code: null,
      },
      conn,
    );
    await handleData(
      {
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        requestId: REQUEST_ID,
        phase: 'settled',
        outcome: 'applied',
        revision: 5,
        code: null,
      },
      conn,
    );
    vi.advanceTimersByTime(standardQueueMutationTimingForTests.youtubeAddSettleTimeoutMs + 1);

    expect(failures).not.toHaveBeenCalled();
    expect(getState('playlist.items')).toEqual([]);
    expect(getState('playlist.revision')).toBe(4);
    expect(conn.send).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('tells the sender of a refusal, but not of a request that got no answer', async () => {
    const conn = connection('host');
    configureGuest(conn);
    const onRejected = vi.fn();
    const onApplied = vi.fn();
    expect(sendStandardQueueMutationRequest(addYoutubeRequest(), { onApplied, onRejected })).toBe(
      true,
    );
    vi.advanceTimersByTime(standardQueueMutationTimingForTests.acceptTimeoutMs);
    expect(onRejected).not.toHaveBeenCalled();

    // Asked for again, the late request goes out once more under its own ID.
    sendStandardQueueMutationRequest(
      { ...addYoutubeRequest(), requestId: '88888888-8888-4888-8888-888888888888' },
      { onApplied, onRejected },
    );
    const { requestId } = vi.mocked(conn.send).mock.lastCall![0] as { requestId: string };
    expect(requestId).toBe(REQUEST_ID);
    for (const phase of ['accepted', 'settled'] as const) {
      await handleData(
        {
          type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
          requestId,
          phase,
          outcome: phase === 'settled' ? 'rejected' : null,
          revision: 0,
          code: phase === 'settled' ? 'conflict' : null,
        },
        conn,
      );
    }
    expect(onRejected).toHaveBeenCalledOnce();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('keeps the short settlement bound for a remove that never settles', async () => {
    const conn = connection('host');
    configureGuest(conn);
    setState('network.standardRoomCapabilities', ['queue.mutate']);
    const failures: Array<[string, string | null]> = [];
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', (reason, code) => {
      failures.push([reason, code]);
    });

    sendStandardQueueMutationRequest({
      type: MSG.REQUEST_PLAYLIST_REMOVE,
      requestId: REQUEST_ID,
      baseRevision: 0,
      queueItemIds: [QUEUE_ITEM_ID],
    });
    await handleData(
      {
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        requestId: REQUEST_ID,
        phase: 'accepted',
        outcome: null,
        revision: 0,
        code: null,
      },
      conn,
    );
    vi.advanceTimersByTime(standardQueueMutationTimingForTests.settleTimeoutMs);

    expect(failures).toEqual([['settle-timeout', null]]);
    unsubscribe();
  });

  it.each([
    'https://www.youtube.com/playlist?list=PLtest',
    'https://www.youtube.com/watch?v=a1B2c3D4e5F',
  ])('accepts one late YouTube addition after manifest work for %s', async (sourceUrl) => {
    const conn = connection('host');
    configureGuest(conn);
    const failures = vi.fn();
    const refresh = vi.fn();
    const stopFailure = bus.on('standard-room:queue-mutation-failed', failures);
    const stopRefresh = bus.on('playlist:refresh-requested', refresh);
    try {
      expect(sendStandardQueueMutationRequest({ ...addYoutubeRequest(), sourceUrl })).toBe(true);
      vi.advanceTimersByTime(2_400);
      await handleData(
        {
          type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
          requestId: REQUEST_ID,
          phase: 'accepted',
          outcome: null,
          revision: 0,
          code: null,
        },
        conn,
      );
      // A video addition shares the host's arrival-ordered commit lane with
      // preceding playlists. Both must survive the complete manifest budget.
      vi.advanceTimersByTime(60_000);
      expect(failures).not.toHaveBeenCalled();
      await handleData(
        {
          type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
          requestId: REQUEST_ID,
          phase: 'settled',
          outcome: 'applied',
          revision: 1,
          code: null,
        },
        conn,
      );
      // A repeated terminal response cannot replace the first settlement.
      await handleData(
        {
          type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
          requestId: REQUEST_ID,
          phase: 'settled',
          outcome: 'rejected',
          revision: 1,
          code: 'resolution-failed',
        },
        conn,
      );
      vi.advanceTimersByTime(65_001);
      expect(failures).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
      expect(conn.send).toHaveBeenCalledTimes(1);
      expect(getState('playlist.items')).toEqual([]);
      expect(getState('playlist.revision')).toBe(0);
    } finally {
      stopFailure();
      stopRefresh();
    }
  });

  it('bounds a silent accepted playlist at 65 seconds without restarting on duplicate ACKs', async () => {
    const conn = connection('host');
    configureGuest(conn);
    const failures = vi.fn();
    const refresh = vi.fn();
    const stopFailure = bus.on('standard-room:queue-mutation-failed', failures);
    const stopRefresh = bus.on('playlist:refresh-requested', refresh);
    const accepted: ProtocolMsg<typeof MSG.OPERATOR_QUEUE_MUTATION_RESULT> = {
      type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
      requestId: REQUEST_ID,
      phase: 'accepted',
      outcome: null,
      revision: 0,
      code: null,
    };
    try {
      sendStandardQueueMutationRequest({
        ...addYoutubeRequest(),
        sourceUrl: 'https://www.youtube.com/playlist?list=PLtest',
      });
      await handleData(accepted, conn);
      vi.advanceTimersByTime(64_999);
      await handleData(accepted, conn);
      expect(failures).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(failures).toHaveBeenCalledExactlyOnceWith('settle-timeout', null);
      await handleData({ ...accepted, phase: 'settled', outcome: 'applied', revision: 1 }, conn);
      vi.advanceTimersByTime(65_001);
      expect(failures).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(conn.send).toHaveBeenCalledTimes(1);
    } finally {
      stopFailure();
      stopRefresh();
    }
  });

  it.each(['connection', 'room', 'authority'] as const)(
    'cancels the long YouTube settlement and ignores a late result on %s loss',
    async (reason) => {
      const conn = connection('host');
      configureGuest(conn);
      const failures = vi.fn();
      const stopFailure = bus.on('standard-room:queue-mutation-failed', failures);
      const accepted: ProtocolMsg<typeof MSG.OPERATOR_QUEUE_MUTATION_RESULT> = {
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        requestId: REQUEST_ID,
        phase: 'accepted',
        outcome: null,
        revision: 0,
        code: null,
      };
      try {
        sendStandardQueueMutationRequest({
          ...addYoutubeRequest(),
          sourceUrl: 'https://www.youtube.com/playlist?list=PLtest',
        });
        await handleData(accepted, conn);
        vi.advanceTimersByTime(20_000);
        if (reason === 'connection') setState('network.hostConn', null);
        if (reason === 'room')
          setState('room.context', { ...getState('room.context'), kind: 'pro' });
        if (reason === 'authority') setState('network.isOperator', false);
        await handleData(
          { ...accepted, phase: 'settled', outcome: 'rejected', code: 'unauthorized' },
          conn,
        );
        vi.advanceTimersByTime(65_001);
        expect(failures).not.toHaveBeenCalled();
        expect(conn.send).toHaveBeenCalledTimes(1);
      } finally {
        stopFailure();
      }
    },
  );

  it.each([
    'applied',
    'playlist-refused',
    'playlist-too-long',
    'timeout',
    'connection',
    'permission',
    'reinit',
  ] as const)('ends what a request shows while it waits exactly once (%s)', async (ending) => {
    const conn = connection('host');
    configureGuest(conn);
    const ended = vi.fn();
    sendStandardQueueMutationRequest(addYoutubeRequest());
    onStandardQueueMutationEnd(REQUEST_ID, ended);
    const answer = {
      type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
      requestId: REQUEST_ID,
      revision: 0,
    } as const;
    await handleData({ ...answer, phase: 'accepted', outcome: null, code: null }, conn);
    expect(ended).not.toHaveBeenCalled();

    if (ending === 'applied') {
      await handleData({ ...answer, phase: 'settled', outcome: 'applied', code: null }, conn);
    } else if (ending === 'timeout') {
      vi.advanceTimersByTime(standardQueueMutationTimingForTests.youtubeAddSettleTimeoutMs);
    } else if (ending === 'connection') setState('network.hostConn', null);
    else if (ending === 'permission') setState('network.standardRoomCapabilities', []);
    else if (ending === 'reinit') initStandardQueueMutationAuthority();
    else await handleData({ ...answer, phase: 'settled', outcome: 'rejected', code: ending }, conn);
    expect(ended).toHaveBeenCalledOnce();

    initStandardQueueMutationAuthority();
    expect(ended).toHaveBeenCalledOnce();
  });

  it('ends at once for a request that never became pending', () => {
    const ended = vi.fn();
    onStandardQueueMutationEnd(REQUEST_ID, ended);
    expect(ended).toHaveBeenCalledOnce();
  });

  it('silently cancels pending feedback when the authority connection changes', () => {
    const conn = connection('host');
    configureGuest(conn);
    const failures = vi.fn();
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', failures);

    sendStandardQueueMutationRequest(addYoutubeRequest());
    setState('network.hostConn', null);
    vi.advanceTimersByTime(standardQueueMutationTimingForTests.youtubeAddSettleTimeoutMs + 1);

    expect(failures).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('silently cancels pending feedback when operator authority is revoked', () => {
    const conn = connection('host');
    configureGuest(conn);
    const failures = vi.fn();
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', failures);

    sendStandardQueueMutationRequest(addYoutubeRequest());
    setState('network.isOperator', false);
    vi.advanceTimersByTime(standardQueueMutationTimingForTests.youtubeAddSettleTimeoutMs + 1);

    expect(failures).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('says once why the waiting requests end when an edit takes their permission', () => {
    configureGuest(connection('host'));
    const failures = vi.fn();
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', failures);
    sendStandardQueueMutationRequest(addYoutubeRequest());
    sendStandardQueueMutationRequest({
      ...addYoutubeRequest(),
      requestId: OTHER_REQUEST_ID,
      sourceUrl: 'https://www.youtube.com/watch?v=b1B2c3D4e5F',
    });

    setState('network.standardRoomCapabilities', ['media.add', 'playback.control']);
    expect(failures).not.toHaveBeenCalled();
    setState('network.standardRoomCapabilities', ['playback.control']);
    expect(failures.mock.calls).toEqual([['rejected', 'unauthorized']]);
    unsubscribe();
  });

  it('leaves the end of all administrator rights to its own notice', () => {
    configureGuest(connection('host'));
    const failures = vi.fn();
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', failures);
    sendStandardQueueMutationRequest(addYoutubeRequest());

    // The guest clears the list before the compatibility flag.
    setState('network.standardRoomCapabilities', null);
    setState('network.isOperator', false);
    expect(failures).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('disposes pending feedback and replaces lifecycle ownership when reinitialized', () => {
    const conn = connection('host');
    configureGuest(conn);
    const failures = vi.fn();
    const unsubscribe = bus.on('standard-room:queue-mutation-failed', failures);

    sendStandardQueueMutationRequest(addYoutubeRequest());
    initStandardQueueMutationAuthority();
    vi.advanceTimersByTime(standardQueueMutationTimingForTests.youtubeAddSettleTimeoutMs + 1);

    expect(failures).not.toHaveBeenCalled();

    configureGuest(conn);
    expect(sendStandardQueueMutationRequest(addYoutubeRequest())).toBe(true);
    setState('network.hostConn', null);
    vi.advanceTimersByTime(standardQueueMutationTimingForTests.youtubeAddSettleTimeoutMs + 1);

    expect(failures).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('replays both phases for an identical duplicate host request', () => {
    const conn = connection('operator');
    configureHost(conn);
    const input = {
      conn,
      requestId: REQUEST_ID,
      requestName: MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
      fingerprint: 'add-youtube:a1B2c3D4e5F',
    };

    expect(acceptStandardQueueMutationRequest(input)).toBe('accepted');
    expect(conn.send).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'accepted', outcome: null }),
    );
    setState('playlist.revision', 1);
    expect(settleStandardQueueMutationRequest(conn, REQUEST_ID, { outcome: 'applied' })).toBe(true);
    conn.send.mockClear();

    expect(acceptStandardQueueMutationRequest(input)).toBe('duplicate');
    expect(conn.send.mock.calls.map(([message]) => message)).toEqual([
      expect.objectContaining({ phase: 'accepted', revision: 0 }),
      expect.objectContaining({ phase: 'settled', outcome: 'applied', revision: 1 }),
    ]);
  });

  it('replays a silently recorded terminal rejection for an identical duplicate', () => {
    const conn = connection('revoked-operator');
    configureHost(conn);
    const input = {
      conn,
      requestId: REQUEST_ID,
      requestName: MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
      fingerprint: 'add-youtube:a1B2c3D4e5F',
    };

    expect(acceptStandardQueueMutationRequest(input)).toBe('accepted');
    expect(
      recordStandardQueueMutationSettlement(conn, REQUEST_ID, {
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    ).toBe(true);
    expect(conn.send).toHaveBeenCalledTimes(1);
    conn.send.mockClear();

    expect(acceptStandardQueueMutationRequest(input)).toBe('duplicate');
    expect(conn.send.mock.calls.map(([message]) => message)).toEqual([
      expect.objectContaining({ phase: 'accepted', revision: 0 }),
      expect.objectContaining({
        phase: 'settled',
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    ]);
  });

  it('evicts a silently settled record when the connection ledger reaches capacity', () => {
    const conn = connection('capacity-operator');
    configureHost(conn);
    const requestId = (index: number) =>
      `00000000-0000-4000-8000-${index.toString().padStart(12, '0')}`;

    for (let index = 0; index < 256; index += 1) {
      expect(
        acceptStandardQueueMutationRequest({
          conn,
          requestId: requestId(index),
          requestName: MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
          fingerprint: `add-youtube:${index}`,
        }),
      ).toBe('accepted');
    }
    expect(
      recordStandardQueueMutationSettlement(conn, requestId(0), {
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    ).toBe(true);

    expect(
      acceptStandardQueueMutationRequest({
        conn,
        requestId: requestId(256),
        requestName: MSG.REQUEST_PLAYLIST_ADD_YOUTUBE,
        fingerprint: 'add-youtube:256',
      }),
    ).toBe('accepted');
  });

  it('fails closed for an administrator without permission data', () => {
    const conn = connection('operator');
    configureHost(conn);
    // Its host never recorded what this administrator may do.
    setState('network.connectedPeers', [
      { ...getState('network.connectedPeers')[0], roomCapabilities: undefined },
    ]);

    expect(
      acceptStandardQueueMutationRequest({
        conn,
        requestId: REQUEST_ID,
        requestName: MSG.REQUEST_PLAYLIST_REMOVE,
        fingerprint: `remove:${QUEUE_ITEM_ID}`,
      }),
    ).toBe('unauthorized');
    expect(conn.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        phase: 'settled',
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    );
  });

  it('accepts remove and reorder from an explicit media manager', () => {
    const conn = connection('media-manager');
    configureHost(conn);
    setState('network.connectedPeers', [
      {
        ...getState('network.connectedPeers')[0],
        roomCapabilities: ['media.add', 'queue.mutate', 'asset.upload'],
      },
    ]);

    expect(
      acceptStandardQueueMutationRequest({
        conn,
        requestId: REQUEST_ID,
        requestName: MSG.REQUEST_PLAYLIST_REMOVE,
        fingerprint: `remove:${QUEUE_ITEM_ID}`,
      }),
    ).toBe('accepted');
  });

  it('routes owner-sibling queue mutation through the physical host authority fence', () => {
    const conn = connection('owner-sibling');
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    setState('network.connectedPeers', [connectedPeer(conn, true)]);
    setState('network.connectedPeers', [
      {
        ...getState('network.connectedPeers')[0],
        isAuthenticated: true,
        memberId: 'member_abcdefghijklmnopqrstuv',
        roomCapabilities: [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES],
      },
    ]);

    expect(
      acceptStandardQueueMutationRequest({
        conn,
        requestId: REQUEST_ID,
        requestName: MSG.REQUEST_PLAYLIST_REMOVE,
        fingerprint: `remove:${QUEUE_ITEM_ID}`,
      }),
    ).toBe('accepted');
    expect(conn.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        phase: 'accepted',
        outcome: null,
      }),
    );
  });
});
