const PRO_ROOM_CODE_RE = /^0\d{5}$/;
export const PRO_ROOM_PIN_RE = /^\d{8}$/;

/**
 * PRO rooms occupy the 000000-099999 range. Standard ephemeral sessions are
 * generated only in the 100000-999999 range, so the two namespaces can never
 * collide even when a client is offline or running an older app build.
 */
export function isProRoomCode(value: unknown): value is string {
  return typeof value === 'string' && PRO_ROOM_CODE_RE.test(value);
}

export function normalizeProRoomPin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D+/g, '').slice(0, 8);
  return PRO_ROOM_PIN_RE.test(digits) ? digits : null;
}
