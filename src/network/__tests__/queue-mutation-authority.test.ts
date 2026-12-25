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

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const QUEUE_ITEM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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

    const requestId = '88888888-8888-4888-8888-888888888888';
    sendStandardQueueMutationRequest(
      { ...addYoutubeRequest(), requestId },
      { onApplied, onRejected },
    );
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

  it('fails closed for a legacy administrator without explicit queue authority', () => {
    const conn = connection('operator');
    configureHost(conn);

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
