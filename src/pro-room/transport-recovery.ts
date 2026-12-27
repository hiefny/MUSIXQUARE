import { getState, setState } from '../core/state.ts';
import { getRoomContext } from '../rooms/authority.ts';
import {
  publishSignalingExhausted,
  publishSignalingReconnectAttempt,
  publishSignalingRecovered,
  resetSignalingHealth,
  SIGNALING_RECOVERY_MAX_ATTEMPTS,
} from '../network/signaling-health.ts';
import { requestProRoomSignalingEpochAdvance } from './lifecycle-hook.ts';

let recoveryRequested = false;

/**
 * Convert any PRO control-channel loss into an in-place server-channel
 * recovery. Returning true means the caller must suppress ordinary-room
 * disconnect UI and preserve the active session surface.
 */
export function requestProRoomTransportRecovery(): boolean {
  if (getRoomContext().kind !== 'pro') return false;
  if (recoveryRequested) return true;

  recoveryRequested = true;
  publishSignalingReconnectAttempt(1, SIGNALING_RECOVERY_MAX_ATTEMPTS);
  requestProRoomSignalingEpochAdvance();
  return true;
}

/** Restart the exhausted PRO control-channel budget without leaving the room. */
export function restartProRoomTransportRecovery(): boolean {
  if (getRoomContext().kind !== 'pro') return false;
  recoveryRequested = true;
  publishSignalingReconnectAttempt(1, SIGNALING_RECOVERY_MAX_ATTEMPTS);
  requestProRoomSignalingEpochAdvance();
  return true;
}

/** Publish whether the latest presence request met service maintenance. */
export function publishProRoomMaintenance(active: boolean): void {
  if (getState('network.proRoomMaintenance') !== active) {
    setState('network.proRoomMaintenance', active);
  }
}

/**
 * Re-arm the one-shot after the authenticated server channel is live. The
 * connection comes first, so the header notice and the failure window leave
 * with the words they show.
 */
export function markProRoomTransportRecovered(): void {
  recoveryRequested = false;
  publishSignalingRecovered();
  publishProRoomMaintenance(false);
}

/**
 * The automatic budget is spent and the runtime rebuilds the channel on its
 * own slow timer (RO-29): hold the one-shot, so the close of a failed rebuild
 * starts no new budget (only Reconnect does), and show the exhausted state.
 */
export function markProRoomTransportExhausted(): void {
  recoveryRequested = true;
  publishSignalingExhausted(SIGNALING_RECOVERY_MAX_ATTEMPTS);
}

/** Clear room-scoped recovery ownership after leave/terminal teardown. */
export function resetProRoomTransportRecovery(): void {
  recoveryRequested = false;
  resetSignalingHealth();
  publishProRoomMaintenance(false);
}
