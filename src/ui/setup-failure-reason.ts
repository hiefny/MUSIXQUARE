/**
 * Why creating or joining a room failed on the setup screen, as a fixed word for the control
 * API. The screen says the same in a sentence that depends on the language. Each word is
 * chosen when the failure arrives, because the network can be back when a program asks.
 */

import { isHandledByForcedAppUpdate } from '../core/app-build.ts';
import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { isLazyFeatureLoadError } from '../core/lazy-feature-failure.ts';
import { isOfflineSignalingSetupFailure } from '../network/setup-offline-failure.ts';
import { isProRoomTransportFailure, ProRoomApiError } from '../pro-room/api-error.ts';
import type { SetupFailureReason } from '../control/browser.ts';

/** Transport error types and, for errors without one, the messages of the join flow. */
const reasons = new Map<unknown, SetupFailureReason>([
  ['peer-unavailable', 'room-not-found'],
  ['room-full', 'room-full'],
  ['room-password-rate-limited', 'rate-limited'],
  ['rate-limited', 'rate-limited'],
  ['webrtc', 'host-unreachable'],
  ['HOST_UNREACHABLE', 'host-unreachable'],
  ['HOST_DISCONNECTED', 'host-unreachable'],
  ['HOST_CONNECTION_ERROR', 'host-unreachable'],
  ['CONNECT_FAILED', 'host-unreachable'],
  // No answer from the room server in time. Without a network it is named before this table.
  ['network', 'server-unavailable'],
  ['server-error', 'server-unavailable'],
  ['service-unavailable', 'server-unavailable'],
  ['service-maintenance', 'server-unavailable'],
  ['socket-closed', 'server-unavailable'],
  ['disconnected', 'server-unavailable'],
  ['PEER_OPEN_TIMEOUT', 'server-unavailable'],
  ['PEER_NOT_READY', 'server-unavailable'],
  ['NETWORK_INIT_FAILED', 'server-unavailable'],
]);

function proRoomReason(error: ProRoomApiError): SetupFailureReason {
  if (error.code === 'ROOM_NOT_FOUND') return 'room-not-found';
  if (error.code === 'ROOM_FULL') return 'room-full';
  if (error.code === 'RATE_LIMITED') return 'rate-limited';
  return error.status >= 500 ? 'server-unavailable' : 'unknown';
}

export function setupFailureReason(error: unknown): SetupFailureReason {
  if (isLazyFeatureLoadError(error)) return 'reload-required';
  if (isHandledByForcedAppUpdate(error)) return 'update-required';
  if (isOfflineSignalingSetupFailure(error)) return 'network-unavailable';
  if (isProRoomTransportFailure(error))
    return isBrowserReportedOffline() ? 'network-unavailable' : 'server-unavailable';
  if (error instanceof ProRoomApiError) return proRoomReason(error);
  // The HTTPS route to the room server reports a missing or refused answer as an event.
  if (error instanceof Event)
    return (error as Event & { status?: unknown }).status === 429
      ? 'rate-limited'
      : 'server-unavailable';
  const { type, message } = (error ?? {}) as { type?: unknown; message?: unknown };
  // The room is there, and its host is only away for the moment.
  if (message === 'HOST_AWAY') return 'host-unreachable';
  return reasons.get(type) ?? reasons.get(message) ?? 'unknown';
}

let guestJoinReason: SetupFailureReason = 'unknown';

/** Called with each failure that the join screen is about to show. */
export function noteGuestJoinFailure(error: unknown): void {
  guestJoinReason = setupFailureReason(error);
}

/** The reason of the failed join on screen. Without one there it has no meaning. */
export function guestJoinFailureReason(): SetupFailureReason {
  return guestJoinReason;
}
