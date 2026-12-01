import { vi } from 'vitest';
import { acceptProRoomRealtimeFrameForTests } from '../../runtime.ts';

/**
 * RO-29 spreads the heartbeat that answers a realtime invalidation over a
 * random 0 to 3 s (owner decision 2026-12-01), drawn with Math.random while
 * the runtime handles the frame. Rows that test what that heartbeat brings,
 * not when it runs, hand the runtime their frame inside this: the draw is 0,
 * so the heartbeat starts on the next timer turn, and Math.random is the real
 * one again as soon as the frame is handled. The spread itself is pinned in
 * runtime-heartbeat-resilience.test.ts.
 */
export function withoutInvalidationSpread<T>(deliver: () => T): T {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    return deliver();
  } finally {
    random.mockRestore();
  }
}

/** The runtime's server-frame seam, with the invalidation spread drawn at 0. */
export function acceptProRoomFrameWithoutSpread(
  frame: Parameters<typeof acceptProRoomRealtimeFrameForTests>[0],
): void {
  withoutInvalidationSpread(() => acceptProRoomRealtimeFrameForTests(frame));
}
