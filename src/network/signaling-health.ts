import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { getState, setState } from '../core/state.ts';
import { isStandardRoomOpenHere } from '../rooms/authority.ts';
import type { DataConnection, SignalingHealthState } from '../types/index.ts';

/** The Standard signaling reconnect delay before each attempt: 1+2+4+8+15 = 30 s. */
export const SIGNALING_RECOVERY_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;
export const SIGNALING_RECOVERY_MAX_ATTEMPTS = SIGNALING_RECOVERY_BACKOFF_MS.length;
/**
 * After the budget above is spent, a Standard room keeps trying at a random
 * delay in this range, so that the rooms cut by one outage do not return at once.
 */
export const SIGNALING_SLOW_RETRY_MIN_MS = 30_000;
export const SIGNALING_SLOW_RETRY_MAX_MS = 60_000;
/** The spread of a room's participants after a browser hint that the network returned. */
export const SIGNALING_HINT_RETRY_MAX_MS = 3_000;
/**
 * How long 'recovered' lasts: this short state tells the PRO chat, the YouTube
 * titles and the diagnostics that the link just came back after an outage.
 */
const SIGNALING_RECOVERED_VISIBLE_MS = 4_000;

const RECOVERED_CLEAR_TIMER = 'signaling-health-recovered-clear';
const HEALTHY_STATE: SignalingHealthState = Object.freeze({
  status: 'healthy',
  attempt: 0,
  maxAttempts: SIGNALING_RECOVERY_MAX_ATTEMPTS,
});

function hasOpenStandardRoomChannel(): boolean {
  const role = getState('network.appRole');
  if (role === 'host') {
    return getState('network.connectedPeers').some(
      (peer) => (peer.conn as DataConnection | null)?.open === true,
    );
  }
  if (role === 'guest') return getState('network.hostConn')?.open === true;
  return false;
}

/**
 * Whether a signaling outage is a partial outage rather than a dead session.
 * PRO authority is server-backed, so an accepted PRO room remains an active
 * session surface while its control channel is rebuilt. Ordinary rooms need
 * a live data channel or media that can continue locally.
 */
function canContinueWithoutSignaling(): boolean {
  if (!getState('setup.sessionStarted')) return false;
  const room = getState('room.context');
  if (room.kind === 'pro') return room.roomId !== null;
  return (
    hasOpenStandardRoomChannel() ||
    getState('playback.activity') !== 'idle' ||
    getState('systemAudio.isReceiving')
  );
}

/**
 * Whether the current session can keep an in-place signaling recovery surface.
 *
 * A standard-room host with no participants or active media cannot "continue"
 * meaningful playback yet, but its room identity is still recoverable and is
 * exactly where an unavailable invite path needs an explicit retry action.
 * Keep that case separate from the stricter live-session survival predicate.
 * The same holds on the invite screen before Start: the code may already be
 * with the people the host invited.
 */
export function canRecoverSignalingInPlace(): boolean {
  if (!getState('setup.sessionStarted')) return isStandardRoomOpenHere();
  const room = getState('room.context');
  if (room.kind === 'pro') return room.roomId !== null;
  if (canContinueWithoutSignaling()) return true;
  return getState('network.appRole') === 'host' && /^\d{6}$/.test(getState('network.sessionCode'));
}

function setHealth(next: SignalingHealthState): void {
  const current = getState('network.signalingHealth');
  if (
    current.status === next.status &&
    current.attempt === next.attempt &&
    current.maxAttempts === next.maxAttempts
  ) {
    return;
  }
  setState('network.signalingHealth', next);
}

export function publishSignalingReconnectAttempt(
  attempt: number,
  maxAttempts = SIGNALING_RECOVERY_MAX_ATTEMPTS,
): boolean {
  if (getState('network.signalingHealth').status === 'expired') return false;
  clearManagedTimer(RECOVERED_CLEAR_TIMER);
  if (!canRecoverSignalingInPlace()) {
    resetSignalingHealth();
    return false;
  }
  const normalizedMax = Math.max(1, Math.trunc(maxAttempts));
  setHealth({
    status: 'reconnecting',
    attempt: Math.min(normalizedMax, Math.max(1, Math.trunc(attempt))),
    maxAttempts: normalizedMax,
  });
  return true;
}

export function publishSignalingExhausted(maxAttempts = SIGNALING_RECOVERY_MAX_ATTEMPTS): boolean {
  if (getState('network.signalingHealth').status === 'expired') return false;
  clearManagedTimer(RECOVERED_CLEAR_TIMER);
  if (!canRecoverSignalingInPlace()) {
    resetSignalingHealth();
    return false;
  }
  setHealth({
    status: 'exhausted',
    attempt: 0,
    maxAttempts: Math.max(1, Math.trunc(maxAttempts)),
  });
  return true;
}

/** Confirmed expiry is terminal for this admission, even if local media survives. */
export function publishSignalingExpired(): void {
  if (!getState('setup.sessionStarted') || getState('room.context').kind !== 'standard') return;
  clearManagedTimer(RECOVERED_CLEAR_TIMER);
  setHealth({ status: 'expired', attempt: 0, maxAttempts: SIGNALING_RECOVERY_MAX_ATTEMPTS });
}

export function publishSignalingRecovered(): void {
  const current = getState('network.signalingHealth');
  if (
    current.status === 'healthy' ||
    current.status === 'recovered' ||
    current.status === 'expired'
  ) {
    return;
  }
  if (!canRecoverSignalingInPlace()) {
    resetSignalingHealth();
    return;
  }

  const recovered: SignalingHealthState = {
    status: 'recovered',
    attempt: 0,
    maxAttempts: current.maxAttempts,
  };
  setHealth(recovered);
  clearManagedTimer(RECOVERED_CLEAR_TIMER);
  setManagedTimer(
    RECOVERED_CLEAR_TIMER,
    () => {
      if (getState('network.signalingHealth') === recovered) {
        setHealth(HEALTHY_STATE);
      }
    },
    SIGNALING_RECOVERED_VISIBLE_MS,
  );
}

export function resetSignalingHealth(): void {
  clearManagedTimer(RECOVERED_CLEAR_TIMER);
  setHealth(HEALTHY_STATE);
}

export const __signalingHealthForTests = {
  RECOVERED_CLEAR_TIMER,
  SIGNALING_RECOVERED_VISIBLE_MS,
};
