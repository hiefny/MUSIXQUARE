/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import {
  MSG,
  CHUNK_SIZE,
  MAX_EARLY_PRELOAD_CHUNKS,
  REMOTE_SHARE_MAX_BYTES,
} from '../../core/constants.ts';
import {
  validateMessage,
  registerHandlers,
  registerHandler,
  hasHandler,
  verifyOperator,
  handleData,
  initProtocol,
  registerInboundRateLimitExemptionGuard,
} from '../protocol.ts';
import { markQueueAuthorityReady } from '../queue-authority.ts';
import { readSystemAudioStartSurface } from '../system-audio-start.ts';
import type { MsgType } from '../../core/constants.ts';
import type { ConnectedPeer, DataConnection } from '../../types/index.ts';
import { administratorCapabilities } from './__helpers__/administrator-capabilities.ts';

const QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000002';
const ZERO_START_RUN_ID = 'mzero-7-a1b2c3';
const YOUTUBE_VIDEO_ID = 'a1B2c3D4e5F';

beforeEach(() => {
  resetState();
  bus.clear();
});

function makeConnection(peer: string): DataConnection {
  return { peer } as DataConnection;
}

function makeConnectedPeer(
  id: string,
  isOp: boolean,
  conn: DataConnection | null = null,
): ConnectedPeer {
  return {
    id,
    slot: 0,
    label: id,
    conn,
    isOp,
    roomCapabilities: isOp ? administratorCapabilities() : [],
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 0,
    connectionType: 'unknown',
    lastHeartbeat: 0,
  };
}

describe('validateMessage', () => {
  it('returns true for a valid object with a type property', () => {
    expect(validateMessage({ type: 'PLAY' })).toBe(true);
  });

  it('returns true for object with type and extra fields', () => {
    expect(validateMessage({ type: 'VOLUME', value: 80 })).toBe(true);
  });

  it('returns false for null', () => {
    expect(validateMessage(null)).toBe(false);
  });

  it('returns false for undefined', () => {
    expect(validateMessage(undefined)).toBe(false);
  });

  it('returns false for an empty object (no type field)', () => {
    expect(validateMessage({})).toBe(false);
  });

  it('returns false for a non-object (string)', () => {
    expect(validateMessage('hello')).toBe(false);
  });

  it('returns false for a non-object (number)', () => {
    expect(validateMessage(42)).toBe(false);
  });

  it('returns false for a non-object (boolean)', () => {
    expect(validateMessage(true)).toBe(false);
  });

  it('returns false when type field is missing', () => {
    expect(validateMessage({ name: 'test', value: 123 })).toBe(false);
  });

  it('returns false when type field is empty string (falsy)', () => {
    expect(validateMessage({ type: '' })).toBe(false);
  });

  it('returns false when type field is 0 (falsy)', () => {
    expect(validateMessage({ type: 0 })).toBe(false);
  });

  it('validates required fields — passes when all present', () => {
    const msg = { type: 'FILE_CHUNK', chunkIndex: 5, sessionId: 1 };
    expect(validateMessage(msg, ['chunkIndex', 'sessionId'])).toBe(true);
  });

  it('validates required fields — fails when a required field is missing', () => {
    const msg = { type: 'FILE_CHUNK', chunkIndex: 5 };
    expect(validateMessage(msg, ['chunkIndex', 'sessionId'])).toBe(false);
  });

  it('validates required fields — fails when a required field is null', () => {
    const msg = { type: 'FILE_CHUNK', chunkIndex: 5, sessionId: null };
    expect(validateMessage(msg, ['chunkIndex', 'sessionId'])).toBe(false);
  });

  it('validates required fields — fails when a required field is undefined', () => {
    const msg = { type: 'FILE_CHUNK', chunkIndex: 5, sessionId: undefined };
    expect(validateMessage(msg, ['chunkIndex', 'sessionId'])).toBe(false);
  });
});

describe('registerHandlers', () => {
  it('registers handlers without throwing', () => {
    expect(() => {
      registerHandlers({
        [MSG.PLAY]: () => {},
        [MSG.PAUSE]: () => {},
      });
    }).not.toThrow();
  });

  it('registers a single handler via registerHandler', () => {
    expect(() => {
      registerHandler(MSG.PLAY, () => {});
    }).not.toThrow();
  });

  it('hasHandler returns true after registration', () => {
    const uniqueType = ('test-has-handler-' + Date.now()) as MsgType;
    registerHandler(uniqueType, () => {});
    expect(hasHandler(uniqueType)).toBe(true);
  });

  it('hasHandler returns false for unregistered type', () => {
    expect(hasHandler('never-registered-type-xyz' as MsgType)).toBe(false);
  });
});

describe('BOT chat frame validation', () => {
  const requestId = `mxqr-pro-${'a'.repeat(48)}`;
  const conn = makeConnection('guest-bot-1');

  it('accepts ordinary chat with an optional API-safe BOT request id', async () => {
    const handler = vi.fn();
    registerHandler(MSG.CHAT, handler);

    await handleData({ type: MSG.CHAT, text: '/bot play jazz', botRequestId: requestId }, conn);
    await handleData({ type: MSG.CHAT, text: 'ordinary chat' }, conn);
    for (const botRequestId of ['', 'short', `mxqr-pro-${'!'.repeat(48)}`, 'a'.repeat(129)]) {
      await handleData({ type: MSG.CHAT, text: '/bot rejected', botRequestId }, conn);
    }

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('accepts only exact, bounded terminal BOT result unions', async () => {
    const handler = vi.fn();
    registerHandler(MSG.CHAT_BOT_RESULT, handler);
    const base = {
      type: MSG.CHAT_BOT_RESULT,
      requestId,
      senderId: 'guest-bot-1',
    };

    for (const result of [
      { kind: 'answer', text: 'Done' },
      { kind: 'added', count: 3, playbackChanged: true },
      { kind: 'failed' },
      { kind: 'rate_limited', retryAfterSeconds: 30 },
      { kind: 'rate_limited', retryAfterSeconds: 3_600 },
    ]) {
      await handleData({ ...base, result }, conn);
    }
    expect(handler).toHaveBeenCalledTimes(5);

    for (const invalid of [
      { ...base, result: { kind: 'answer', text: '' } },
      { ...base, result: { kind: 'answer', text: 'x'.repeat(501) } },
      { ...base, result: { kind: 'added', count: 4, playbackChanged: false } },
      { ...base, result: { kind: 'failed', text: 'smuggled' } },
      { ...base, result: { kind: 'rate_limited', retryAfterSeconds: 0 } },
      { ...base, result: { kind: 'rate_limited', retryAfterSeconds: 1.5 } },
      { ...base, result: { kind: 'rate_limited', retryAfterSeconds: 3_601 } },
      { ...base, result: { kind: 'rate_limited', retryAfterSeconds: 86_400 } },
      { ...base, senderId: '<spoof>', result: { kind: 'failed' } },
      { ...base, requestId: 'short', result: { kind: 'failed' } },
      { ...base, result: { kind: 'failed' }, extra: true },
    ]) {
      await handleData(invalid, conn);
    }
    expect(handler).toHaveBeenCalledTimes(5);
  });
});

describe('verifyOperator', () => {
  beforeEach(() => {
    setState('network.appRole', 'host');
  });

  it('returns false when connection is null', () => {
    expect(verifyOperator(null as unknown as DataConnection)).toBe(false);
  });

  it('returns false when connection is undefined', () => {
    expect(verifyOperator(undefined as unknown as DataConnection)).toBe(false);
  });

  it('returns false when conn.peer is empty', () => {
    const conn = makeConnection('');
    expect(verifyOperator(conn)).toBe(false);
  });

  it('returns false when no operator in connectedPeers', () => {
    const conn = makeConnection('peer-123');
    setState('network.activeHostConnByPeerId', new Map([['peer-123', conn]]));
    expect(verifyOperator(conn)).toBe(false);
  });

  it('returns false when peer is found but isOp is false', () => {
    const conn = makeConnection('peer-456');
    setState('network.activeHostConnByPeerId', new Map([['peer-456', conn]]));
    setState('network.connectedPeers', [makeConnectedPeer('peer-456', false, conn)]);
    expect(verifyOperator(conn)).toBe(false);
  });

  it('returns true when peer is found and isOp is true', () => {
    const conn = makeConnection('peer-789');
    setState('network.activeHostConnByPeerId', new Map([['peer-789', conn]]));
    setState('network.connectedPeers', [makeConnectedPeer('peer-789', true, conn)]);
    expect(verifyOperator(conn)).toBe(true);
  });

  it('does not inherit operator status from a replacement connection with the same peer id', () => {
    const stale = makeConnection('peer-op');
    const active = makeConnection('peer-op');
    setState('network.activeHostConnByPeerId', new Map([['peer-op', active]]));
    setState('network.connectedPeers', [makeConnectedPeer('peer-op', true, active)]);

    expect(verifyOperator(stale)).toBe(false);
    expect(verifyOperator(active)).toBe(true);
  });

  it('uses server-issued playback capability for a PRO room peer', () => {
    const conn = makeConnection('pro-controller');
    setState('network.appRole', 'host');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    setState('network.connectedPeers', [
      {
        ...makeConnectedPeer(conn.peer, false, conn),
        roomCapabilities: ['playback.control'],
      },
    ]);

    expect(verifyOperator(conn)).toBe(true);
    setState('network.connectedPeers', [
      { ...makeConnectedPeer(conn.peer, true, conn), roomCapabilities: undefined },
    ]);
    expect(verifyOperator(conn)).toBe(false);
  });
});

describe('PRO member kick request validation', () => {
  it('accepts only one bounded opaque target identifier', async () => {
    const handler = vi.fn();
    const conn = makeConnection('pro-controller-1');
    registerHandler(MSG.REQUEST_KICK_DEVICE, handler);

    await handleData({ type: MSG.REQUEST_KICK_DEVICE, targetPeerId: 'pro-member_00000001' }, conn);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it.each([
    { type: MSG.REQUEST_KICK_DEVICE },
    { type: MSG.REQUEST_KICK_DEVICE, targetPeerId: '' },
    { type: MSG.REQUEST_KICK_DEVICE, targetPeerId: 'member with spaces' },
    { type: MSG.REQUEST_KICK_DEVICE, targetPeerId: 'x'.repeat(97) },
    { type: MSG.REQUEST_KICK_DEVICE, targetPeerId: 'member-2', targetConn: {} },
  ])('drops malformed or extended member-management frames: %o', async (message) => {
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_KICK_DEVICE, handler);

    await handleData(message, makeConnection('pro-controller-1'));

    expect(handler).not.toHaveBeenCalled();
  });

  it('accepts the distinct physical-device disconnect request', async () => {
    const handler = vi.fn();
    const conn = makeConnection('pro-controller-1');
    registerHandler(MSG.REQUEST_KICK_PHYSICAL_DEVICE, handler);

    await handleData(
      { type: MSG.REQUEST_KICK_PHYSICAL_DEVICE, targetPeerId: 'pro-member_00000001' },
      conn,
    );

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it.each([
    { type: MSG.REQUEST_KICK_PHYSICAL_DEVICE },
    { type: MSG.REQUEST_KICK_PHYSICAL_DEVICE, targetPeerId: '' },
    { type: MSG.REQUEST_KICK_PHYSICAL_DEVICE, targetPeerId: 'member with spaces' },
    { type: MSG.REQUEST_KICK_PHYSICAL_DEVICE, targetPeerId: 'member-2', extra: true },
  ])('drops malformed physical-device frames: %o', async (message) => {
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_KICK_PHYSICAL_DEVICE, handler);

    await handleData(message, makeConnection('pro-controller-1'));

    expect(handler).not.toHaveBeenCalled();
  });
});

describe('YOUTUBE_PLAYLIST_INFO validation', () => {
  it('allows large playlist IDs while titles are still lazy-filling', async () => {
    const handler = vi.fn();
    registerHandler(MSG.YOUTUBE_PLAYLIST_INFO, handler);
    const conn = makeConnection('host-youtube-playlist-info');
    const ids = Array.from({ length: 201 }, (_, i) => `v${String(i).padStart(10, '0')}`);

    await handleData(
      {
        type: MSG.YOUTUBE_PLAYLIST_INFO,
        playlistId: 'PL1234567890',
        ids,
        titles: ['Known title'],
      },
      conn,
    );

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('drops playlist info when titles outgrow the matching ID list', async () => {
    const handler = vi.fn();
    registerHandler(MSG.YOUTUBE_PLAYLIST_INFO, handler);
    const conn = makeConnection('host-youtube-playlist-info-invalid');

    await handleData(
      {
        type: MSG.YOUTUBE_PLAYLIST_INFO,
        playlistId: 'PL1234567890',
        ids: ['v0000000000'],
        titles: ['Known title', 'Stale extra title'],
      },
      conn,
    );

    expect(handler).not.toHaveBeenCalled();
  });
});

describe('YouTube playback frame validation', () => {
  const HOST_CLOCK = 1_793_000_000_000.5;

  it('accepts a string or null YOUTUBE_PLAY playlistId and rejects a list', async () => {
    const handler = vi.fn();
    registerHandler(MSG.YOUTUBE_PLAY, handler);
    const conn = makeConnection('host-youtube-play');
    // The shapes every current host sends: a video with its playlist context,
    // a single video, and an unresolved playlist entry.
    const play = {
      type: MSG.YOUTUBE_PLAY,
      videoId: YOUTUBE_VIDEO_ID,
      playlistId: 'PL1234567890',
      name: 'Track',
      queueItemId: QUEUE_ITEM_ID,
      autoplay: false,
      subIndex: 0,
    };

    await handleData(play, conn);
    await handleData({ ...play, playlistId: null }, conn);
    await handleData({ ...play, videoId: null }, conn);
    for (const invalid of [
      { ...play, playlistId: ['PL1234567890'] },
      { ...play, videoId: null, playlistId: [YOUTUBE_VIDEO_ID] },
      { ...play, playlistId: [] },
    ]) {
      await handleData(invalid, conn);
    }

    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('accepts the YOUTUBE_SYNC and YOUTUBE_STATE frames every current host sends', async () => {
    const handler = vi.fn();
    registerHandler(MSG.YOUTUBE_SYNC, handler);
    registerHandler(MSG.YOUTUBE_STATE, handler);
    const conn = makeConnection('host-youtube-sync-valid');
    const frames = [
      // Heartbeat without a selected sub-video or a readable video id.
      {
        type: MSG.YOUTUBE_SYNC,
        queueItemId: QUEUE_ITEM_ID,
        time: 12.5,
        state: 1,
        subIndex: -1,
        videoId: '',
        hostClock: HOST_CLOCK,
        isManual: false,
        title: 'Track',
      },
      // Paused late-join bootstrap.
      {
        type: MSG.YOUTUBE_SYNC,
        queueItemId: QUEUE_ITEM_ID,
        time: 3,
        state: 2,
        subIndex: 0,
        videoId: YOUTUBE_VIDEO_ID,
        hostClock: HOST_CLOCK,
      },
      // Pause and seek broadcasts.
      {
        type: MSG.YOUTUBE_STATE,
        queueItemId: QUEUE_ITEM_ID,
        state: 2,
        time: 3,
        subIndex: -1,
        videoId: '',
        hostClock: HOST_CLOCK,
      },
      // Stage 1 of a transport action.
      {
        type: MSG.YOUTUBE_STATE,
        queueItemId: QUEUE_ITEM_ID,
        state: 1,
        time: 0,
        subIndex: 0,
        videoId: YOUTUBE_VIDEO_ID,
        hostPlayAt: 0,
        hostClock: HOST_CLOCK,
        title: '',
      },
      // Playing late-join bootstrap with a future admission deadline.
      {
        type: MSG.YOUTUBE_STATE,
        queueItemId: QUEUE_ITEM_ID,
        state: 1,
        time: 41.75,
        subIndex: 2,
        videoId: YOUTUBE_VIDEO_ID,
        hostPlayAt: HOST_CLOCK + 1_500,
        hostClock: HOST_CLOCK,
      },
    ];

    for (const frame of frames) await handleData(frame, conn);

    expect(handler).toHaveBeenCalledTimes(frames.length);
  });

  it('rejects YOUTUBE_SYNC and YOUTUBE_STATE frames without a finite host clock', async () => {
    const handler = vi.fn();
    registerHandler(MSG.YOUTUBE_SYNC, handler);
    registerHandler(MSG.YOUTUBE_STATE, handler);
    const conn = makeConnection('host-youtube-sync-invalid');
    const sync = {
      type: MSG.YOUTUBE_SYNC,
      queueItemId: QUEUE_ITEM_ID,
      time: 12.5,
      state: 1,
      subIndex: -1,
      videoId: '',
      hostClock: HOST_CLOCK,
    };
    const state = {
      type: MSG.YOUTUBE_STATE,
      queueItemId: QUEUE_ITEM_ID,
      state: 1,
      time: 41.75,
      subIndex: 0,
      videoId: YOUTUBE_VIDEO_ID,
      hostPlayAt: HOST_CLOCK + 1_500,
      hostClock: HOST_CLOCK,
    };
    const { hostClock: _syncClock, ...syncWithoutClock } = sync;
    const { hostClock: _stateClock, ...stateWithoutClock } = state;

    for (const invalid of [
      syncWithoutClock,
      stateWithoutClock,
      { ...sync, hostClock: null },
      { ...state, hostClock: null },
      { ...sync, hostClock: Number.NaN },
      { ...state, hostClock: Number.POSITIVE_INFINITY },
      { ...sync, hostClock: String(HOST_CLOCK) },
    ]) {
      await handleData(invalid, conn);
    }

    expect(handler).not.toHaveBeenCalled();
  });
});

describe('YouTube zero-start protocol validation', () => {
  const identity = {
    version: 1 as const,
    runId: ZERO_START_RUN_ID,
    sequence: 7,
    queueItemId: QUEUE_ITEM_ID,
  };

  it('dispatches every strict v1 zero-start frame', async () => {
    const handler = vi.fn();
    const conn = makeConnection('zero-start-valid');
    const frames = [
      {
        type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
        version: 2,
        platform: 'ios',
        ready: true,
      },
      {
        type: MSG.YOUTUBE_ZERO_START_PREPARE,
        ...identity,
        videoId: YOUTUBE_VIDEO_ID,
        subIndex: null,
        prepareAtHost: 1_000.25,
        decisionAtHost: 3_300.25,
        startDeadlineAtHost: 4_000.25,
        hostPlatform: 'other',
      },
      {
        type: MSG.YOUTUBE_ZERO_START_ARMED,
        ...identity,
        videoId: YOUTUBE_VIDEO_ID,
        preparedMs: 1_381.5,
        warmLatencyMs: 338.25,
        positionSec: 0.02,
        playerState: 2,
        audioUnlocked: true,
        muted: false,
        volume: 100,
        loadedFraction: 0.081,
        startLeadMs: 250,
        audibleBaseLeadMs: 250,
        timelineLeadMs: 0,
        platform: 'android',
      },
      {
        type: MSG.YOUTUBE_ZERO_START_COMMIT,
        ...identity,
        videoId: YOUTUBE_VIDEO_ID,
        startAtHost: 4_000.25,
        reason: 'all-ready',
        cohort: ['host-peer', 'guest-peer'],
      },
      {
        type: MSG.YOUTUBE_ZERO_START_ABORT,
        ...identity,
        reason: 'superseded',
      },
      {
        type: MSG.YOUTUBE_ZERO_START_TIMELINE,
        ...identity,
        videoId: YOUTUBE_VIDEO_ID,
        hostTime: 6_000.75,
        positionSec: 2.125,
        playerState: 1,
      },
    ];

    for (const frame of frames) {
      registerHandler(frame.type, handler);
      await handleData(frame, conn);
    }

    expect(handler).toHaveBeenCalledTimes(frames.length);
  });

  it('drops malformed or extended zero-start frames before dispatch', async () => {
    const handler = vi.fn();
    const conn = makeConnection('zero-start-invalid');
    const basePrepare = {
      type: MSG.YOUTUBE_ZERO_START_PREPARE,
      ...identity,
      videoId: YOUTUBE_VIDEO_ID,
      subIndex: 0,
      prepareAtHost: 1_000,
      decisionAtHost: 3_300,
      startDeadlineAtHost: 4_000,
      hostPlatform: 'other',
    };
    const baseArmed = {
      type: MSG.YOUTUBE_ZERO_START_ARMED,
      ...identity,
      videoId: YOUTUBE_VIDEO_ID,
      preparedMs: 1_200,
      warmLatencyMs: 300,
      positionSec: 0,
      playerState: 2,
      audioUnlocked: true,
      muted: false,
      volume: 100,
      loadedFraction: 0.1,
      startLeadMs: 250,
      audibleBaseLeadMs: 250,
      timelineLeadMs: 0,
      platform: 'android',
    };
    const baseCommit = {
      type: MSG.YOUTUBE_ZERO_START_COMMIT,
      ...identity,
      videoId: YOUTUBE_VIDEO_ID,
      startAtHost: 4_000,
      reason: 'all-ready',
      cohort: ['host-peer', 'guest-peer'],
    };
    const malformedFrames = [
      // Every current guest advertises the runtime-aware v2 shape.
      { type: MSG.YOUTUBE_ZERO_START_CAPABILITY, version: 1, platform: 'android' },
      { type: MSG.YOUTUBE_ZERO_START_CAPABILITY, version: 2, platform: 'android' },
      {
        type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
        version: 2,
        platform: 'android',
        ready: 'yes',
      },
      {
        type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
        version: 3,
        platform: 'android',
        ready: true,
      },
      { type: MSG.YOUTUBE_ZERO_START_CAPABILITY, version: 1, platform: 'windows' },
      { type: MSG.YOUTUBE_ZERO_START_CAPABILITY, version: 1, platform: 'ios', extra: true },
      {
        type: MSG.YOUTUBE_ZERO_START_CAPABILITY,
        version: 2,
        platform: 'ios',
        ready: true,
        extra: true,
      },
      { ...basePrepare, runId: '../bad-run' },
      { ...basePrepare, sequence: 0 },
      { ...basePrepare, videoId: 'too-short' },
      { ...basePrepare, subIndex: 5000 },
      { ...basePrepare, decisionAtHost: 999 },
      { ...basePrepare, startDeadlineAtHost: 20_001 },
      { ...basePrepare, prepareAtHost: Number.POSITIVE_INFINITY },
      { ...basePrepare, hostPlatform: 'windows' },
      { ...basePrepare, unexpected: 'field' },
      { ...baseArmed, preparedMs: -1 },
      { ...baseArmed, playerState: 4 },
      { ...baseArmed, audioUnlocked: 'yes' },
      { ...baseArmed, volume: 101 },
      { ...baseArmed, loadedFraction: 1.01 },
      { ...baseArmed, startLeadMs: 601 },
      { ...baseArmed, timelineLeadMs: Number.NaN },
      { ...baseCommit, startAtHost: Number.NEGATIVE_INFINITY },
      { ...baseCommit, reason: 'ready' },
      { ...baseCommit, cohort: [] },
      { ...baseCommit, cohort: ['same-peer', 'same-peer'] },
      { ...baseCommit, cohort: ['peer with spaces'] },
      {
        type: MSG.YOUTUBE_ZERO_START_ABORT,
        ...identity,
        reason: 'unknown-reason',
      },
      {
        type: MSG.YOUTUBE_ZERO_START_TIMELINE,
        ...identity,
        videoId: YOUTUBE_VIDEO_ID,
        hostTime: 6_000,
        positionSec: -0.1,
        playerState: 1,
      },
      {
        type: MSG.YOUTUBE_ZERO_START_TIMELINE,
        ...identity,
        videoId: YOUTUBE_VIDEO_ID,
        hostTime: Number.NaN,
        positionSec: 2,
        playerState: 1,
      },
    ];

    for (const type of [
      MSG.YOUTUBE_ZERO_START_CAPABILITY,
      MSG.YOUTUBE_ZERO_START_PREPARE,
      MSG.YOUTUBE_ZERO_START_ARMED,
      MSG.YOUTUBE_ZERO_START_COMMIT,
      MSG.YOUTUBE_ZERO_START_ABORT,
      MSG.YOUTUBE_ZERO_START_TIMELINE,
    ]) {
      registerHandler(type, handler);
    }
    for (const frame of malformedFrames) await handleData(frame, conn);

    expect(handler).not.toHaveBeenCalled();
  });

  it('caps the release cohort at 100 unique bounded peer identifiers', async () => {
    const handler = vi.fn();
    const conn = makeConnection('zero-start-cohort-cap');
    registerHandler(MSG.YOUTUBE_ZERO_START_COMMIT, handler);
    const commit = {
      type: MSG.YOUTUBE_ZERO_START_COMMIT,
      ...identity,
      videoId: YOUTUBE_VIDEO_ID,
      startAtHost: 4_000,
      reason: 'guest-timeout',
    };

    await handleData(
      { ...commit, cohort: Array.from({ length: 100 }, (_, index) => `peer-${index}`) },
      conn,
    );
    await handleData(
      { ...commit, cohort: Array.from({ length: 101 }, (_, index) => `peer-${index}`) },
      conn,
    );

    expect(handler).toHaveBeenCalledTimes(1);
  });

  // Receiver bounds at their edges (pinned 2026-10-30): each pair is the last
  // dispatched value and the first dropped one. Each group sends from its own
  // synthetic peer, and a dispatched control frame follows every dropped
  // one, so a drop by the 60-frame inbound bucket cannot pass for a drop by
  // the validator.
  async function expectEdges(
    peerId: string,
    type: MsgType,
    pairs: ReadonlyArray<readonly [Record<string, unknown>, Record<string, unknown>]>,
  ): Promise<void> {
    const handler = vi.fn();
    const conn = makeConnection(peerId);
    registerHandler(type, handler);
    for (const [dispatched, dropped] of pairs) {
      handler.mockClear();
      await handleData(dispatched, conn);
      expect(handler, JSON.stringify(dispatched)).toHaveBeenCalledTimes(1);
      await handleData(dropped, conn);
      expect(handler, JSON.stringify(dropped)).toHaveBeenCalledTimes(1);
      await handleData(dispatched, conn);
      expect(handler, 'control after the dropped frame').toHaveBeenCalledTimes(2);
    }
  }

  const edgePrepare = {
    type: MSG.YOUTUBE_ZERO_START_PREPARE,
    ...identity,
    videoId: YOUTUBE_VIDEO_ID,
    subIndex: 0,
    prepareAtHost: 1_000,
    decisionAtHost: 3_300,
    startDeadlineAtHost: 4_000,
    hostPlatform: 'other',
  };
  const edgeArmed = {
    type: MSG.YOUTUBE_ZERO_START_ARMED,
    ...identity,
    videoId: YOUTUBE_VIDEO_ID,
    preparedMs: 1_200,
    warmLatencyMs: 300,
    positionSec: 0,
    playerState: 2,
    audioUnlocked: true,
    muted: false,
    volume: 100,
    loadedFraction: 0.1,
    startLeadMs: 0,
    audibleBaseLeadMs: 0,
    timelineLeadMs: 0,
    platform: 'other',
  };
  const edgeTimeline = {
    type: MSG.YOUTUBE_ZERO_START_TIMELINE,
    ...identity,
    videoId: YOUTUBE_VIDEO_ID,
    hostTime: 6_000,
    positionSec: 2,
    playerState: 1,
  };

  it('dispatches a PREPARE window of 10,000 ms and drops 10,001 ms (pinned 2026-10-30)', async () => {
    await expectEdges('zero-start-edge-window', MSG.YOUTUBE_ZERO_START_PREPARE, [
      [
        { ...edgePrepare, startDeadlineAtHost: 11_000 },
        { ...edgePrepare, startDeadlineAtHost: 11_001 },
      ],
    ]);
  });

  it.each(['startLeadMs', 'audibleBaseLeadMs', 'timelineLeadMs'] as const)(
    'dispatches ARMED %s at +600 and -600 ms and drops +601 and -601 ms (pinned 2026-10-30)',
    async (field) => {
      await expectEdges(`zero-start-edge-${field}`, MSG.YOUTUBE_ZERO_START_ARMED, [
        [
          { ...edgeArmed, [field]: 600 },
          { ...edgeArmed, [field]: 601 },
        ],
        [
          { ...edgeArmed, [field]: -600 },
          { ...edgeArmed, [field]: -601 },
        ],
      ]);
    },
  );

  it('dispatches player states -1, 0, 3 and 5 for ARMED and TIMELINE, ARMED 1 and TIMELINE 2, and drops 4 (pinned 2026-10-30)', async () => {
    for (const [peerId, type, base] of [
      ['zero-start-edge-armed-state', MSG.YOUTUBE_ZERO_START_ARMED, edgeArmed],
      ['zero-start-edge-timeline-state', MSG.YOUTUBE_ZERO_START_TIMELINE, edgeTimeline],
    ] as const) {
      const states = [-1, 0, 3, 5, type === MSG.YOUTUBE_ZERO_START_ARMED ? 1 : 2];
      await expectEdges(
        peerId,
        type,
        states.map(
          (playerState) =>
            [
              { ...base, playerState },
              { ...base, playerState: 4 },
            ] as const,
        ),
      );
    }
  });

  it('dispatches positions of 0 and 31,536,000 s and drops just outside them, for ARMED and TIMELINE (pinned 2026-10-30)', async () => {
    await expectEdges('zero-start-edge-armed-position', MSG.YOUTUBE_ZERO_START_ARMED, [
      [
        { ...edgeArmed, positionSec: 0 },
        { ...edgeArmed, positionSec: -0.001 },
      ],
      [
        { ...edgeArmed, positionSec: 31_536_000 },
        { ...edgeArmed, positionSec: 31_536_000.001 },
      ],
    ]);
    await expectEdges('zero-start-edge-timeline-position', MSG.YOUTUBE_ZERO_START_TIMELINE, [
      [
        { ...edgeTimeline, positionSec: 0 },
        { ...edgeTimeline, positionSec: -0.001 },
      ],
      [
        { ...edgeTimeline, positionSec: 31_536_000 },
        { ...edgeTimeline, positionSec: 31_536_000.001 },
      ],
    ]);
  });

  it('dispatches ARMED preparedMs and warmLatencyMs of 0 and 60,000 ms and drops -0.001 and 60,001 ms (pinned 2026-10-30)', async () => {
    await expectEdges('zero-start-edge-prepared', MSG.YOUTUBE_ZERO_START_ARMED, [
      [
        { ...edgeArmed, preparedMs: 0 },
        { ...edgeArmed, preparedMs: -0.001 },
      ],
      [
        { ...edgeArmed, preparedMs: 60_000 },
        { ...edgeArmed, preparedMs: 60_001 },
      ],
      [
        { ...edgeArmed, warmLatencyMs: 0 },
        { ...edgeArmed, warmLatencyMs: -0.001 },
      ],
      [
        { ...edgeArmed, warmLatencyMs: 60_000 },
        { ...edgeArmed, warmLatencyMs: 60_001 },
      ],
    ]);
  });

  it('dispatches ARMED volume 0 and 100 and loaded fraction 0 and 1, and drops just outside them (pinned 2026-10-30)', async () => {
    await expectEdges('zero-start-edge-audio', MSG.YOUTUBE_ZERO_START_ARMED, [
      [
        { ...edgeArmed, volume: 0 },
        { ...edgeArmed, volume: -0.001 },
      ],
      [
        { ...edgeArmed, volume: 100 },
        { ...edgeArmed, volume: 100.001 },
      ],
      [
        { ...edgeArmed, loadedFraction: 0 },
        { ...edgeArmed, loadedFraction: -0.001 },
      ],
      [
        { ...edgeArmed, loadedFraction: 1 },
        { ...edgeArmed, loadedFraction: 1.001 },
      ],
    ]);
  });
});

describe('REQUEST_DATA_RECOVERY validation', () => {
  // Stable queue identity and the transport offset are mandatory. sessionId
  // remains optional only for the initial recovery request.
  it('dispatches strict recovery requests with and without sessionId', async () => {
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_DATA_RECOVERY, handler);
    const conn = makeConnection('peer-recovery-valid');

    const validMessages = [
      {
        requestId: 1,
        nextChunk: 42,
        fileName: 'song.mp3',
        queueItemId: QUEUE_ITEM_ID,
        sessionId: 7,
      },
      { requestId: 2, nextChunk: 0, fileName: 'other.mp3', queueItemId: OTHER_QUEUE_ITEM_ID },
    ];

    for (const message of validMessages) {
      await handleData({ type: MSG.REQUEST_DATA_RECOVERY, ...message }, conn);
    }

    expect(handler).toHaveBeenCalledTimes(validMessages.length);
  });

  it('drops malformed asks before they reach the host handler', async () => {
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_DATA_RECOVERY, handler);
    const conn = makeConnection('peer-recovery-invalid');

    const invalidMessages = [
      { nextChunk: -1, fileName: 'song.mp3', queueItemId: QUEUE_ITEM_ID },
      { nextChunk: 2.5, fileName: 'song.mp3', queueItemId: QUEUE_ITEM_ID },
      { nextChunk: Infinity, fileName: 'song.mp3', queueItemId: QUEUE_ITEM_ID },
      { nextChunk: 'NaN', fileName: 'song.mp3', queueItemId: QUEUE_ITEM_ID },
      {
        nextChunk: 0,
        fileName: 'song.mp3',
        queueItemId: QUEUE_ITEM_ID,
        sessionId: Infinity,
      },
      { nextChunk: 0, fileName: 42, queueItemId: QUEUE_ITEM_ID },
      { nextChunk: 0, fileName: '', queueItemId: QUEUE_ITEM_ID },
      { nextChunk: 0, fileName: 'song.mp3' },
      { nextChunk: 0, fileName: 'song.mp3', queueItemId: 'legacy-index-2' },
      { fileName: 'song.mp3', queueItemId: QUEUE_ITEM_ID },
    ];

    for (const message of invalidMessages) {
      await handleData({ type: MSG.REQUEST_DATA_RECOVERY, requestId: 1, ...message }, conn);
    }

    expect(handler).not.toHaveBeenCalled();
  });
});

describe('track-scoped playback request validation', () => {
  it('dispatches control requests only with a strict queueItemId', async () => {
    const conn = makeConnection('peer-playback-requests');
    const validFrames = [
      { type: MSG.REQUEST_PLAY, queueItemId: QUEUE_ITEM_ID, time: 12 },
      { type: MSG.REQUEST_PAUSE, queueItemId: QUEUE_ITEM_ID },
      { type: MSG.REQUEST_SEEK, queueItemId: QUEUE_ITEM_ID, time: 24 },
      { type: MSG.REQUEST_SKIP_TIME, queueItemId: QUEUE_ITEM_ID, sec: -10 },
    ];
    const handlers = new Map(validFrames.map((frame) => [frame.type, vi.fn()]));
    for (const [type, handler] of handlers) registerHandler(type, handler);

    for (const frame of validFrames) await handleData(frame, conn);

    for (const handler of handlers.values()) expect(handler).toHaveBeenCalledTimes(1);
  });

  it('rejects missing, positional, or malformed queue identity', async () => {
    const conn = makeConnection('peer-playback-requests-invalid');
    const types = [
      MSG.REQUEST_PLAY,
      MSG.REQUEST_PAUSE,
      MSG.REQUEST_SEEK,
      MSG.REQUEST_SKIP_TIME,
    ] as const;
    const handlers = new Map(types.map((type) => [type, vi.fn()]));
    for (const [type, handler] of handlers) registerHandler(type, handler);

    const invalidFrames = [
      { type: MSG.REQUEST_PLAY, time: 12 },
      { type: MSG.REQUEST_PAUSE, queueItemId: 0 },
      { type: MSG.REQUEST_SEEK, queueItemId: 'legacy-index-0', time: 24 },
      { type: MSG.REQUEST_SKIP_TIME, queueItemId: null, sec: -10 },
    ];
    for (const frame of invalidFrames) await handleData(frame, conn);

    for (const handler of handlers.values()) expect(handler).not.toHaveBeenCalled();
  });

  it('rejects negative seek positions before handler dispatch', async () => {
    const conn = makeConnection('peer-negative-seek');
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_SEEK, handler);

    await handleData({ type: MSG.REQUEST_SEEK, queueItemId: QUEUE_ITEM_ID, time: -0.001 }, conn);

    expect(handler).not.toHaveBeenCalled();
  });
});

describe('system-audio SFU frame validation', () => {
  it('rejects an unknown SFU audience marker', async () => {
    const handler = vi.fn();
    const conn = makeConnection('peer-system-audio-ready');
    registerHandler(MSG.SYSTEM_AUDIO_SFU_READY, handler);
    const valid = {
      type: MSG.SYSTEM_AUDIO_SFU_READY,
      version: 2,
      sessionId: 'publication-session',
      track: { trackName: 'audio-stereo', mid: '0' },
    };

    for (const audience of ['remote', 'all']) {
      await handleData({ ...valid, audience }, conn);
    }
    await handleData({ ...valid, audience: 'remote', handoffFromDirect: true }, conn);
    for (const audience of ['local', 'everyone', true]) {
      await handleData({ ...valid, audience }, conn);
    }
    await handleData({ ...valid, audience: 'remote', handoffFromDirect: false }, conn);

    expect(handler).toHaveBeenCalledTimes(3);
  });

  // Every sender (makeReadyMessage, unchanged in 9.0.12 and 9.0.13) carries
  // the audience, so a READY without one is refused (old-version survey
  // OV-A08).
  it('rejects a READY without an audience (5B-OV3)', async () => {
    const handler = vi.fn();
    const conn = makeConnection('peer-system-audio-ready-audience');
    registerHandler(MSG.SYSTEM_AUDIO_SFU_READY, handler);
    const withoutAudience = {
      type: MSG.SYSTEM_AUDIO_SFU_READY,
      version: 2,
      sessionId: 'publication-session',
      track: { trackName: 'audio-stereo', mid: '0' },
    };

    await handleData(withoutAudience, conn);
    await handleData({ ...withoutAudience, handoffFromDirect: true }, conn);
    expect(handler).not.toHaveBeenCalled();

    await handleData({ ...withoutAudience, audience: 'remote' }, conn);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('requires exactly one original stereo publication track', async () => {
    const handler = vi.fn();
    const conn = makeConnection('peer-system-audio-single-stereo');
    registerHandler(MSG.SYSTEM_AUDIO_SFU_READY, handler);

    await handleData(
      {
        type: MSG.SYSTEM_AUDIO_SFU_READY,
        version: 2,
        audience: 'remote',
        sessionId: 'publication-session',
        track: { trackName: 'audio-stereo', mid: '0' },
      },
      conn,
    );
    // The old per-channel list stays refused even beside a valid audience and
    // track (5B-OV3 keeps the fence).
    await handleData(
      {
        type: MSG.SYSTEM_AUDIO_SFU_READY,
        version: 2,
        audience: 'remote',
        sessionId: 'publication-session',
        track: { trackName: 'audio-stereo', mid: '0' },
        tracks: [{ trackName: 'audio-stereo', mid: '0' }],
      },
      conn,
    );
    await handleData(
      {
        type: MSG.SYSTEM_AUDIO_SFU_READY,
        version: 2,
        sessionId: 'publication-session',
        tracks: [
          { trackName: 'audio-L', mid: '0' },
          { trackName: 'audio-R', mid: '1' },
        ],
      },
      conn,
    );
    await handleData(
      {
        type: MSG.SYSTEM_AUDIO_SFU_READY,
        version: 1,
        sessionId: 'legacy-publication-session',
        tracks: [{ trackName: 'audio-L', channel: 'L', mid: '0' }],
      },
      conn,
    );

    expect(handler).toHaveBeenCalledOnce();
  });
});

// Every START sender builds the frame with createSystemAudioStartFrame, which
// always carries the surface (unchanged in 9.0.12 and 9.0.13), so a START
// without one is refused (old-version survey OV-A08). An unknown bounded
// value still passes and reads as DISPLAY.
describe('system-audio START frame validation', () => {
  it('rejects a START without a surface (5B-OV3)', async () => {
    const handler = vi.fn();
    const conn = makeConnection('peer-system-audio-start-surface');
    registerHandler(MSG.SYSTEM_AUDIO_START, handler);

    await handleData({ type: MSG.SYSTEM_AUDIO_START }, conn);
    expect(handler).not.toHaveBeenCalled();

    await handleData({ type: MSG.SYSTEM_AUDIO_START, surface: 'display' }, conn);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('accepts an unknown short surface and reads it as display; refuses an unbounded or non-string one', async () => {
    const handler = vi.fn();
    const conn = makeConnection('peer-system-audio-start-unknown-surface');
    registerHandler(MSG.SYSTEM_AUDIO_START, handler);

    await handleData({ type: MSG.SYSTEM_AUDIO_START, surface: 'future-surface' }, conn);
    for (const surface of ['x'.repeat(17), 42, null, { kind: 'window' }]) {
      await handleData({ type: MSG.SYSTEM_AUDIO_START, surface }, conn);
    }

    expect(handler).toHaveBeenCalledOnce();
    const [frame] = handler.mock.calls[0] as [Record<string, unknown>];
    expect(frame.surface).toBe('future-surface');
    expect(readSystemAudioStartSurface(frame)).toBe('display');
  });
});

describe('file-transfer frame validation', () => {
  it('accepts only the exact authenticated whole-object descriptor', async () => {
    const handler = vi.fn();
    registerHandler(MSG.REMOTE_FILE_SHARE, handler);
    const conn = makeConnection('peer-whole-remote-descriptor');
    const valid = {
      type: MSG.REMOTE_FILE_SHARE,
      roomId: '123456',
      objectId: '00000000-0000-4000-8000-000000000001',
      downloadUrl:
        'https://share.musixquare.com/download/123456/00000000-0000-4000-8000-000000000001',
      storageFormat: 'whole-v1',
      storedSize: REMOTE_SHARE_MAX_BYTES,
      downloadToken: `eyJ2IjoxLCJraW5kIjoid2hvbGUtZG93bmxvYWQifQ.${'a'.repeat(43)}`,
      name: 'track.wav',
      mime: 'audio/wav',
      size: REMOTE_SHARE_MAX_BYTES,
      queueItemId: QUEUE_ITEM_ID,
      sessionId: 1,
      expiresAt: Date.now() + 60_000,
      delivery: 'r2',
    };
    const { delivery: _delivery, ...withoutDelivery } = valid;

    await handleData(valid, conn);
    await handleData({ ...valid, preload: true }, conn);

    for (const invalid of [
      // Every current host marks a descriptor for R2 delivery.
      withoutDelivery,
      { ...valid, delivery: null },
      { ...valid, delivery: 'direct' },
      { ...valid, storedSize: valid.size - 1 },
      { ...valid, size: 0, storedSize: 0 },
      { ...valid, size: REMOTE_SHARE_MAX_BYTES + 1, storedSize: REMOTE_SHARE_MAX_BYTES + 1 },
      { ...valid, roomId: 'room' },
      { ...valid, downloadToken: 'not-a-signed-token' },
      { ...valid, storageFormat: 'unknown-format' },
      { ...valid, preload: false },
      { ...valid, sessionId: 0 },
      { ...valid, sessionId: -1 },
      { ...valid, sessionId: 1.5 },
      { ...valid, sessionId: Number.MAX_SAFE_INTEGER + 1 },
      { ...valid, unexpected: true },
    ]) {
      await handleData(invalid, conn);
    }

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('requires the FILE_PREPARE size every current host sends', async () => {
    const handler = vi.fn();
    registerHandler(MSG.FILE_PREPARE, handler);
    const conn = makeConnection('peer-file-prepare-size');
    const prepare = {
      type: MSG.FILE_PREPARE,
      name: 'song.mp3',
      queueItemId: QUEUE_ITEM_ID,
      sessionId: 3,
      size: 4,
      mime: 'audio/mpeg',
    };
    const { size: _size, ...withoutSize } = prepare;

    // A direct transfer carries no delivery marker; an R2 offload carries 'r2',
    // and `uploading` when the host repeats it during its upload.
    await handleData(prepare, conn);
    await handleData({ ...prepare, delivery: 'r2' }, conn);
    await handleData({ ...prepare, delivery: 'r2', uploading: true }, conn);
    for (const invalid of [
      withoutSize,
      { ...withoutSize, delivery: 'r2' },
      { ...prepare, size: 0 },
      { ...prepare, delivery: 'r2', uploading: false },
    ]) {
      await handleData(invalid, conn);
    }

    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('requires the R2 delivery marker on REMOTE_FILE_UNAVAILABLE', async () => {
    const handler = vi.fn();
    registerHandler(MSG.REMOTE_FILE_UNAVAILABLE, handler);
    const conn = makeConnection('peer-remote-file-unavailable');
    const unavailable = {
      type: MSG.REMOTE_FILE_UNAVAILABLE,
      name: 'song.mp3',
      queueItemId: QUEUE_ITEM_ID,
      sessionId: 3,
      delivery: 'r2',
    };
    const { delivery: _delivery, ...withoutDelivery } = unavailable;

    await handleData(unavailable, conn);
    await handleData({ ...unavailable, limited: true }, conn);
    for (const invalid of [
      withoutDelivery,
      { ...withoutDelivery, limited: false },
      { ...unavailable, delivery: 'direct' },
    ]) {
      await handleData(invalid, conn);
    }

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('dispatches host-shaped FILE_START and FILE_CHUNK frames', async () => {
    const startHandler = vi.fn();
    const chunkHandler = vi.fn();
    registerHandler(MSG.FILE_START, startHandler);
    registerHandler(MSG.FILE_CHUNK, chunkHandler);
    const conn = makeConnection('peer-file-valid');

    // total at the documented 200k cap and a chunk at exactly CHUNK_SIZE are
    // the host's own legitimate maxima — the caps must not reject them.
    await handleData(
      {
        type: MSG.FILE_START,
        name: 'song.mp3',
        sessionId: 3,
        total: 1200,
        size: 1199 * CHUNK_SIZE + 1,
        queueItemId: QUEUE_ITEM_ID,
      },
      conn,
    );
    await handleData(
      {
        type: MSG.FILE_START,
        name: 'song.mp3',
        sessionId: 3,
        total: 200_000,
        size: 199_999 * CHUNK_SIZE + 1,
        queueItemId: QUEUE_ITEM_ID,
      },
      conn,
    );
    await handleData(
      {
        type: MSG.FILE_CHUNK,
        chunk: new Uint8Array(CHUNK_SIZE),
        chunkIndex: 0,
        queueItemId: QUEUE_ITEM_ID,
        sessionId: 3,
        name: 'song.mp3',
        total: 1,
        size: CHUNK_SIZE,
      },
      conn,
    );
    await handleData(
      {
        type: MSG.FILE_CHUNK,
        chunk: new ArrayBuffer(16),
        chunkIndex: 7,
        queueItemId: QUEUE_ITEM_ID,
        sessionId: 3,
        name: 'song.mp3',
        total: 8,
        size: 7 * CHUNK_SIZE + 16,
      },
      conn,
    );

    expect(startHandler).toHaveBeenCalledTimes(2);
    expect(chunkHandler).toHaveBeenCalledTimes(2);
  });

  it('requires a strict queueItemId on FILE_START and FILE_RESUME', async () => {
    const startHandler = vi.fn();
    const resumeHandler = vi.fn();
    registerHandler(MSG.FILE_START, startHandler);
    registerHandler(MSG.FILE_RESUME, resumeHandler);
    const conn = makeConnection('peer-file-identity');

    for (const queueItemId of [QUEUE_ITEM_ID, OTHER_QUEUE_ITEM_ID]) {
      await handleData(
        { type: MSG.FILE_START, name: 'song.mp3', sessionId: 3, total: 1, size: 1, queueItemId },
        conn,
      );
      await handleData(
        {
          type: MSG.FILE_RESUME,
          name: 'song.mp3',
          sessionId: 3,
          startChunk: 0,
          total: 1,
          size: 1,
          queueItemId,
        },
        conn,
      );
    }

    expect(startHandler).toHaveBeenCalledTimes(2);
    expect(resumeHandler).toHaveBeenCalledTimes(2);

    for (const queueItemId of [undefined, null, '', 'legacy-index-0', 0]) {
      await handleData(
        { type: MSG.FILE_START, name: 'song.mp3', sessionId: 3, total: 1, size: 1, queueItemId },
        conn,
      );
      await handleData(
        {
          type: MSG.FILE_RESUME,
          name: 'song.mp3',
          sessionId: 3,
          startChunk: 0,
          total: 1,
          size: 1,
          queueItemId,
        },
        conn,
      );
    }

    expect(startHandler).toHaveBeenCalledTimes(2);
    expect(resumeHandler).toHaveBeenCalledTimes(2);
  });

  it('drops oversized, non-finite, or mistyped file frames before dispatch', async () => {
    const startHandler = vi.fn();
    const chunkHandler = vi.fn();
    registerHandler(MSG.FILE_START, startHandler);
    registerHandler(MSG.FILE_CHUNK, chunkHandler);
    const conn = makeConnection('peer-file-hostile');

    const validChunk = {
      type: MSG.FILE_CHUNK,
      chunk: new Uint8Array(8),
      chunkIndex: 0,
      queueItemId: QUEUE_ITEM_ID,
      sessionId: 3,
      name: 'song.mp3',
      total: 1,
      size: 8,
    };
    const validStart = {
      type: MSG.FILE_START,
      name: 'song.mp3',
      sessionId: 3,
      total: 1,
      size: 1,
      queueItemId: QUEUE_ITEM_ID,
    };
    const hostileFrames = [
      // The sender never emits chunks larger than CHUNK_SIZE.
      {
        ...validChunk,
        chunk: new Uint8Array(CHUNK_SIZE + 1),
        total: 2,
        size: CHUNK_SIZE + 1,
      },
      { ...validChunk, chunk: 'AAAA' },
      { ...validChunk, chunkIndex: -1 },
      { ...validChunk, chunkIndex: 2.5 },
      // Non-finite session IDs poison receiver session state.
      { ...validChunk, sessionId: Infinity },
      { ...validStart, sessionId: Infinity },
      // Oversized totals can force an excessive receiver reorder budget.
      { ...validStart, total: 200_001, size: 200_000 * CHUNK_SIZE + 1 },
      { ...validStart, total: -1 },
      { ...validStart, name: undefined },
    ];

    for (const frame of hostileFrames) {
      await handleData(frame, conn);
    }

    expect(startHandler).not.toHaveBeenCalled();
    expect(chunkHandler).not.toHaveBeenCalled();
  });

  it('drops PRELOAD_START frames without a positive safe sessionId', async () => {
    const startHandler = vi.fn();
    registerHandler(MSG.PRELOAD_START, startHandler);
    const conn = makeConnection('peer-preload-hostile');

    // Every preload frame keys per-session state and requires the same strict ID.
    await handleData(
      {
        type: MSG.PRELOAD_START,
        name: 'song.mp3',
        queueItemId: QUEUE_ITEM_ID,
        sessionId: Infinity,
        total: 1,
        size: 1,
      },
      conn,
    );
    await handleData(
      {
        type: MSG.PRELOAD_START,
        name: 'song.mp3',
        queueItemId: QUEUE_ITEM_ID,
        total: 1,
        size: 1,
      },
      conn,
    );
    expect(startHandler).not.toHaveBeenCalled();

    await handleData(
      {
        type: MSG.PRELOAD_START,
        name: 'song.mp3',
        queueItemId: QUEUE_ITEM_ID,
        sessionId: 4,
        total: 1,
        size: 1,
      },
      conn,
    );
    expect(startHandler).toHaveBeenCalledTimes(1);
  });

  it('accepts only a boolean PRELOAD_START restart flag', async () => {
    const startHandler = vi.fn();
    registerHandler(MSG.PRELOAD_START, startHandler);
    const conn = makeConnection('peer-preload-restart');
    const start = {
      type: MSG.PRELOAD_START,
      name: 'song.mp3',
      queueItemId: QUEUE_ITEM_ID,
      sessionId: 4,
      total: 1,
      size: 1,
    };

    await handleData({ ...start, restart: 'yes' }, conn);
    expect(startHandler).not.toHaveBeenCalled();
    await handleData({ ...start, restart: true }, conn);
    expect(startHandler).toHaveBeenCalledTimes(1);
  });

  it('rejects non-positive, fractional, and unsafe IDs on every local transfer frame', async () => {
    const types = [
      MSG.FILE_START,
      MSG.FILE_CHUNK,
      MSG.FILE_END,
      MSG.FILE_RESUME,
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
      MSG.PRELOAD_ABORT,
      MSG.REMOTE_FILE_UNAVAILABLE,
    ] as const;
    const handlers = new Map(types.map((type) => [type, vi.fn()]));
    for (const [type, handler] of handlers) registerHandler(type, handler);
    const conn = makeConnection('peer-invalid-session-ids');

    for (const sessionId of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      const frames = [
        {
          type: MSG.FILE_START,
          name: 'x.mp3',
          sessionId,
          total: 1,
          size: 1,
          queueItemId: QUEUE_ITEM_ID,
        },
        {
          type: MSG.FILE_CHUNK,
          name: 'x.mp3',
          sessionId,
          total: 1,
          size: 1,
          chunkIndex: 0,
          queueItemId: QUEUE_ITEM_ID,
          chunk: new Uint8Array([1]),
        },
        {
          type: MSG.FILE_END,
          name: 'x.mp3',
          mime: 'audio/mpeg',
          queueItemId: QUEUE_ITEM_ID,
          sessionId,
        },
        {
          type: MSG.FILE_RESUME,
          name: 'x.mp3',
          sessionId,
          total: 1,
          size: 1,
          startChunk: 0,
          queueItemId: QUEUE_ITEM_ID,
        },
        {
          type: MSG.PRELOAD_START,
          name: 'x.mp3',
          sessionId,
          queueItemId: QUEUE_ITEM_ID,
          total: 1,
          size: 1,
        },
        {
          type: MSG.PRELOAD_CHUNK,
          sessionId,
          chunkIndex: 0,
          queueItemId: QUEUE_ITEM_ID,
          chunk: new Uint8Array([1]),
        },
        { type: MSG.PRELOAD_END, name: 'x.mp3', sessionId, queueItemId: QUEUE_ITEM_ID },
        { type: MSG.PRELOAD_ABORT, sessionId, queueItemId: QUEUE_ITEM_ID },
        {
          type: MSG.REMOTE_FILE_UNAVAILABLE,
          name: 'x.mp3',
          sessionId,
          queueItemId: QUEUE_ITEM_ID,
          delivery: 'r2',
        },
      ];
      for (const frame of frames) await handleData(frame, conn);
    }

    for (const handler of handlers.values()) expect(handler).not.toHaveBeenCalled();
  });
});

describe('broadcast amplification caps', () => {
  it('caps YOUTUBE_SUB_TITLE_UPDATE indexes and CHAT text length before dispatch', async () => {
    const titleHandler = vi.fn();
    const chatHandler = vi.fn();
    registerHandler(MSG.YOUTUBE_SUB_TITLE_UPDATE, titleHandler);
    registerHandler(MSG.CHAT, chatHandler);
    const conn = makeConnection('peer-amplification');

    await handleData(
      {
        type: MSG.YOUTUBE_SUB_TITLE_UPDATE,
        playlistId: 'PL1',
        updates: [{ index: 4999, title: 'ok' }],
      },
      conn,
    );
    await handleData(
      {
        type: MSG.CHAT,
        text: 'a'.repeat(4000),
        senderMemberId: 'member_abcdefghijklmnopqrstuv',
      },
      conn,
    );
    expect(titleHandler).toHaveBeenCalledTimes(1);
    expect(chatHandler).toHaveBeenCalledTimes(1);

    // Oversized sub-indexes can expand the receiver's sparse title array;
    // oversized chat frames amplify work across every connected peer.
    await handleData(
      {
        type: MSG.YOUTUBE_SUB_TITLE_UPDATE,
        playlistId: 'PL1',
        updates: [{ index: 5000, title: 'ok' }],
      },
      conn,
    );
    await handleData(
      {
        type: MSG.YOUTUBE_SUB_TITLE_UPDATE,
        playlistId: 'PL1',
        updates: [{ index: -1, title: 'ok' }],
      },
      conn,
    );
    await handleData({ type: MSG.CHAT, text: 'a'.repeat(4001) }, conn);
    await handleData({ type: MSG.CHAT, text: 42 }, conn);
    await handleData({ type: MSG.CHAT, text: 'spoof', senderMemberId: 'acct_private' }, conn);

    expect(titleHandler).toHaveBeenCalledTimes(1);
    expect(chatHandler).toHaveBeenCalledTimes(1);
  });
});

describe('inbound per-peer rate limit', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops control frames past the 60-frame burst, refills one token per 50ms, and resets on disconnect', async () => {
    vi.useFakeTimers();
    // Disconnect events release the peer's bucket; bus.clear handles teardown.
    initProtocol();
    const control = vi.fn();
    const chunk = vi.fn();
    registerHandler('rate-limit-control-probe' as MsgType, control);
    registerHandler(MSG.PRELOAD_CHUNK, chunk);
    const conn = makeConnection('peer-flood');

    for (let i = 0; i < 61; i++) {
      await handleData({ type: 'rate-limit-control-probe' }, conn);
    }
    expect(control).toHaveBeenCalledTimes(60);

    // Unowned chunk frames no longer bypass the bucket merely because of their
    // message type.
    await handleData(
      {
        type: MSG.PRELOAD_CHUNK,
        chunk: new Uint8Array(16),
        chunkIndex: 0,
        queueItemId: QUEUE_ITEM_ID,
        sessionId: 1,
      },
      conn,
    );
    expect(chunk).not.toHaveBeenCalled();

    let activeTransfer = true;
    registerInboundRateLimitExemptionGuard(
      MSG.PRELOAD_CHUNK,
      (_message, candidate) => activeTransfer && candidate === conn,
    );
    await handleData(
      {
        type: MSG.PRELOAD_CHUNK,
        chunk: new Uint8Array(16),
        chunkIndex: 0,
        queueItemId: QUEUE_ITEM_ID,
        sessionId: 1,
      },
      conn,
    );
    expect(chunk).toHaveBeenCalledTimes(1);
    activeTransfer = false;

    vi.advanceTimersByTime(50);
    await handleData({ type: 'rate-limit-control-probe' }, conn);
    await handleData({ type: 'rate-limit-control-probe' }, conn);
    expect(control).toHaveBeenCalledTimes(61);

    bus.emit('network:peer-disconnected', 'peer-flood');
    await handleData({ type: 'rate-limit-control-probe' }, conn);
    expect(control).toHaveBeenCalledTimes(62);
  });

  it('gives a guest every frame of its live host, so a chat burst cannot hide a pause', async () => {
    vi.useFakeTimers();
    const chat = vi.fn();
    const pause = vi.fn();
    const fileChunk = vi.fn();
    registerHandler(MSG.CHAT, chat);
    registerHandler(MSG.PAUSE, pause);
    registerHandler(MSG.FILE_CHUNK, fileChunk);
    const conn = makeConnection('host-chat-burst');
    setState('network.appRole', 'guest');
    setState('network.hostConn', conn);
    markQueueAuthorityReady(conn);

    for (let i = 0; i < 200; i++) await handleData({ type: MSG.CHAT, text: `line ${i}` }, conn);
    const unusedChunk = new Uint8Array(CHUNK_SIZE);
    // File chunks this guest does not need reach their handler, which skips
    // them, instead of using up the room's control frames.
    for (let i = 0; i < 200; i++) {
      await handleData(
        {
          type: MSG.FILE_CHUNK,
          chunk: unusedChunk,
          chunkIndex: i,
          total: 200,
          size: CHUNK_SIZE * 200,
          name: 'track.mp3',
          queueItemId: QUEUE_ITEM_ID,
          sessionId: 1,
        },
        conn,
      );
    }
    await handleData(
      { type: MSG.PAUSE, time: 12, queueItemId: QUEUE_ITEM_ID, reason: 'pause' },
      conn,
    );

    expect(chat).toHaveBeenCalledTimes(200);
    expect(fileChunk).toHaveBeenCalledTimes(200);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('still bounds preload chunks that no admitted session owns on a guest', async () => {
    vi.useFakeTimers();
    const chunk = vi.fn();
    registerHandler(MSG.PRELOAD_CHUNK, chunk);
    registerInboundRateLimitExemptionGuard(MSG.PRELOAD_CHUNK, () => false);
    const conn = makeConnection('host-early-preload');
    setState('network.appRole', 'guest');
    setState('network.hostConn', conn);
    markQueueAuthorityReady(conn);

    for (let i = 0; i < MAX_EARLY_PRELOAD_CHUNKS + 10; i++) {
      await handleData(
        {
          type: MSG.PRELOAD_CHUNK,
          chunk: new Uint8Array(16),
          chunkIndex: i,
          queueItemId: QUEUE_ITEM_ID,
          sessionId: 1,
        },
        conn,
      );
    }
    expect(chunk).toHaveBeenCalledTimes(MAX_EARLY_PRELOAD_CHUNKS);
  });

  it('keeps limiting a guest on the host', async () => {
    vi.useFakeTimers();
    const chat = vi.fn();
    registerHandler(MSG.CHAT, chat);
    const conn = makeConnection('guest-chat-flood');
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));

    for (let i = 0; i < 100; i++) await handleData({ type: MSG.CHAT, text: 'flood' }, conn);
    expect(chat).toHaveBeenCalledTimes(60);
  });

  it('keeps refilling after the clock of the host was set back', async () => {
    vi.useFakeTimers();
    const chat = vi.fn();
    registerHandler(MSG.CHAT, chat);
    const conn = makeConnection('guest-clock-step');
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));

    await handleData({ type: MSG.CHAT, text: 'first' }, conn);
    vi.setSystemTime(Date.now() - 300_000);
    for (let i = 0; i < 120; i++) {
      vi.advanceTimersByTime(1_000);
      await handleData({ type: MSG.CHAT, text: `message ${i}` }, conn);
    }
    expect(chat).toHaveBeenCalledTimes(121);
  });
});

describe('handler exception containment', () => {
  it('contains throwing and rejecting handlers so dispatch neither rejects nor stalls later messages', async () => {
    registerHandler('throwing-probe' as MsgType, () => {
      throw new Error('handler boom');
    });
    registerHandler('rejecting-probe' as MsgType, async () => {
      throw new Error('async handler boom');
    });
    const after = vi.fn();
    registerHandler('post-throw-probe' as MsgType, after);
    const conn = makeConnection('peer-throwing');

    await expect(handleData({ type: 'throwing-probe' }, conn)).resolves.toBeUndefined();
    await expect(handleData({ type: 'rejecting-probe' }, conn)).resolves.toBeUndefined();
    await handleData({ type: 'post-throw-probe' }, conn);
    expect(after).toHaveBeenCalledTimes(1);
  });
});

describe('REQUEST_SETTING validation', () => {
  it('dispatches the queue-mode setting types with in-range typed values', async () => {
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_SETTING, handler);
    const conn = makeConnection('peer-request-setting-valid');

    const validMessages = [
      { settingType: 'repeat-mode', value: 2 },
      { settingType: 'repeat-mode', value: 0 },
      { settingType: 'shuffle-mode', value: true },
      { settingType: 'shuffle-mode', value: false },
    ];

    for (const message of validMessages) {
      await handleData({ type: MSG.REQUEST_SETTING, ...message }, conn);
    }

    expect(handler).toHaveBeenCalledTimes(validMessages.length);
  });

  it('drops unknown setting types and out-of-range values before dispatch', async () => {
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_SETTING, handler);
    const conn = makeConnection('peer-request-setting-invalid');

    const invalidMessages = [
      { settingType: 'stereo', value: 120 },
      { value: 1 },
      { settingType: 'repeat-mode', value: 3 },
      { settingType: 'repeat-mode', value: '1' },
      { settingType: 'shuffle-mode', value: 'true' },
      { settingType: 'shuffle-mode', value: 1 },
    ];

    for (const message of invalidMessages) {
      await handleData({ type: MSG.REQUEST_SETTING, ...message }, conn);
    }

    expect(handler).not.toHaveBeenCalled();
  });

  it('drops the per-effect setting types from before atomic settings sync', async () => {
    const handler = vi.fn();
    registerHandler(MSG.REQUEST_SETTING, handler);
    const conn = makeConnection('peer-request-setting-per-effect');

    const perEffectMessages = [
      { settingType: 'eq', band: 4, value: -12 },
      { settingType: 'preamp', value: -48 },
      { settingType: 'stereo-width', value: 200 },
      { settingType: 'vbass', value: 100 },
      { settingType: 'exciter', value: 1 },
      { settingType: 'reverb', value: 100 },
      { settingType: 'reverb-type', value: 'arena' },
      { settingType: 'reverb-decay', value: 10 },
      { settingType: 'reverb-predelay', value: 0.5 },
      { settingType: 'reverb-lowcut', value: 100 },
      { settingType: 'reverb-highcut', value: 100 },
    ];

    for (const message of perEffectMessages) {
      await handleData({ type: MSG.REQUEST_SETTING, ...message }, conn);
    }

    expect(handler).not.toHaveBeenCalled();
  });
});
