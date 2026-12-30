/**
 * A lower-case random UUID for tracks, requests and connections. bootstrap.ts
 * gives browsers without crypto.randomUUID one of their own; where that could
 * not be installed, the same number is made from random bytes here. Without a
 * secure source this throws `unavailableCode`: a clock or Math.random could
 * give two devices the same number.
 */
export function createRandomUuid(unavailableCode = 'SECURE_RANDOM_UNAVAILABLE'): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  if (typeof cryptoApi?.getRandomValues !== 'function') throw new Error(unavailableCode);
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
