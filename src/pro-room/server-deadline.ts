/**
 * Deadlines the PRO room server set, measured by the server's clock. The device
 * clock may be wrong by hours, so it never decides whether one has passed.
 */
import { getManagedTimer, setManagedTimer } from '../core/timers.ts';

let readServerNow: () => number | null = () => null;

/** Bound by the deferred PRO transport, which measures the clock; null while it is unknown. */
export function bindProRoomServerClock(read: () => number | null): void {
  readServerNow = read;
}

/** The time left until a server deadline, or null while the server's clock is unknown. */
export function msUntilProRoomDeadline(deadlineAtMs: number): number | null {
  const serverNowMs = readServerNow();
  return serverNowMs === null ? null : deadlineAtMs - serverNowMs;
}

interface ArmedDeadline {
  readonly timer: ReturnType<typeof setTimeout> | null;
  readonly deadlineAtMs: number;
  /** Armed with the server's clock, not with the longest possible wait. */
  readonly measured: boolean;
}

const armedDeadlines = new Map<string, ArmedDeadline>();

/**
 * Run `onDeadline` at a server deadline that is at most `longestWaitMs` away.
 * The timer counts elapsed time, so one armed by a known clock stands when it is
 * armed again: a device clock that moves later cannot shorten it. While the
 * clock is unknown the timer takes the longest wait, and the server, which ends
 * the same thing itself, comes first.
 */
export function armProRoomDeadline(
  timerName: string,
  deadlineAtMs: number,
  longestWaitMs: number,
  onDeadline: () => void,
): void {
  const remainingMs = msUntilProRoomDeadline(deadlineAtMs);
  const armed = armedDeadlines.get(timerName);
  if (
    armed?.deadlineAtMs === deadlineAtMs &&
    armed.timer !== null &&
    armed.timer === getManagedTimer(timerName) &&
    (armed.measured || remainingMs === null)
  ) {
    return;
  }
  setManagedTimer(
    timerName,
    () => {
      armedDeadlines.delete(timerName);
      if ((msUntilProRoomDeadline(deadlineAtMs) ?? 0) > 0) {
        armProRoomDeadline(timerName, deadlineAtMs, longestWaitMs, onDeadline);
      } else {
        onDeadline();
      }
    },
    Math.max(0, Math.min(longestWaitMs, remainingMs ?? longestWaitMs)),
  );
  armedDeadlines.set(timerName, {
    timer: getManagedTimer(timerName),
    deadlineAtMs,
    measured: remainingMs !== null,
  });
}
