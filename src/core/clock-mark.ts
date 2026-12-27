/**
 * A moment kept on both clocks of the device, for a wait that a sleeping device
 * may interrupt. The wall clock can be set back, and the monotonic clock can
 * stop while the device sleeps, so the longer time counts. A wait that only
 * runs while the page works needs no mark: performance.now() measures it.
 */
export interface ClockMark {
  readonly wallMs: number;
  readonly monotonicMs: number;
}

/** Now, or the moment `agoMs` before it. */
export function markClock(agoMs = 0): ClockMark {
  return { wallMs: Date.now() - agoMs, monotonicMs: performance.now() - agoMs };
}

export function msSinceMark(mark: ClockMark): number {
  return Math.max(0, Date.now() - mark.wallMs, performance.now() - mark.monotonicMs);
}
