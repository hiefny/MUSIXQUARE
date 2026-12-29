import { describe, expect, it } from 'vitest';
import type { PlaylistItem, QueueItemId } from '../../types/index.ts';
import { findRemovedProRoomQueueItemIds } from '../playlist-transition.ts';

const A = '11111111-1111-4111-8111-111111111111' as QueueItemId;
const B = '22222222-2222-4222-8222-222222222222' as QueueItemId;
const C = '33333333-3333-4333-8333-333333333333' as QueueItemId;
const D = '44444444-4444-4444-8444-444444444444' as QueueItemId;

function row(queueItemId: QueueItemId): PlaylistItem {
  return {
    queueItemId,
    type: 'youtube',
    name: queueItemId,
    videoId: 'dQw4w9WgXcQ',
    playlistId: null,
  };
}

describe('PRO playlist removal transitions', () => {
  it('reports every removed stable identity, including non-current preload owners', () => {
    expect(
      findRemovedProRoomQueueItemIds([row(A), row(B), row(C), row(D)], [row(A), row(C)]),
    ).toEqual([B, D]);
  });

  it('reports nothing when the rows only change their order', () => {
    expect(findRemovedProRoomQueueItemIds([row(A), row(B)], [row(B), row(A)])).toEqual([]);
  });
});
