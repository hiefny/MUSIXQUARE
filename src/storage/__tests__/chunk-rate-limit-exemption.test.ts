/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CHUNK_SIZE } from '../../core/constants.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import type { DataConnection } from '../../types/index.ts';
import { isActiveHostPreloadChunkForRateLimitForTests } from '../preload.ts';

const QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000002';
const SESSION_ID = 7;
const hostConn = { peer: 'host', open: true } as DataConnection;
const guestConn = { peer: 'guest', open: true } as DataConnection;
const isActiveHostPreloadChunkForRateLimit = isActiveHostPreloadChunkForRateLimitForTests;

function preloadChunk(overrides: Record<string, unknown> = {}): Readonly<Record<string, unknown>> {
  return {
    type: 'preload-chunk',
    chunk: new Uint8Array(CHUNK_SIZE),
    chunkIndex: 0,
    queueItemId: QUEUE_ITEM_ID,
    sessionId: SESSION_ID,
    ...overrides,
  };
}

beforeEach(() => {
  resetState();
  setState('network.appRole', 'guest');
  setState('network.hostConn', hostConn);
});

describe('preload chunk rate-limit exemption', () => {
  beforeEach(() => {
    setState(
      'preload.sessionState',
      new Map([
        [
          SESSION_ID,
          {
            skipped: false,
            progress: 0,
            total: 2,
            name: 'next.wav',
            queueItemId: QUEUE_ITEM_ID,
            indexHint: 1,
            size: CHUNK_SIZE + 1,
            mime: 'audio/wav',
            nextExpectedChunk: 0,
            finalized: false,
          },
        ],
      ]),
    );
  });

  it('exempts only a bounded active session from the exact host connection', () => {
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(), hostConn)).toBe(true);
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(), guestConn)).toBe(false);
    expect(
      isActiveHostPreloadChunkForRateLimit(
        preloadChunk({ queueItemId: OTHER_QUEUE_ITEM_ID }),
        hostConn,
      ),
    ).toBe(false);
    expect(
      isActiveHostPreloadChunkForRateLimit(preloadChunk({ sessionId: SESSION_ID + 1 }), hostConn),
    ).toBe(false);
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk({ chunkIndex: 2 }), hostConn)).toBe(
      false,
    );
    expect(
      isActiveHostPreloadChunkForRateLimit(
        preloadChunk({ chunk: new Uint8Array(CHUNK_SIZE + 1) }),
        hostConn,
      ),
    ).toBe(false);
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk({ unexpected: true }), hostConn)).toBe(
      false,
    );
  });

  it('does not exempt skipped or missing preload sessions', () => {
    const sessions = new Map(getState('preload.sessionState'));
    const active = sessions.get(SESSION_ID)!;

    sessions.set(SESSION_ID, { ...active, skipped: true });
    setState('preload.sessionState', sessions);
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(), hostConn)).toBe(false);

    setState('preload.sessionState', new Map());
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(), hostConn)).toBe(false);
  });

  it('exempts only validated duplicates of completed sessions, preserving the control bucket', () => {
    const completed = { ...getState('preload.sessionState').get(SESSION_ID)!, finalized: true };
    setState('preload.sessionState', new Map([[SESSION_ID, completed]]));
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(), hostConn)).toBe(true);
    expect(
      isActiveHostPreloadChunkForRateLimit(
        preloadChunk({ chunkIndex: 1, chunk: new Uint8Array(1) }),
        hostConn,
      ),
    ).toBe(true);
    for (const invalid of [
      { sessionId: SESSION_ID + 1 },
      { queueItemId: OTHER_QUEUE_ITEM_ID },
      { chunkIndex: 2 },
      { chunk: new Uint8Array(1) },
      { unexpected: true },
    ])
      expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(invalid), hostConn)).toBe(false);
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(), guestConn)).toBe(false);
    setState('preload.sessionState', new Map([[SESSION_ID, { ...completed, skipped: true }]]));
    expect(isActiveHostPreloadChunkForRateLimit(preloadChunk(), hostConn)).toBe(false);
  });
});
