/** Private room services. Do not derive these paths from the public API version. */
export const roomServiceRoutes = Object.freeze({
  decommission: '/internal/admin/v1/decommission',
  ownerAccountDeleted: '/internal/admin/v1/owner-account-deleted',
  dispatch: '/internal/developer/v1/dispatch',
  invalidate: '/internal/developer/v1/invalidate',
});

// RO-07 tracks uses of this binding separately to enforce a single request builder.
export const SIGNALING_BROADCAST_PATH = '/internal/realtime/v1/broadcast';

const bridge = '/internal/standard-http-bridge/v1';
export const bridgePaths = Object.freeze({
  open: bridge + '/open',
  send: bridge + '/send',
  poll: bridge + '/poll',
  close: bridge + '/close',
});

export const STANDARD_HTTP_BRIDGE_OBJECT_PREFIX = 'mxqr-standard-http-bridge-v1:';
export const STANDARD_HTTP_BRIDGE_HEADER_VALUE = 'v1';
