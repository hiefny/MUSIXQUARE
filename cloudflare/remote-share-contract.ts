/** The service, stored objects, download grants and peer descriptors evolve independently. */
export const remoteShareFormat = {
  worker: 3,
  wholeObject: 1,
  downloadAuthorization: 1,
  uploadAssertion: 1,
  uploadKeyring: 1,
  storedObject: 'whole-object-v1',
  peerObject: 'whole-v1',
  requestPrefix: 'rs3_',
  actorPrefix: 'rsa_',
} as const;

// Both identifiers have the same base64url payload. Match their literal
// prefixes separately so each side accepts exactly the same wire values.
function matchesUploadId(value: unknown, prefix: string): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(prefix) &&
    /^[A-Za-z0-9_-]{43}$/.test(value.slice(prefix.length))
  );
}

// The session body carries both: the private ID of the browser actor, and a
// request nonce derived from its secret. Neither is stored as it is.
export function isRemoteShareActorId(value: unknown): value is string {
  return matchesUploadId(value, remoteShareFormat.actorPrefix);
}

export function isRemoteShareRequestId(value: unknown): value is string {
  return matchesUploadId(value, remoteShareFormat.requestPrefix);
}
