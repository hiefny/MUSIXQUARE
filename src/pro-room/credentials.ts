import { PRO_ROOM_PIN_RE } from './room-code.ts';

const OPAQUE_TOKEN_RE = /^[A-Za-z0-9_-](?:[A-Za-z0-9._~-]{30,2046})[A-Za-z0-9_-]$/;

declare const claimTokenBrand: unique symbol;
declare const ownerRecoveryClaimTokenBrand: unique symbol;
declare const ownerTransferClaimTokenBrand: unique symbol;
declare const signalingTicketBrand: unique symbol;

/** A one-time owner activation credential. */
export type ProRoomClaimToken = string & { readonly [claimTokenBrand]: true };

/** A one-time credential that replaces a lost owner browser session. */
export type ProRoomOwnerRecoveryClaimToken = string & {
  readonly [ownerRecoveryClaimTokenBrand]: true;
};

/** A one-time credential that transfers room ownership to another account. */
export type ProRoomOwnerTransferClaimToken = string & {
  readonly [ownerTransferClaimTokenBrand]: true;
};

/** Short-lived, room/epoch-scoped credential consumed only by signaling. */
export type ProRoomSignalingTicket = string & { readonly [signalingTicketBrand]: true };

/**
 * PINs remain strings so leading zeroes are never lost. Formatting such as
 * `0000-0001` is presentation-only and must be normalized before this boundary.
 */
export function isProRoomPin(value: unknown): value is string {
  return typeof value === 'string' && PRO_ROOM_PIN_RE.test(value);
}

function isOpaqueToken(value: unknown): value is string {
  return typeof value === 'string' && OPAQUE_TOKEN_RE.test(value);
}

/** Format validation only; one-time use must be enforced atomically by the server. */
export function parseProRoomClaimToken(value: unknown): ProRoomClaimToken | null {
  return isOpaqueToken(value) ? (value as ProRoomClaimToken) : null;
}

/** Format validation only; purpose, room binding, expiry, and replay stay server-owned. */
export function parseProRoomOwnerRecoveryClaimToken(
  value: unknown,
): ProRoomOwnerRecoveryClaimToken | null {
  return isOpaqueToken(value) ? (value as ProRoomOwnerRecoveryClaimToken) : null;
}

/** Format validation only; purpose, room binding, expiry, and replay stay server-owned. */
export function parseProRoomOwnerTransferClaimToken(
  value: unknown,
): ProRoomOwnerTransferClaimToken | null {
  return isOpaqueToken(value) ? (value as ProRoomOwnerTransferClaimToken) : null;
}

/** Format validation only; role, room, epoch, signature, and expiry stay server-owned. */
export function parseProRoomSignalingTicket(value: unknown): ProRoomSignalingTicket | null {
  return isOpaqueToken(value) ? (value as ProRoomSignalingTicket) : null;
}
