import { beforeEach, describe, expect, it } from 'vitest';
import { resetState, setState } from '../../core/state.ts';
import type { PreloadSessionEntry, QueueItemId } from '../../types/index.ts';
import { arrivingNextTrackId } from '../arriving-next-track.ts';

const Q1 = '00000000-0000-4000-8000-000000000001' as QueueItemId;
const Q2 = '00000000-0000-4000-8000-000000000002' as QueueItemId;

const session = (
  queueItemId: QueueItemId,
  changes: Partial<PreloadSessionEntry> = {},
): PreloadSessionEntry => ({
  skipped: false,
  progress: 1,
  total: 4,
  name: 'next.mp3',
  queueItemId,
  indexHint: 1,
  size: 4,
  mime: 'audio/mpeg',
  nextExpectedChunk: 1,
  finalized: false,
  ...changes,
});

const target = (queueItemId: QueueItemId, sessionId: number): void =>
  setState('preload.activeTarget', {
    queueItemId,
    indexHint: 1,
    name: 'next.mp3',
    size: 4,
    mime: 'audio/mpeg',
    sessionId,
    total: 4,
  });

describe('the next track on its way to this device', () => {
  beforeEach(() => resetState());

  it('is the one that the newest receive session from the host brings', () => {
    expect(arrivingNextTrackId()).toBeNull();
    setState(
      'preload.sessionState',
      new Map([
        [7, session(Q1)],
        [8, session(Q2)],
      ]),
    );
    // An older session may still have pieces under way. It is not the next track.
    target(Q2, 8);
    expect(arrivingNextTrackId()).toBe(Q2);
  });

  it.each([
    ['is complete', { finalized: true }],
    ['was given up or refused', { skipped: true }],
  ])('is none once the file %s, although its target stays', (_case, changes) => {
    target(Q1, 7);
    setState('preload.sessionState', new Map([[7, session(Q1, changes)]]));
    expect(arrivingNextTrackId()).toBeNull();
  });

  it('is none for a target without a receive session, such as a download that ended', () => {
    target(Q1, 7);
    expect(arrivingNextTrackId()).toBeNull();
  });

  it('is the one that this device downloads from storage', () => {
    target(Q1, 7);
    setState('preload.downloadingQueueItemId', Q1);
    expect(arrivingNextTrackId()).toBe(Q1);
    setState('preload.downloadingQueueItemId', null);
    expect(arrivingNextTrackId()).toBeNull();
  });

  it('is none once another track was selected, although the old download runs on', () => {
    target(Q1, 7);
    setState('preload.downloadingQueueItemId', Q1);
    // The selected track takes the slot, from storage or straight from the host.
    target(Q2, 8);
    expect(arrivingNextTrackId()).toBeNull();
    setState('preload.activeTarget', null);
    expect(arrivingNextTrackId()).toBeNull();
  });
});
