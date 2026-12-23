import { describe, expect, it } from 'vitest';
import { CONTROL_API_VERSION } from '../../control/protocol.ts';
import { accountStorage } from '../../account/account-storage.ts';
import {
  DEVELOPER_ROOMS_PREFIX,
  apiVersionHeader,
} from '../../../cloudflare/developer-api-catalog.ts';
import {
  facadeRoutes,
  roomRoutes,
  projectionSchema,
  receiptSchema,
  INITIAL_MEDIA_ASSET_VERSION,
} from '../../../cloudflare/developer-api-internal.ts';
import {
  proSessionSchema,
  PRO_ROOM_FACADE_PREFIX,
  PRO_ENTRY_POLICY_HEADERS,
  proRoomPath,
  proRoomCodeFromPath,
  matchProRoomFacade,
} from '../../../cloudflare/pro-room-session-contract.ts';
import { roomStorage } from '../../../cloudflare/pro-room-storage.ts';
import {
  bridgePaths,
  roomServiceRoutes,
  SIGNALING_BROADCAST_PATH,
  STANDARD_HTTP_BRIDGE_OBJECT_PREFIX,
  STANDARD_HTTP_BRIDGE_HEADER_VALUE,
} from '../../../cloudflare/room-service-routes.ts';
import {
  isRemoteShareActorId,
  isRemoteShareRequestId,
  remoteShareFormat,
} from '../../../cloudflare/remote-share-contract.ts';

// Use fixed inputs from the deployed contracts so a coordinated rename cannot silently strand a client.
describe('public controls and independent compatibility boundaries', () => {
  it('keeps the external API, projection payloads and command receipts independently versioned', () => {
    expect(CONTROL_API_VERSION).toBe(2);
    expect(DEVELOPER_ROOMS_PREFIX).toBe('/rooms/');
    expect(apiVersionHeader).toEqual({ name: 'Musixquare-Version', value: '2', defaultValue: '2' });
    expect(projectionSchema).toEqual({
      room: 1,
      playback: 1,
      queue: 1,
      effects: 2,
      'queue-mode': 1,
      playlists: 1,
      'playlist-queue': 1,
    });
    expect(INITIAL_MEDIA_ASSET_VERSION).toBe(1);
    expect(receiptSchema).toEqual({ command: 1, uploadReservation: 1, uploadCompletion: 1 });
  });

  it.each([
    ['/internal/v1', facadeRoutes],
    ['/internal/developer/v1', roomRoutes],
  ] as const)('retains the private service endpoints under %s', (prefix, routes) => {
    expect(routes).toEqual({
      read: prefix + '/read',
      commands: { create: prefix + '/commands/create', status: prefix + '/commands/status' },
      queue: { mutate: prefix + '/queue/mutate', updateMode: prefix + '/queue-mode/update' },
      media: {
        reserve: prefix + '/media/uploads/create',
        complete: prefix + '/media/uploads/complete',
      },
    });
  });

  it('recognizes the installed app session endpoint and passes through its original suffix', () => {
    expect(proSessionSchema).toEqual({
      snapshot: 2,
      playbackResult: 1,
      settingsSync: 1,
      queueMode: 1,
    });
    expect(PRO_ENTRY_POLICY_HEADERS).toEqual({ 'X-MXQR-Pro-Entry-Policy': 'optional-v1' });
    expect(PRO_ROOM_FACADE_PREFIX + proRoomPath('000001')).toBe('/api/pro-room/v1/rooms/000001');
    for (const suffix of ['', '/', '/queue', '/media/uploads/complete']) {
      const upstreamPath = '/v1/rooms/000001' + suffix;
      expect(proRoomCodeFromPath(upstreamPath)).toBe('000001');
      expect(matchProRoomFacade('/api/pro-room' + upstreamPath)).toEqual({
        roomCode: '000001',
        upstreamPath,
      });
    }
  });

  it.each([
    '/api/pro-room/v2/rooms/000001',
    '/api/pro-room/v1/rooms/100001',
    '/api/pro-room/v1/rooms/00001',
    '/api/pro-room/v1/rooms/0000011',
    '/api/pro-room/v1/rooms/000001x',
    '/api/pro-room/v1/rooms/000001%2Fqueue',
    '/api/pro-room-alt/v1/rooms/000001',
    '/v2/rooms/000001',
    '/rooms/000001',
  ])('does not route %s as an app session', (path) => {
    expect(matchProRoomFacade(path)).toBeNull();
  });

  it('keeps the private room notifications and bridge object addresses stable', () => {
    expect(SIGNALING_BROADCAST_PATH).toBe('/internal/realtime/v1/broadcast');
    expect(roomServiceRoutes).toEqual({
      decommission: '/internal/admin/v1/decommission',
      ownerAccountDeleted: '/internal/admin/v1/owner-account-deleted',
      dispatch: '/internal/developer/v1/dispatch',
      invalidate: '/internal/developer/v1/invalidate',
    });
    for (const op of ['open', 'send', 'poll', 'close'] as const) {
      expect(bridgePaths[op]).toBe('/internal/standard-http-bridge/v1/' + op);
    }
    expect(STANDARD_HTTP_BRIDGE_OBJECT_PREFIX).toBe('mxqr-standard-http-bridge-v1:');
    expect(STANDARD_HTTP_BRIDGE_HEADER_VALUE).toBe('v1');
  });

  it('continues to address existing room records and browser state', () => {
    expect(roomStorage.core).toBe('pro-room:v2:core');
    expect(roomStorage.slots).toBe('pro-room:v2:slots');
    expect(roomStorage.coreSchema).toBe(2);
    expect(roomStorage.slotsSchema).toBe(1);
    expect(roomStorage.playlistItem('track')).toBe('pro-room:v2:playlist:track');
    expect(roomStorage.slotItem('track')).toBe('pro-room:v2:slot-item:track');
    expect(roomStorage.botRoomHour('000001')).toBe('bot-room-hour-v1:000001');
    expect(accountStorage).toEqual({
      sessionLoginReturn: 'mxqr-account-login-return-v1',
      durableLoginReturn: 'mxqr-account-login-return-durable-v1',
      sessionCounted: 'mxqr-account-activity-session-counted-v1',
      welcomeIntent: 'mxqr-account-welcome-intent-v1',
    });
  });

  it('keeps the peer descriptor, stored object and upload credentials compatible', () => {
    expect(remoteShareFormat).toEqual({
      worker: 3,
      wholeObject: 1,
      downloadAuthorization: 1,
      uploadAssertion: 1,
      uploadKeyring: 1,
      storedObject: 'whole-object-v1',
      peerObject: 'whole-v1',
      requestPrefix: 'rs3_',
      actorPrefix: 'rsa_',
    });
  });

  it.each([
    ['rs3_', isRemoteShareRequestId, isRemoteShareActorId],
    ['rsa_', isRemoteShareActorId, isRemoteShareRequestId],
  ] as const)(
    'validates %s upload identifiers at every boundary without type coercion',
    (prefix, matches, other) => {
      const id = prefix + 'A'.repeat(41) + '-_';
      expect(matches(id)).toBe(true);
      expect(other(id)).toBe(false);
      for (const invalid of [id.slice(0, -1), id + 'A', id.slice(0, -1) + '/', [id], null]) {
        expect(matches(invalid)).toBe(false);
      }
    },
  );
});
