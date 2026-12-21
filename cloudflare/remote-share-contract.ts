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
