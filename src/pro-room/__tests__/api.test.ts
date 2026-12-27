import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseProRoomPlaybackCommitEvent,
  parseProRoomPlaybackPrepareEvent,
  proRoomProductionEndpointForTests as PRO_ROOM_PRODUCTION_ENDPOINT,
  proRoomR2HostForTests as PRO_ROOM_R2_HOST,
  ProRoomApiClient,
  ProRoomApiError,
  resolveProRoomEndpointForTests as resolveProRoomEndpoint,
} from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_MAX_ADMINISTRATOR_ITEMS,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomCapability,
  type ProRoomPermissionSet,
  type ProRoomSnapshot,
  type ProRoomSystemAudioPublication,
} from '../contracts.ts';
import { parseProRoomSnapshot } from '../snapshot.ts';
import {
  PRO_ROOM_ENTRY_TICKET_HEADER,
  PRO_ROOM_PLAYING_CHECKPOINT_HEADER,
  parseProRoomPlayingCheckpoint,
} from '../../../cloudflare/pro-room-session-contract.ts';
import { idleProSystemAudio } from './__helpers__/pro-heartbeat.ts';
import {
  proAdministratorDirectory,
  proAdministratorDirectoryV1,
  proAdministratorDirectoryV2,
  proSnapshot,
  proSnapshotV1,
  proSnapshotV2,
  type ProSnapshotFields,
} from './__helpers__/pro-snapshot.ts';
// The Worker's barrier and COMMIT lead, from the copy pro-room-playback-timing.test.ts pins.
import {
  PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS as COMMIT_LEAD_MS,
  PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS as BARRIER_MS,
} from './__helpers__/pro-room-playback-timing-copy.ts';

const ROOM_CODE = '000001';
const PRO_ROOM_PRODUCTION_PATH = new URL(PRO_ROOM_PRODUCTION_ENDPOINT).pathname;
const CLAIM_TOKEN = `v1.${'a'.repeat(32)}.${'B'.repeat(43)}`;
const ACCOUNT_SCOPE = 'S'.repeat(43);
const QUEUE_ITEM_ID = '11111111-1111-4111-8111-111111111111';
const ASSET_ID = 'asset_00000000001';
const IDEMPOTENCY_KEY = '018f977e-5df5-7c8f-bb80-55d847ddec0f';
const OWNER_CAPABILITIES: ProRoomCapability[] = [
  'queue.mutate',
  'playback.control',
  'effects.control',
  'asset.upload',
  'members.manage',
  'room.configure',
];
const OWNER_PERMISSIONS: ProRoomPermissionSet = {
  'media.add': true,
  'playback.control': true,
  'members.kick': true,
  'chat.notice': true,
};
const DELEGATED_PERMISSIONS: ProRoomPermissionSet = {
  'media.add': true,
  'playback.control': true,
  'members.kick': false,
  'chat.notice': true,
};
const DELEGATED_MEMBER_ID = 'member_0000000002';

function administratorDirectory() {
  return proAdministratorDirectory(administratorRows());
}

function administratorRows() {
  return [
    {
      memberId: 'member_0000000001',
      memberDisplayNumber: 0,
      isAuthenticated: true,
      displayName: 'Owner',
      role: 'owner' as const,
      permissions: OWNER_PERMISSIONS,
      inheritedPermissions: Object.keys(OWNER_PERMISSIONS) as Array<keyof ProRoomPermissionSet>,
      onlineDeviceCount: 1,
    },
    {
      memberId: DELEGATED_MEMBER_ID,
      memberDisplayNumber: 2,
      isAuthenticated: true,
      displayName: 'Friend',
      role: 'controller' as const,
      permissions: DELEGATED_PERMISSIONS,
      inheritedPermissions: [] as Array<keyof ProRoomPermissionSet>,
      onlineDeviceCount: 2,
    },
  ];
}

function activeSnapshot(roomCode = ROOM_CODE): ProRoomSnapshot {
  return proSnapshot(activeFields(roomCode));
}

function activeFields(roomCode = ROOM_CODE): ProSnapshotFields {
  return {
    roomCode,
    status: 'active',
    runtime: 'awake',
    revision: 3,
    playlistRevision: 1,
    effectsRevision: 2,
    queueModeRevision: 4,
    playlist: [
      {
        queueItemId: QUEUE_ITEM_ID,
        name: 'Track',
        source: { kind: 'youtube', videoId: 'dQw4w9WgXcQ' },
      },
    ],
    currentQueueItemId: QUEUE_ITEM_ID,
    playback: {
      coordinatorEpoch: 1,
      revision: 2,
      state: 'paused',
      queueItemId: QUEUE_ITEM_ID,
      positionSeconds: 12.5,
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeSubIndex: 0,
      updatedAtMs: 1_800_000_000_000,
    },
    presence: {
      coordinatorEpoch: 1,
      revision: 1,
      participants: [
        {
          participantId: 'participant_00001',
          memberId: 'member_0000000001',
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Owner',
          devicePlatform: 'other',
          role: 'owner',
          capabilities: [...OWNER_CAPABILITIES],
          joinedAtMs: 1_800_000_000_000,
        },
      ],
    },
    quota: {
      limitBytes: PRO_ROOM_QUOTA_BYTES,
      perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
      usedBytes: 0,
      reservedBytes: 0,
    },
    viewer: {
      memberId: 'member_0000000001',
      memberDisplayNumber: 0,
      isAuthenticated: true,
      participantId: 'participant_00001',
      presenceIncarnationId: 'presence_0000000001',
      displayName: 'Owner',
      role: 'owner',
      capabilities: [...OWNER_CAPABILITIES],
    },
    administrators: [
      {
        memberId: 'member_0000000001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: OWNER_PERMISSIONS,
        inheritedPermissions: Object.keys(OWNER_PERMISSIONS) as Array<keyof ProRoomPermissionSet>,
        onlineDeviceCount: 1,
      },
    ],
  };
}

/** The active room after the account detaches: the same device, now an anonymous member. */
function detachedFields(): ProSnapshotFields {
  const fields = activeFields();
  const anonymous = {
    memberId: 'member_anonymous000000001',
    memberDisplayNumber: 2,
    isAuthenticated: false,
    displayName: 'Peer 2',
    role: 'member' as const,
    capabilities: [],
  };
  return {
    ...fields,
    revision: 5,
    presence: {
      ...fields.presence,
      revision: 2,
      participants: [{ ...fields.presence.participants[0]!, ...anonymous }],
    },
    viewer: { ...fields.viewer!, ...anonymous },
    administrators: fields.administrators.map((administrator) => ({
      ...administrator,
      onlineDeviceCount: 0,
    })),
  };
}

/** The PREPARE of the active room's next playback revision, as the Worker sends it. */
function playbackPrepareWire() {
  const playback = activeFields().playback;
  const serverTimeMs = 1_800_000_001_000;
  return {
    type: 'pro-playback-prepare' as const,
    transitionId: 'transition_1234567890123456789012',
    serverTimeMs,
    deadlineAtMs: serverTimeMs + BARRIER_MS,
    basePlaybackRevision: playback.revision,
    target: {
      ...playback,
      revision: playback.revision + 1,
      state: 'playing' as const,
      updatedAtMs: serverTimeMs,
    },
  };
}

function jsonResponse(value: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(value), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json; charset=utf-8', ...init.headers },
  });
}

function requestParts(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>): {
  url: URL;
  init: RequestInit;
} {
  const call = fetchMock.mock.calls[0];
  if (!call) throw new Error('fetch was not called');
  return { url: new URL(String(call[0])), init: call[1] ?? {} };
}

/** No PRO request carries the entry-policy or playlist-slots opt-in header. */
function expectNoOptInHeaders(init: RequestInit | undefined): void {
  const headers = new Headers(init?.headers);
  expect(headers.has('X-MXQR-Pro-Entry-Policy')).toBe(false);
  expect(headers.has('X-MXQR-Pro-Playlist-Slots')).toBe(false);
}

function presignedUrl(): string {
  const url = new URL(`https://${PRO_ROOM_R2_HOST}/pro-media/private-object`);
  url.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  url.searchParams.set('X-Amz-Credential', 'credential');
  url.searchParams.set('X-Amz-Date', '20260716T000000Z');
  url.searchParams.set('X-Amz-Expires', '900');
  url.searchParams.set('X-Amz-SignedHeaders', 'host');
  url.searchParams.set('X-Amz-Signature', 'a'.repeat(64));
  return url.toString();
}

function quota(reservedBytes = 0) {
  return {
    limitBytes: PRO_ROOM_QUOTA_BYTES,
    perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
    usedBytes: 0,
    reservedBytes,
  };
}

async function establishPresence(
  client: ProRoomApiClient,
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>,
  snapshot = activeSnapshot(),
): Promise<void> {
  fetchMock.mockResolvedValueOnce(jsonResponse({ snapshot }));
  await client.enterPresence(snapshot.roomCode);
  fetchMock.mockClear();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PRO room endpoint boundary', () => {
  it('returns a READY validation rejection of the duration attestation without a second request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    const transitionId = `transition_${'A'.repeat(22)}`;
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'INVALID_REQUEST' }, { status: 400 }))
      .mockResolvedValueOnce(
        jsonResponse({ ok: true, transitionId, status: 'committed', playbackRevision: 2 }),
      );
    // Every PRO Worker the recovery floor allows reads the attestation, so a
    // 400 is a real rejection, never a reason to resend READY without it.
    await expect(
      client.reportPlaybackTransitionReady({
        code: ROOM_CODE,
        transitionId,
        basePlaybackRevision: 1,
        status: 'ready',
        durationSeconds: 180,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST', status: 400 });
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { basePlaybackRevision: 1, status: 'ready', durationSeconds: 180 },
    ]);
  });

  it.each([400, 403, 409, 503])(
    'does not retry a READY error without a duration attestation either (%s)',
    async (status) => {
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      fetchMock.mockResolvedValue(jsonResponse({ error: 'INVALID_REQUEST' }, { status }));
      await expect(
        client.reportPlaybackTransitionReady({
          code: ROOM_CODE,
          transitionId: `transition_${'A'.repeat(22)}`,
          basePlaybackRevision: 1,
          status: 'ready',
          ...(status === 400 ? {} : { durationSeconds: 180 }),
        }),
      ).rejects.toMatchObject({ status });
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );

  it('releases a request whose JSON body stalls after response headers', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          pull: () => new Promise<void>(() => undefined),
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });
    const pending = client.getBootstrap(ROOM_CODE);
    const rejected = expect(pending).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    await vi.advanceTimersByTimeAsync(15_000);

    await rejected;
  });

  it('bounds a presence heartbeat by the deadline its caller gives', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    // A request that never answers: only its deadline settles it.
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
            once: true,
          });
        }),
    );
    let ownSettled = false;
    let genericSettled = false;
    const own = client
      .heartbeat(ROOM_CODE, undefined, undefined, { timeoutMs: 8_000 })
      .catch((error: unknown) => error)
      .finally(() => (ownSettled = true));
    const generic = client
      .heartbeat(ROOM_CODE)
      .catch((error: unknown) => error)
      .finally(() => (genericSettled = true));

    await vi.advanceTimersByTimeAsync(7_999);
    expect(ownSettled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ownSettled).toBe(true);
    await expect(own).resolves.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    // Without its own deadline a heartbeat keeps the generic 15 s one.
    expect(genericSettled).toBe(false);
    await vi.advanceTimersByTimeAsync(7_000);
    await expect(generic).resolves.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });

  it('uses production off loopback and only accepts trusted HTTPS or loopback overrides', () => {
    expect(resolveProRoomEndpoint(undefined)).toBe(PRO_ROOM_PRODUCTION_ENDPOINT);
    expect(resolveProRoomEndpoint(undefined, 'https://musixquare.com/room/000001', 'false')).toBe(
      PRO_ROOM_PRODUCTION_ENDPOINT,
    );
    expect(
      resolveProRoomEndpoint(undefined, 'https://preview.musixquare.com/room/000001', 'false'),
    ).toBe(PRO_ROOM_PRODUCTION_ENDPOINT);
    expect(resolveProRoomEndpoint('https://pro-staging.musixquare.com/')).toBe(
      'https://pro-staging.musixquare.com',
    );
    expect(resolveProRoomEndpoint('https://musixquare.com/api/pro-room/')).toBe(
      'https://musixquare.com/api/pro-room',
    );
    expect(resolveProRoomEndpoint('https://www.musixquare.com/api/pro-room')).toBe(
      'https://www.musixquare.com/api/pro-room',
    );
    expect(resolveProRoomEndpoint('http://127.0.0.1:8789')).toBe('http://127.0.0.1:8789');
    expect(resolveProRoomEndpoint('https://localhost:8789')).toBe('https://localhost:8789');
    expect(resolveProRoomEndpoint('http://[::1]:8789')).toBe('http://[::1]:8789');
    expect(resolveProRoomEndpoint('http://localhost:3000/api/pro-room')).toBe(
      'http://localhost:3000/api/pro-room',
    );

    expect(resolveProRoomEndpoint('http://pro.musixquare.com')).toBe(PRO_ROOM_PRODUCTION_ENDPOINT);
    expect(resolveProRoomEndpoint('https://musixquare.com')).toBe(PRO_ROOM_PRODUCTION_ENDPOINT);
    expect(resolveProRoomEndpoint('https://musixquare.com.evil.example')).toBe(
      PRO_ROOM_PRODUCTION_ENDPOINT,
    );
    expect(resolveProRoomEndpoint('https://pro.musixquare.com/path')).toBe(
      PRO_ROOM_PRODUCTION_ENDPOINT,
    );
    expect(resolveProRoomEndpoint('https://musixquare.com/api/pro-room/other')).toBe(
      PRO_ROOM_PRODUCTION_ENDPOINT,
    );
    expect(resolveProRoomEndpoint('javascript:alert(1)')).toBe(PRO_ROOM_PRODUCTION_ENDPOINT);
  });

  it('fails closed to the same-origin PRO facade on loopback unless explicitly opted in', () => {
    expect(resolveProRoomEndpoint(undefined, 'http://localhost:3000/app', 'false')).toBe(
      'http://localhost:3000/api/pro-room',
    );
    expect(resolveProRoomEndpoint('invalid', 'http://127.0.0.1:4173/', '1')).toBe(
      'http://127.0.0.1:4173/api/pro-room',
    );
    expect(resolveProRoomEndpoint(undefined, 'http://[::1]:4183/', undefined)).toBe(
      'http://[::1]:4183/api/pro-room',
    );
    expect(resolveProRoomEndpoint(undefined, 'http://localhost:3000/app', ' TRUE ')).toBe(
      PRO_ROOM_PRODUCTION_ENDPOINT,
    );
    expect(resolveProRoomEndpoint(undefined, 'http://localhost:3000/app', 'true', 'e2e')).toBe(
      'http://localhost:3000/api/pro-room',
    );

    // A validated endpoint remains an intentional routing decision rather
    // than an implicit fallback, including when the app shell is on loopback.
    expect(
      resolveProRoomEndpoint(
        'https://pro-staging.musixquare.com/',
        'http://localhost:3000/app',
        'false',
      ),
    ).toBe('https://pro-staging.musixquare.com');
  });

  it('keeps a default loopback PRO request on the Vite same-origin boundary', async () => {
    const bootstrap = {
      roomCode: ROOM_CODE,
      status: 'activation_required',
      passwordRequired: true,
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bootstrap));
    const endpoint = resolveProRoomEndpoint(undefined, 'http://localhost:3000/app', 'false');
    const client = new ProRoomApiClient({ endpoint, fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).resolves.toEqual(bootstrap);

    const { url } = requestParts(fetchMock);
    expect(url.toString()).toBe('http://localhost:3000/api/pro-room/v1/rooms/000001/bootstrap');
    expect(url.origin).not.toBe(new URL(PRO_ROOM_PRODUCTION_ENDPOINT).origin);
  });

  it('bootstraps with cookies, no bearer, no query, and a bounded exact response', async () => {
    const bootstrap = {
      roomCode: ROOM_CODE,
      status: 'activation_required',
      passwordRequired: true,
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bootstrap));
    const signal = new AbortController().signal;
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE, signal)).resolves.toEqual(bootstrap);

    const { url, init } = requestParts(fetchMock);
    expect(url.toString()).toBe(`${PRO_ROOM_PRODUCTION_ENDPOINT}/v1/rooms/000001/bootstrap`);
    expect(url.search).toBe('');
    expect(init.credentials).toBe('include');
    expect(init.cache).toBe('no-store');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal).not.toBe(signal);
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('accept')).toBeNull();
  });

  it('rejects a bootstrap body that exceeds its declared bound before parsing it', async () => {
    let cancelled = false;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          cancel() {
            cancelled = true;
          },
        }),
        {
          headers: {
            'content-type': 'application/json',
            'content-length': '9000',
          },
        },
      ),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'RESPONSE_TOO_LARGE',
      status: 200,
    });
    await vi.waitFor(() => expect(cancelled).toBe(true));
  });

  it('does not let a non-cooperative stream cancel pin an oversized bootstrap response', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(9_000));
          },
          cancel,
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'RESPONSE_TOO_LARGE',
      status: 200,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('cancels an unread non-JSON error response before rejecting it', async () => {
    let cancelled = false;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          cancel() {
            cancelled = true;
          },
        }),
        { status: 502, headers: { 'content-type': 'text/plain' } },
      ),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'HTTP_502',
      status: 502,
    });
    await vi.waitFor(() => expect(cancelled).toBe(true));
  });

  it('rejects any bootstrap response that tries to expose a claim credential', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        roomCode: ROOM_CODE,
        status: 'activation_required',
        passwordRequired: true,
        claimToken: CLAIM_TOKEN,
      }),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  // Every PRO Worker since release W answers bootstrap with the entry policy,
  // so an answer without it is refused instead of read as a protected room.
  it.each([
    ['activation_required', true],
    ['pin_required', true],
    ['open', false],
    ['suspended', true],
  ] as const)(
    'rejects a %s bootstrap answer without passwordRequired',
    async (status, passwordRequired) => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse({ roomCode: ROOM_CODE, status, passwordRequired }))
        .mockResolvedValueOnce(jsonResponse({ roomCode: ROOM_CODE, status }));
      const client = new ProRoomApiClient({ fetch: fetchMock });

      await expect(client.getBootstrap(ROOM_CODE)).resolves.toEqual({
        roomCode: ROOM_CODE,
        status,
        passwordRequired,
      });
      await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    },
  );
});

describe('PRO room cookie session API', () => {
  it('keeps the one-time claim in the activation JSON body and returns a parsed snapshot', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ snapshot: activeSnapshot() }));
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(
      client.activate({
        code: ROOM_CODE,
        claimToken: CLAIM_TOKEN,
        expectedAccountScope: ACCOUNT_SCOPE,
        ownerName: ' Owner ',
      }),
    ).resolves.toEqual(activeSnapshot());

    const { url, init } = requestParts(fetchMock);
    expect(url.toString()).toBe(`${PRO_ROOM_PRODUCTION_ENDPOINT}/v1/rooms/000001/activation`);
    expect(url.toString()).not.toContain(CLAIM_TOKEN);
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('authorization')).toBeNull();
    expect(new Headers(init.headers).get('X-MXQR-Account-Expected-Scope')).toBe(ACCOUNT_SCOPE);
    expect(JSON.parse(String(init.body))).toEqual({
      claimToken: CLAIM_TOKEN,
      ownerName: 'Owner',
    });
  });

  it.each([undefined, null, '', 'S'.repeat(42), 'S'.repeat(44), '!'.repeat(43)])(
    'rejects invalid activation account confirmation %s before sending',
    (expectedAccountScope) => {
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });

      expect(() =>
        client.activate({
          code: ROOM_CODE,
          claimToken: CLAIM_TOKEN,
          expectedAccountScope: expectedAccountScope as string,
        }),
      ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_SESSION_CHANGED', status: 409 }));
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('rejects an invisible PRO owner display name before sending activation', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });

    for (const ownerName of ['\u3164', 'Owner\u200b', 'Owner\u00a0name', '️']) {
      expect(() =>
        client.activate({
          code: ROOM_CODE,
          claimToken: CLAIM_TOKEN,
          expectedAccountScope: ACCOUNT_SCOPE,
          ownerName,
        }),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_DISPLAY_NAME' }));
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exchanges an owner-recovery claim only in a strict POST body', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ snapshot: activeSnapshot() }));
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(
      client.recoverOwner({
        code: ROOM_CODE,
        claimToken: CLAIM_TOKEN,
      }),
    ).resolves.toEqual(activeSnapshot());

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/owner-recovery`);
    expect(url.search).toBe('');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(String(init.body))).toEqual({
      claimToken: CLAIM_TOKEN,
    });
    expect(url.toString()).not.toContain(CLAIM_TOKEN);
  });

  it('rejects malformed recovery input and non-exact recovery responses', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        snapshot: activeSnapshot(),
        ownerToken: CLAIM_TOKEN,
      }),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    expect(() => client.recoverOwner({ code: ROOM_CODE, claimToken: 'short' })).toThrow(
      expect.objectContaining({ code: 'INVALID_RECOVERY_CLAIM_TOKEN' }),
    );
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      client.recoverOwner({ code: ROOM_CODE, claimToken: CLAIM_TOKEN }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('exchanges an owner-transfer claim without a PIN only in a strict POST body', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ snapshot: { ...activeSnapshot(), passwordRequired: false } }),
      );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    // Owner decision 2026-10-23: the transfer leaves the entry password off.
    await expect(
      client.transferOwner({
        code: ROOM_CODE,
        claimToken: CLAIM_TOKEN,
        requestId: IDEMPOTENCY_KEY,
      }),
    ).resolves.toEqual({ ...activeSnapshot(), passwordRequired: false });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/owner-transfer`);
    expect(url.search).toBe('');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expectNoOptInHeaders(init);
    expect(JSON.parse(String(init.body))).toEqual({
      claimToken: CLAIM_TOKEN,
      requestId: IDEMPOTENCY_KEY,
    });
    expect(url.toString()).not.toContain(CLAIM_TOKEN);
  });

  it('rejects malformed owner-transfer credentials before fetch', () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });

    expect(() =>
      client.transferOwner({
        code: ROOM_CODE,
        claimToken: 'short',
        requestId: IDEMPOTENCY_KEY,
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_TRANSFER_CLAIM_TOKEN' }));
    expect(() =>
      client.transferOwner({
        code: ROOM_CODE,
        claimToken: CLAIM_TOKEN,
        requestId: 'short',
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_IDEMPOTENCY_KEY' }));
    expect(() =>
      client.transferOwner({
        code: ROOM_CODE,
        claimToken: CLAIM_TOKEN,
        requestId: 'request.id.with.dots',
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_IDEMPOTENCY_KEY' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates a member session without exposing a token to browser code', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        snapshot: activeSnapshot(),
        session: { expiresAtMs: 1_900_000_000_000 },
      }),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(
      client.createSession({ code: ROOM_CODE, pin: '12345678', requestId: IDEMPOTENCY_KEY }),
    ).resolves.toEqual(activeSnapshot());

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/sessions`);
    expect(JSON.parse(String(init.body))).toEqual({
      pin: '12345678',
      requestId: IDEMPOTENCY_KEY,
    });
    expect(String(init.body)).not.toContain('token');
  });

  it('generates a bounded session request id and rejects an invalid explicit one locally', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        snapshot: activeSnapshot(),
        session: { expiresAtMs: 1_900_000_000_000 },
      }),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await client.createSession({ code: ROOM_CODE, pin: '12345678' });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      pin: '12345678',
      requestId: expect.stringMatching(/^mxqr-pro-[a-f0-9]{48}$/u),
    });
    expect(() =>
      client.createSession({ code: ROOM_CODE, pin: '12345678', requestId: 'short' }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_IDEMPOTENCY_KEY' }));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('joins a public room without fabricating a PIN or sending an opt-in header', async () => {
    const snapshot = { ...activeSnapshot(), passwordRequired: false };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ roomCode: ROOM_CODE, status: 'open', passwordRequired: false }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ snapshot, session: { expiresAtMs: 1_800_000_000_000 } }),
      );
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await expect(client.getBootstrap(ROOM_CODE)).resolves.toMatchObject({
      status: 'open',
      passwordRequired: false,
    });
    await expect(
      client.createSession({ code: ROOM_CODE, requestId: IDEMPOTENCY_KEY }),
    ).resolves.toEqual(snapshot);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) expectNoOptInHeaders(init);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      requestId: IDEMPOTENCY_KEY,
    });
  });

  it.each([
    { status: 'open' },
    { status: 'open', passwordRequired: true },
    { status: 'pin_required', passwordRequired: false },
    { status: 'pin_required', passwordRequired: 'false' },
  ])('rejects an inconsistent optional entry policy %j', async (policy) => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ roomCode: ROOM_CODE, ...policy }));
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('disables a PIN with an explicit null and rejects a contradictory acknowledgement', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ ok: true, passwordRequired: false }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, passwordRequired: true }));
    await expect(client.changePin(ROOM_CODE, null)).resolves.toBeUndefined();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ pin: null });
    await expect(client.changePin(ROOM_CODE, null)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('sends the keep choice only with a PIN and requires the exact echo', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockClear();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ ok: true, passwordRequired: true }))
      .mockResolvedValueOnce(
        jsonResponse({ ok: true, passwordRequired: true, existingParticipants: 'keep_present' }),
      );
    // "Make everyone re-enter" sends the PIN without a membership choice.
    await expect(client.changePin(ROOM_CODE, '87654321')).resolves.toBeUndefined();
    await expect(
      client.changePin(ROOM_CODE, '11223344', undefined, 'keep_present'),
    ).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { pin: '87654321' },
      { pin: '11223344', existingParticipants: 'keep_present' },
    ]);
    for (const [, init] of fetchMock.mock.calls) expectNoOptInHeaders(init);

    // A keep request never succeeds on the legacy acknowledgement or a wrong echo.
    for (const body of [
      { ok: true, passwordRequired: true },
      { ok: true, passwordRequired: true, existingParticipants: 'revoke_all' },
      { ok: true, passwordRequired: false, existingParticipants: 'keep_present' },
      { ok: true, passwordRequired: true, existingParticipants: 'keep_present', extra: 1 },
    ]) {
      fetchMock.mockResolvedValueOnce(jsonResponse(body));
      await expect(
        client.changePin(ROOM_CODE, '11223344', undefined, 'keep_present'),
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
    // A 400 reaches the caller unchanged.
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'INVALID_REQUEST' }, { status: 400 }));
    await expect(
      client.changePin(ROOM_CODE, '11223344', undefined, 'keep_present'),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST', status: 400, sessionEndReason: null });
    // The body without a choice still rejects an echo it did not ask for.
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ ok: true, passwordRequired: true, existingParticipants: 'keep_present' }),
    );
    await expect(client.changePin(ROOM_CODE, '87654321')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    const sentBefore = fetchMock.mock.calls.length;
    await expect(
      client.changePin(ROOM_CODE, null, undefined, 'keep_present'),
    ).rejects.toMatchObject({ code: 'INVALID_PIN' });
    await expect(
      client.changePin(ROOM_CODE, '11223344', undefined, 'revoke_all' as never),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(fetchMock.mock.calls).toHaveLength(sentBefore);
  });

  it.each(['PIN_ENABLED', 'PIN_CHANGED', 'REMOVED', 'DEVICE_REMOVED'] as const)(
    'exposes the %s session-end reason only on a 401 SESSION_REQUIRED',
    async (reason) => {
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ error: 'SESSION_REQUIRED', reason }, { status: 401 }),
      );
      const ended = await client.heartbeat(ROOM_CODE).catch((error: unknown) => error);
      expect(ended).toBeInstanceOf(ProRoomApiError);
      expect(ended).toMatchObject({
        code: 'SESSION_REQUIRED',
        status: 401,
        sessionEndReason: reason,
      });

      for (const [body, status] of [
        [{ error: 'SESSION_REQUIRED', reason }, 409],
        [{ error: 'PRESENCE_EXPIRED', reason }, 401],
        [{ error: 'PRESENCE_EXPIRED', reason }, 409],
        [{ error: 'SESSION_REQUIRED', reason: reason.toLowerCase() }, 401],
        [{ error: 'SESSION_REQUIRED', reason: 'BANNED' }, 401],
        [{ error: 'SESSION_REQUIRED', reason: ['REMOVED'] }, 401],
        [{ error: 'SESSION_REQUIRED' }, 401],
      ] as const) {
        fetchMock.mockResolvedValueOnce(jsonResponse(body, { status }));
        const other = await client.heartbeat(ROOM_CODE).catch((error: unknown) => error);
        expect(other).toBeInstanceOf(ProRoomApiError);
        expect((other as ProRoomApiError).sessionEndReason).toBeNull();
      }
      // Every case reached the network; none was refused locally.
      expect(fetchMock).toHaveBeenCalledTimes(8);
    },
  );

  it('parses snapshot-returning methods and strict ok-only mutations', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ snapshot: activeSnapshot() }))
      .mockResolvedValueOnce(
        jsonResponse({ snapshot: activeSnapshot(), systemAudio: idleProSystemAudio(3) }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true, passwordRequired: true }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    await expect(client.getSnapshot(ROOM_CODE)).resolves.toEqual(activeSnapshot());
    await expect(client.heartbeat(ROOM_CODE)).resolves.toEqual({
      snapshot: activeSnapshot(),
      systemAudio: idleProSystemAudio(3),
    });
    await expect(client.changePin(ROOM_CODE, '87654321')).resolves.toBeUndefined();
    await expect(
      client.closeSessionFenced({
        code: ROOM_CODE,
        expectedParticipantId: activeSnapshot().viewer!.participantId,
        expectedPresenceIncarnationId: activeSnapshot().viewer!.presenceIncarnationId,
      }),
    ).resolves.toBeUndefined();

    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/snapshot`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/presence/heartbeat`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/pin`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/sessions/current/close`,
    ]);
    const activeHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(activeHeaders.get('x-mxqr-pro-participant-id')).toBe(
      activeSnapshot().viewer!.participantId,
    );
    expect(activeHeaders.get('x-mxqr-pro-presence-incarnation')).toBe(
      activeSnapshot().viewer!.presenceIncarnationId,
    );
    expect(activeHeaders.get('x-mxqr-pro-presence-recovery')).toBe('1');
    const fencedInit = fetchMock.mock.calls[3]?.[1];
    expect(fencedInit?.method).toBe('POST');
    expect(new Headers(fencedInit?.headers).get('content-type')).toBe('text/plain;charset=UTF-8');
    expect(JSON.parse(String(fencedInit?.body))).toEqual({
      expectedParticipantId: activeSnapshot().viewer!.participantId,
      expectedPresenceIncarnationId: activeSnapshot().viewer!.presenceIncarnationId,
    });
  });

  it('attaches the current App account through the cookie facade without a browser identity body', async () => {
    const linked = activeSnapshot();
    linked.revision = 4;
    linked.viewer = {
      ...linked.viewer!,
      memberDisplayNumber: 0,
      isAuthenticated: true,
      displayName: 'Minsu',
    };
    linked.presence = {
      ...linked.presence,
      revision: 2,
      participants: [
        {
          ...linked.presence.participants[0]!,
          memberId: linked.viewer.memberId,
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Minsu',
        },
      ],
    };
    linked.administrators = linked.administrators.map((administrator) => ({
      ...administrator,
      displayName:
        administrator.memberId === linked.viewer?.memberId ? 'Minsu' : administrator.displayName,
    }));
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse({ snapshot: linked }));

    await expect(client.attachCurrentAccount(ROOM_CODE)).resolves.toEqual(linked);

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/sessions/current/account`,
    );
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).get('x-mxqr-account-id')).toBeNull();
    expect(new Headers(init.headers).get('x-mxqr-pro-participant-id')).toBe(
      activeSnapshot().viewer!.participantId,
    );
  });

  it('renews the current physical account lease with a bounded bodyless request', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ ok: true, leaseExpiresAtMs: 1_900_000_120_000 }));
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.renewCurrentAccountLease(ROOM_CODE)).resolves.toEqual({
      leaseExpiresAtMs: 1_900_000_120_000,
    });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/sessions/current/account/lease`,
    );
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    const headers = new Headers(init.headers);
    expect(headers.get('x-mxqr-pro-participant-id')).toBeNull();
    expect(headers.get('x-mxqr-account-id')).toBeNull();
  });

  it('detaches the current account by room session cookie without requiring live presence headers', async () => {
    const detached = activeSnapshot();
    detached.revision = 5;
    detached.administrators = [
      {
        memberId: 'member_0000000001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: OWNER_PERMISSIONS,
        inheritedPermissions: Object.keys(OWNER_PERMISSIONS) as Array<keyof ProRoomPermissionSet>,
        onlineDeviceCount: 0,
      },
    ];
    detached.viewer = {
      ...detached.viewer!,
      memberId: 'member_anonymous000000001',
      memberDisplayNumber: 2,
      isAuthenticated: false,
      displayName: 'Peer 2',
      role: 'member',
      capabilities: [],
    };
    detached.presence = {
      ...detached.presence,
      revision: 2,
      participants: [
        {
          ...detached.presence.participants[0]!,
          memberId: detached.viewer.memberId,
          memberDisplayNumber: 2,
          isAuthenticated: false,
          displayName: 'Peer 2',
          role: 'member',
          capabilities: [],
        },
      ],
    };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, detached: true, snapshot: detached }));

    await expect(client.detachCurrentAccount(ROOM_CODE)).resolves.toEqual({
      ok: true,
      detached: true,
      snapshot: detached,
    });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/sessions/current/account`,
    );
    expect(init.method).toBe('DELETE');
    expect(init.body).toBeUndefined();
    const headers = new Headers(init.headers);
    expect(headers.get('x-mxqr-pro-participant-id')).toBeNull();
    expect(headers.get('x-mxqr-pro-presence-incarnation')).toBeNull();
    expect(headers.get('x-mxqr-pro-detach-version')).toBeNull();
  });

  it('accepts a detached account result with no snapshot when presence already expired', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, detached: true, snapshot: null }));

    await expect(client.detachCurrentAccount(ROOM_CODE)).resolves.toEqual({
      ok: true,
      detached: true,
      snapshot: null,
    });
  });

  it('sends known heartbeat revisions and reuses the validated local snapshot on a compact reply', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock, snapshot);
    const live = {
      generation: 4,
      status: 'live',
      ownerParticipantId: 'participant_00002',
      claimExpiresAt: null,
      liveExpiresAt: 1_800_000,
      publication: {
        publicationId: 'publication_000000001',
        sessionId: 'session_0000000000001',
        track: { trackName: 'system-audio', mid: '0' },
      },
    } as const;
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        notModified: true,
        revision: snapshot.revision,
        playlistRevision: snapshot.playlistRevision,
        presenceRevision: snapshot.presence.revision,
        playbackRevision: snapshot.playback.revision,
        coordinatorEpoch: snapshot.presence.coordinatorEpoch,
        systemAudio: live,
      }),
    );

    const heartbeat = await client.heartbeat(ROOM_CODE, undefined, snapshot);
    // The installed object itself, so callers can skip re-reading it.
    expect(heartbeat.snapshot).toBe(snapshot);
    expect(heartbeat.systemAudio).toEqual(live);

    // The room names why it ended a share beside the idle state, and only a
    // reason this App knows is taken from there.
    for (const [header, expected] of [
      ['device-limit', { ...idleProSystemAudio(2), endReason: 'device-limit' }],
      ['duration-limit', { ...idleProSystemAudio(2), endReason: 'duration-limit' }],
      ['something-new', idleProSystemAudio(2)],
    ] as const) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          { snapshot, systemAudio: idleProSystemAudio(2) },
          { headers: { 'x-mxqr-system-audio-end': header } },
        ),
      );
      expect((await client.heartbeat(ROOM_CODE)).systemAudio).toEqual(expected);
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          { systemAudio: idleProSystemAudio(2) },
          { headers: { 'x-mxqr-system-audio-end': header } },
        ),
      );
      expect(await client.getSystemAudioState(ROOM_CODE)).toEqual(expected);
    }
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      revision: snapshot.revision,
      playlistRevision: snapshot.playlistRevision,
      presenceRevision: snapshot.presence.revision,
      playbackRevision: snapshot.playback.revision,
      coordinatorEpoch: snapshot.presence.coordinatorEpoch,
    });
  });

  // A live LAN-direct has no media deadline: every PRO Worker since PRO
  // snapshot schemaVersion 2 sends liveExpiresAt null there, the only value
  // this App reads (PLE-04). One invalid systemAudio voids the whole heartbeat
  // reply, so the numeric compatibility value of earlier PRO Workers fails
  // both forms with INVALID_RESPONSE.
  it.each([
    { outcome: 'reads', liveExpiresAt: null },
    { outcome: 'refuses with INVALID_RESPONSE', liveExpiresAt: 1_800_000 },
  ] as const)(
    '$outcome a full and a compact heartbeat whose live LAN-direct has liveExpiresAt $liveExpiresAt',
    async ({ liveExpiresAt }) => {
      const snapshot = activeSnapshot();
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock, snapshot);
      const direct = {
        generation: 4,
        status: 'live',
        ownerParticipantId: 'participant_00002',
        claimExpiresAt: null,
        liveExpiresAt,
        publication: {
          publicationId: 'publication_000000001',
          transport: 'lan-direct',
          protocolVersion: 2,
        },
      } as const;
      fetchMock.mockResolvedValueOnce(jsonResponse({ snapshot, systemAudio: direct }));
      if (liveExpiresAt === null) {
        const full = await client.heartbeat(ROOM_CODE);
        expect(full.systemAudio).toEqual(direct);
      } else {
        await expect(client.heartbeat(ROOM_CODE)).rejects.toMatchObject({
          code: 'INVALID_RESPONSE',
        });
      }

      fetchMock.mockResolvedValueOnce(
        jsonResponse({
          notModified: true,
          revision: snapshot.revision,
          playlistRevision: snapshot.playlistRevision,
          presenceRevision: snapshot.presence.revision,
          playbackRevision: snapshot.playback.revision,
          coordinatorEpoch: snapshot.presence.coordinatorEpoch,
          systemAudio: direct,
        }),
      );
      if (liveExpiresAt === null) {
        const compact = await client.heartbeat(ROOM_CODE, undefined, snapshot);
        expect(compact.snapshot).toBe(snapshot);
        expect(compact.systemAudio).toEqual(direct);
      } else {
        await expect(client.heartbeat(ROOM_CODE, undefined, snapshot)).rejects.toMatchObject({
          code: 'INVALID_RESPONSE',
        });
      }
    },
  );

  it('completes a reply without the playlist with the one it named, and asks for a whole one after a misfit', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock, snapshot);
    const { playlist: _playlist, ...withoutPlaylist } = {
      ...snapshot,
      revision: snapshot.revision + 1,
      effectsRevision: snapshot.effectsRevision + 1,
    };
    const beat = async (body: Record<string, unknown>) => {
      fetchMock.mockResolvedValueOnce(jsonResponse({ ...body, systemAudio: idleProSystemAudio() }));
      const reply = await client
        .heartbeat(ROOM_CODE, undefined, snapshot)
        .catch((error: unknown) => error);
      const headers = new Headers(fetchMock.mock.lastCall?.[1]?.headers);
      return { reply, header: headers.get('X-MXQR-Pro-Known-Playlist') };
    };

    expect(await beat({ snapshotWithoutPlaylist: withoutPlaylist })).toEqual({
      reply: {
        snapshot: { ...withoutPlaylist, playlist: snapshot.playlist },
        systemAudio: idleProSystemAudio(),
      },
      header: '1',
    });

    const later = { ...withoutPlaylist, playlistRevision: snapshot.playlistRevision + 1 };
    const count = structuredClone(withoutPlaylist);
    (count.playlistSlots.slots[count.playlistSlots.activeSlot] as { count: number }).count += 1;
    for (const misfit of [
      { snapshotWithoutPlaylist: later },
      { snapshotWithoutPlaylist: count },
      { snapshotWithoutPlaylist: { ...withoutPlaylist, playlist: [] } },
      { snapshotWithoutPlaylist: withoutPlaylist, notModified: true },
    ]) {
      expect(await beat(misfit)).toMatchObject({
        reply: { code: 'INVALID_RESPONSE' },
        header: '1',
      });
      expect(await beat({ snapshot: { ...snapshot, revision: snapshot.revision + 2 } })).toEqual({
        reply: {
          snapshot: { ...snapshot, revision: snapshot.revision + 2 },
          systemAudio: idleProSystemAudio(),
        },
        header: null,
      });
    }
  });

  it('rejects a compact heartbeat reply that does not match the caller snapshot', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock, snapshot);
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        notModified: true,
        revision: snapshot.revision + 1,
        playlistRevision: snapshot.playlistRevision,
        presenceRevision: snapshot.presence.revision,
        playbackRevision: snapshot.playback.revision,
        coordinatorEpoch: snapshot.presence.coordinatorEpoch,
        systemAudio: idleProSystemAudio(),
      }),
    );

    await expect(client.heartbeat(ROOM_CODE, undefined, snapshot)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('requires the exact 9.0.0 heartbeat envelope with its system-audio state', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock, snapshot);
    const compact = {
      notModified: true,
      revision: snapshot.revision,
      playlistRevision: snapshot.playlistRevision,
      presenceRevision: snapshot.presence.revision,
      playbackRevision: snapshot.playback.revision,
      coordinatorEpoch: snapshot.presence.coordinatorEpoch,
    };
    for (const body of [
      // Pre-9.0.0 replies carried no system-audio state.
      { snapshot },
      compact,
      { snapshot, systemAudio: { ...idleProSystemAudio(), status: 'paused' } },
      { snapshot, systemAudio: { ...idleProSystemAudio(), leaseId: 'private' } },
      { ...compact, systemAudio: null },
      { snapshot, systemAudio: idleProSystemAudio(), notModified: true },
      { ...compact, systemAudio: idleProSystemAudio(), snapshot },
    ]) {
      fetchMock.mockResolvedValueOnce(jsonResponse(body));
      await expect(client.heartbeat(ROOM_CODE, undefined, snapshot)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('keeps the activation/enter lease tab-local and never adopts identity from refresh data', async () => {
    const replacement = {
      ...activeSnapshot(),
      revision: 4,
      viewer: {
        ...activeSnapshot().viewer!,
        presenceIncarnationId: 'presence_0000000002',
      },
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ snapshot: activeSnapshot() }))
      .mockResolvedValueOnce(jsonResponse({ snapshot: replacement }))
      .mockResolvedValueOnce(
        jsonResponse({ snapshot: replacement, systemAudio: idleProSystemAudio() }),
      );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getSnapshot(ROOM_CODE)).rejects.toMatchObject({
      code: 'PRESENCE_IDENTITY_REQUIRED',
      status: 409,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await client.enterPresence(ROOM_CODE);
    expect(client.presenceIdentity(ROOM_CODE)).toEqual({
      participantId: activeSnapshot().viewer!.participantId,
      presenceIncarnationId: activeSnapshot().viewer!.presenceIncarnationId,
    });
    await client.getSnapshot(ROOM_CODE);
    await client.heartbeat(ROOM_CODE);
    const heartbeatHeaders = new Headers(fetchMock.mock.calls[2]?.[1]?.headers);
    expect(heartbeatHeaders.get('x-mxqr-pro-presence-incarnation')).toBe(
      activeSnapshot().viewer!.presenceIncarnationId,
    );
    expect(client.presenceIdentity(ROOM_CODE)?.presenceIncarnationId).toBe(
      activeSnapshot().viewer!.presenceIncarnationId,
    );

    client.clearPresenceIdentity(ROOM_CODE, {
      participantId: activeSnapshot().viewer!.participantId,
      presenceIncarnationId: replacement.viewer.presenceIncarnationId,
    });
    expect(client.presenceIdentity(ROOM_CODE)).not.toBeNull();
    client.clearPresenceIdentity(ROOM_CODE, client.presenceIdentity(ROOM_CODE)!);
    expect(client.presenceIdentity(ROOM_CODE)).toBeNull();
  });

  it('sends an explicit bounded body only for a confirmed tab takeover', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ snapshot: activeSnapshot() }))
      .mockResolvedValueOnce(jsonResponse({ snapshot: activeSnapshot() }));
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await client.enterPresence(ROOM_CODE);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: undefined });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has('content-type')).toBe(false);

    await client.enterPresence(ROOM_CODE, { takeover: true });
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ takeover: true }),
    });
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get('content-type')).toBe(
      'application/json',
    );
  });

  it('names an entry to the room only when the caller names it', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse({ snapshot: activeSnapshot() }));
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await client.enterPresence(ROOM_CODE);
    await client.enterPresence(ROOM_CODE, { idempotencyKey: IDEMPOTENCY_KEY });
    const keys = fetchMock.mock.calls.map((call) =>
      new Headers(call[1]?.headers).get('idempotency-key'),
    );
    expect(keys).toEqual([null, IDEMPOTENCY_KEY]);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBeUndefined();
  });

  it.each(['a new session', 'a presence entry'] as const)(
    'takes the signaling ticket that comes with %s, once',
    async (entry) => {
      const signaling = {
        ticket: `${'c'.repeat(32)}.${'D'.repeat(43)}`,
        expiresAtMs: 90_000,
        role: 'member',
        coordinatorEpoch: 1,
        presenceIncarnationId: 'presence_0000000001',
        ticketSequence: 1,
        pendingPlaybackTransition: null,
      };
      const session = entry === 'a new session' ? { session: { expiresAtMs: 1 } } : {};
      const answers = [
        { snapshot: activeSnapshot(), ...session, signaling },
        // A room that does not know the header, and a ticket this App cannot read.
        { snapshot: activeSnapshot(), ...session },
        { snapshot: activeSnapshot(), ...session, signaling: { ...signaling, role: 'host' } },
      ];
      const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(answers.shift()));
      const client = new ProRoomApiClient({ fetch: fetchMock });
      const enter = () =>
        entry === 'a new session'
          ? client.createSession({ code: ROOM_CODE })
          : client.enterPresence(ROOM_CODE);

      const entered = await enter();
      expect(client.takeEntrySignalingAccess(entered)).toEqual(signaling);
      expect(client.takeEntrySignalingAccess(entered)).toBeNull();
      expect(client.takeEntrySignalingAccess(await enter())).toBeNull();
      expect(client.takeEntrySignalingAccess(await enter())).toBeNull();
      for (const [, init] of fetchMock.mock.calls) {
        expect(new Headers(init?.headers).get(PRO_ROOM_ENTRY_TICKET_HEADER)).toBe('1');
      }
    },
  );

  it('tells the room what the entering device plays in a header the room can read', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse({ snapshot: activeSnapshot() }));
    const client = new ProRoomApiClient({ fetch: fetchMock });
    const playingCheckpoint = {
      queueItemId: '57000000-0000-4000-8000-000000000001',
      playbackRevision: 3,
      roomEpoch: 2,
      positionSeconds: 79.25,
    };
    await client.enterPresence(ROOM_CODE, { playingCheckpoint: null });
    await client.enterPresence(ROOM_CODE, { playingCheckpoint });
    const sent = fetchMock.mock.calls.map((call) =>
      parseProRoomPlayingCheckpoint(
        new Headers(call[1]?.headers).get(PRO_ROOM_PLAYING_CHECKPOINT_HEADER),
      ),
    );
    expect(sent).toEqual([null, playingCheckpoint]);
    // A room that does not know the header must still get an empty body.
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBeUndefined();
    for (const broken of ['', 'no', '{}', '[1,2,3,4]', '["a",1,2,null]', `"${'a'.repeat(300)}"`]) {
      expect(parseProRoomPlayingCheckpoint(broken)).toBeNull();
    }
  });

  it('obtains a member ticket with the pending transition', async () => {
    const ticket = `v1.${'s'.repeat(32)}.${'T'.repeat(43)}`;
    const pendingPlaybackTransition = {
      type: 'pro-playback-prepare' as const,
      transitionId: 'transition_1234567890123456789012',
      serverTimeMs: 1_000,
      deadlineAtMs: 1_000 + BARRIER_MS,
      basePlaybackRevision: 0,
      target: {
        coordinatorEpoch: 4,
        revision: 1,
        state: 'playing' as const,
        queueItemId: '12345678-1234-4123-8123-123456789abc',
        positionSeconds: 0,
        youtubeVideoId: 'dQw4w9WgXcQ',
        youtubeSubIndex: 0,
        updatedAtMs: 1_000,
      },
    };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ticket,
        expiresAtMs: 1_900_000_000_000,
        role: 'member',
        coordinatorEpoch: 4,
        presenceIncarnationId: activeSnapshot().viewer!.presenceIncarnationId,
        ticketSequence: 7,
        pendingPlaybackTransition,
      }),
    );

    await expect(client.createSignalingTicket(ROOM_CODE)).resolves.toEqual({
      ticket,
      expiresAtMs: 1_900_000_000_000,
      role: 'member',
      coordinatorEpoch: 4,
      presenceIncarnationId: activeSnapshot().viewer!.presenceIncarnationId,
      ticketSequence: 7,
      pendingPlaybackTransition,
    });
    const ticketRequest = fetchMock.mock.calls[0]?.[1];
    expect(ticketRequest?.body).toBeUndefined();
    const ticketHeaders = new Headers(ticketRequest?.headers);
    expect(ticketHeaders.has('content-type')).toBe(false);
    expect(ticketHeaders.get('x-mxqr-pro-participant-id')).toBe(
      activeSnapshot().viewer!.participantId,
    );
    expect(ticketHeaders.get('x-mxqr-pro-presence-incarnation')).toBe(
      activeSnapshot().viewer!.presenceIncarnationId,
    );

    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/signaling-tickets`,
    ]);
    expect(fetchMock.mock.calls.map((call) => call[1]?.method)).toEqual(['POST']);
  });

  // PRO snapshot schemaVersion 2 names the start kind on every PREPARE (Q4).
  // The parser builds a new object, so it must copy the field, or a later
  // reader of this pending PREPARE would never see it.
  it.each(['zero-start', 'scheduled-control'] as const)(
    'keeps the %s timingMode of the pending PREPARE in a member ticket',
    async (timingMode) => {
      const access = {
        ticket: `v1.${'s'.repeat(32)}.${'T'.repeat(43)}`,
        expiresAtMs: 1_900_000_000_000,
        role: 'member',
        coordinatorEpoch: 1,
        presenceIncarnationId: activeSnapshot().viewer!.presenceIncarnationId,
        ticketSequence: 7,
        pendingPlaybackTransition: { ...playbackPrepareWire(), timingMode },
      };
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      fetchMock.mockResolvedValueOnce(jsonResponse(access));

      await expect(client.createSignalingTicket(ROOM_CODE)).resolves.toEqual(access);
    },
  );

  it('rejects legacy coordinator tickets and tickets missing the pending-transition field', async () => {
    const ticket = `v1.${'s'.repeat(32)}.${'T'.repeat(43)}`;
    const envelope = {
      ticket,
      expiresAtMs: 1_900_000_000_000,
      role: 'member',
      coordinatorEpoch: 4,
      presenceIncarnationId: activeSnapshot().viewer!.presenceIncarnationId,
      ticketSequence: 7,
      pendingPlaybackTransition: null,
    };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...envelope, role: 'coordinator' }));
    await expect(client.createSignalingTicket(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    const missingPending = Object.fromEntries(
      Object.entries(envelope).filter(([key]) => key !== 'pendingPlaybackTransition'),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse(missingPending));
    await expect(client.createSignalingTicket(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).has('content-type')).toBe(false);
    }
  });

  it('does not downgrade signaling capability for any other ticket error', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'ROOM_SUSPENDED' }, { status: 423 }));

    await expect(client.createSignalingTicket(ROOM_CODE)).rejects.toMatchObject({
      code: 'ROOM_SUSPENDED',
      status: 423,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('submits a BOT command for any PRO room with idempotency and the active presence fence', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    const roomCode = '000002';
    const snapshot = activeSnapshot(roomCode);
    await establishPresence(client, fetchMock, snapshot);
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        summary: '인기곡 3개를 추가했어요.',
        addedCount: 3,
        playbackChanged: false,
      }),
    );

    await expect(
      client.runBotCommand({
        code: roomCode,
        prompt: '  지금 한국에서 인기 있는 곡 3개 추가해줘  ',
        requestId: IDEMPOTENCY_KEY,
      }),
    ).resolves.toEqual({
      ok: true,
      summary: '인기곡 3개를 추가했어요.',
      addedCount: 3,
      playbackChanged: false,
    });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000002/bot/commands`);
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({
        prompt: '지금 한국에서 인기 있는 곡 3개 추가해줘',
        requestId: IDEMPOTENCY_KEY,
      }),
    });
    const headers = new Headers(init.headers);
    expect(headers.get('idempotency-key')).toBe(IDEMPOTENCY_KEY);
    expect(headers.get('x-mxqr-pro-participant-id')).toBe(snapshot.viewer!.participantId);
    expect(headers.get('x-mxqr-pro-presence-incarnation')).toBe(
      snapshot.viewer!.presenceIncarnationId,
    );
  });

  it('keeps waiting for a BOT answer while the Worker may still be working', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    const answer = { ok: true, summary: 'Hello.', addedCount: 0, playbackChanged: false };
    const answerAfter = (delayMs: number) =>
      fetchMock.mockImplementationOnce(
        (_input, init) =>
          new Promise<Response>((resolve, reject) => {
            setTimeout(() => resolve(jsonResponse(answer)), delayMs);
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
              once: true,
            });
          }),
      );
    const run = () =>
      client.runBotCommand({ code: ROOM_CODE, prompt: 'hello', requestId: IDEMPOTENCY_KEY });

    answerAfter(35_500);
    const late = expect(run()).resolves.toEqual(answer);
    await vi.advanceTimersByTimeAsync(35_500);
    await late;

    answerAfter(60_000);
    const never = expect(run()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await vi.advanceTimersByTimeAsync(40_000);
    await never;
  });

  it('rejects invalid-room or malformed BOT commands before fetch', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });

    expect(() =>
      client.runBotCommand({
        code: '100001',
        prompt: 'play something',
        requestId: IDEMPOTENCY_KEY,
      }),
    ).toThrow('PRO_ROOM_API_INVALID_ROOM_CODE');
    expect(() =>
      client.runBotCommand({ code: ROOM_CODE, prompt: '   ', requestId: IDEMPOTENCY_KEY }),
    ).toThrow('PRO_ROOM_API_INVALID_BOT_PROMPT');
    expect(() =>
      client.runBotCommand({ code: ROOM_CODE, prompt: 'x', requestId: 'short' }),
    ).toThrow('PRO_ROOM_API_INVALID_IDEMPOTENCY_KEY');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed BOT command responses', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        summary: 'done',
        addedCount: -1,
        playbackChanged: false,
      }),
    );

    await expect(
      client.runBotCommand({ code: ROOM_CODE, prompt: 'next', requestId: IDEMPOTENCY_KEY }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('uses one small credentialed keepalive request without a playback observation for a presence close', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }));
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await client.closePresenceOnUnload({
      code: ROOM_CODE,
      expectedParticipantId: snapshot.viewer!.participantId,
      expectedPresenceIncarnationId: snapshot.viewer!.presenceIncarnationId,
      idempotencyKey: IDEMPOTENCY_KEY,
    });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/presence/close`);
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      keepalive: true,
    });
    const headers = new Headers(init.headers);
    expect(headers.get('content-type')).toBe('text/plain;charset=UTF-8');
    expect(headers.get('idempotency-key')).toBeNull();
    expect(headers.get('x-mxqr-pro-participant-id')).toBeNull();
    expect(headers.get('x-mxqr-pro-presence-incarnation')).toBeNull();
    // The body names only the exact presence incarnation and the receipt key.
    // `baseRevision`, `currentQueueItemId` and `playback` are no longer sent:
    // the PRO Worker never read them and has taken them as optional since
    // old-version removal train 2.
    expect(JSON.parse(String(init.body))).toEqual({
      idempotencyKey: IDEMPOTENCY_KEY,
      expectedParticipantId: snapshot.viewer!.participantId,
      expectedPresenceIncarnationId: snapshot.viewer!.presenceIncarnationId,
    });
    expect(new TextEncoder().encode(String(init.body)).byteLength).toBeLessThan(64 * 1024);
  });

  it('rejects an invalid captured participant before starting a close request', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(
      client.closePresenceOnUnload({
        code: ROOM_CODE,
        expectedParticipantId: 'not-valid',
        expectedPresenceIncarnationId: snapshot.viewer!.presenceIncarnationId,
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT_ID' });
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      client.closePresenceOnUnload({
        code: ROOM_CODE,
        expectedParticipantId: snapshot.viewer!.participantId,
        expectedPresenceIncarnationId: 'stale',
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PRESENCE_INCARNATION_ID' });
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      client.closeSessionFenced({
        code: ROOM_CODE,
        expectedParticipantId: 'not-valid',
        expectedPresenceIncarnationId: snapshot.viewer!.presenceIncarnationId,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARTICIPANT_ID' });
    await expect(
      client.closeSessionFenced({
        code: ROOM_CODE,
        expectedParticipantId: snapshot.viewer!.participantId,
        expectedPresenceIncarnationId: 'stale',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PRESENCE_INCARNATION_ID' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed or cross-room snapshots instead of admitting them to state', async () => {
    const malformed = activeSnapshot() as unknown as Record<string, unknown>;
    malformed.internalObjectKey = 'rooms/000001/private.flac';
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ snapshot: malformed }))
      .mockResolvedValueOnce(
        jsonResponse({ snapshot: { ...activeSnapshot(), roomCode: '000000' } }),
      );

    await expect(client.getSnapshot(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    // The snapshot schema permits another PRO code, so the API boundary must
    // independently reject it before the caller can replace current room state.
    await expect(client.getSnapshot(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('sends compact snapshot mutations with stable order, changed rows, and caller idempotency', async () => {
    const snapshot = activeSnapshot();
    const changed = { ...snapshot.playlist[0]!, title: 'Resolved title' };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValue(jsonResponse({ snapshot: { ...snapshot, revision: 4 } }));

    await client.updateCompactSnapshot({
      code: ROOM_CODE,
      baseRevision: snapshot.revision,
      playlistOrder: [QUEUE_ITEM_ID],
      upserts: [changed],
      currentQueueItemId: snapshot.currentQueueItemId,
      playback: snapshot.playback,
      idempotencyKey: IDEMPOTENCY_KEY,
    });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/snapshot/compact`);
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('idempotency-key')).toBe(IDEMPOTENCY_KEY);
    expect(JSON.parse(String(init.body))).toEqual({
      baseRevision: snapshot.revision,
      playlistOrder: [QUEUE_ITEM_ID],
      upserts: [changed],
      currentQueueItemId: snapshot.currentQueueItemId,
      playback: snapshot.playback,
    });
  });

  it('redacts server detail and submitted secrets from API errors', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          error: 'PIN_INVALID',
          message: 'PIN 12345678 and private claim leaked by upstream',
          claimToken: CLAIM_TOKEN,
        },
        { status: 401, headers: { 'retry-after': '12' } },
      ),
    );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    const error = await client
      .createSession({ code: ROOM_CODE, pin: '12345678' })
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ProRoomApiError);
    expect(error).toMatchObject({ code: 'PIN_INVALID', status: 401, retryAfterSeconds: 12 });
    expect(String(error)).toBe('ProRoomApiError: PRO_ROOM_API_PIN_INVALID');
    expect(JSON.stringify(error)).not.toContain('12345678');
    expect(JSON.stringify(error)).not.toContain(CLAIM_TOKEN);
    expect(JSON.stringify(error)).not.toContain('private claim');
  });

  it('accepts the exact one-hour retry boundary', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(
          { error: 'RATE_LIMITED' },
          { status: 429, headers: { 'retry-after': '3600' } },
        ),
      );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    const error = await client
      .createSession({ code: ROOM_CODE, pin: '12345678' })
      .catch((reason: unknown) => reason);

    expect(error).toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: 3_600,
    });
  });

  it('drops an out-of-contract retry delay instead of forwarding it to chat', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(
          { error: 'RATE_LIMITED' },
          { status: 429, headers: { 'retry-after': '3601' } },
        ),
      );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    const error = await client
      .createSession({ code: ROOM_CODE, pin: '12345678' })
      .catch((reason: unknown) => reason);

    expect(error).toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: null,
    });
  });

  it('allows a canonical YouTube sub-index with an optional video-ID assertion', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock, snapshot);
    fetchMock.mockResolvedValue(
      jsonResponse({
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'unchanged',
        playback: snapshot.playback,
        serverTimeMs: snapshot.playback.updatedAtMs,
      }),
    );

    await client.executePlaybackCommand({
      code: ROOM_CODE,
      command: {
        type: 'select',
        baseRevision: snapshot.playback.revision,
        queueItemId: QUEUE_ITEM_ID,
        youtubeSubIndex: 0,
      },
      idempotencyKey: IDEMPOTENCY_KEY,
    });

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      type: 'select',
      baseRevision: snapshot.playback.revision,
      queueItemId: QUEUE_ITEM_ID,
      youtubeSubIndex: 0,
    });
    expect(() =>
      client.executePlaybackCommand({
        code: ROOM_CODE,
        command: {
          type: 'select',
          baseRevision: snapshot.playback.revision,
          queueItemId: QUEUE_ITEM_ID,
          youtubeVideoId: 'dQw4w9WgXcQ',
        },
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).toThrow('PRO_ROOM_API_INVALID_YOUTUBE_IDENTITY');
  });

  it('sends a position past seven days, as a live that has run for months needs', async () => {
    const snapshot = activeSnapshot();
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock, snapshot);
    const positionSeconds = 90 * 24 * 60 * 60;
    const answer = {
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      status: 'unchanged',
      playback: { ...snapshot.playback, positionSeconds },
      serverTimeMs: snapshot.playback.updatedAtMs,
    };
    fetchMock.mockResolvedValue(jsonResponse(answer));

    await expect(
      client.executePlaybackCommand({
        code: ROOM_CODE,
        command: { type: 'seek', baseRevision: snapshot.playback.revision, positionSeconds },
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).resolves.toMatchObject(answer);
  });

  it.each(['zero-start', 'scheduled-control'] as const)(
    'keeps the %s timingMode of the PREPARE in a playback command answer',
    async (timingMode) => {
      const snapshot = activeSnapshot();
      const answer = {
        schemaVersion: 1,
        roomCode: ROOM_CODE,
        status: 'preparing',
        transition: { ...playbackPrepareWire(), timingMode },
        playback: snapshot.playback,
        serverTimeMs: 1_800_000_001_000,
      };
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock, snapshot);
      fetchMock.mockResolvedValueOnce(jsonResponse(answer));

      await expect(
        client.executePlaybackCommand({
          code: ROOM_CODE,
          command: { type: 'play', baseRevision: snapshot.playback.revision },
          idempotencyKey: IDEMPOTENCY_KEY,
        }),
      ).resolves.toEqual(answer);
    },
  );

  // A start kind this App does not know is read as scheduled-control, never
  // as a reason to drop the event (Q4): the kind only grants learned lead.
  it('reads any other timingMode on a PREPARE or COMMIT as scheduled-control', () => {
    const prepare = playbackPrepareWire();
    const commit = {
      type: 'pro-playback-commit' as const,
      transitionId: prepare.transitionId,
      serverTimeMs: prepare.serverTimeMs,
      // The zero-start lead of a PRO Worker before PRO snapshot schemaVersion
      // 2, one below the COMMIT lead.
      executeAtMs: prepare.serverTimeMs + COMMIT_LEAD_MS - 1,
      playback: prepare.target,
    };
    for (const timingMode of ['learned-start', 'Zero-Start', '', 0, null, {}]) {
      expect(parseProRoomPlaybackPrepareEvent({ ...prepare, timingMode })).toEqual({
        ...prepare,
        timingMode: 'scheduled-control',
      });
      expect(parseProRoomPlaybackCommitEvent({ ...commit, timingMode })).toEqual({
        ...commit,
        timingMode: 'scheduled-control',
      });
    }
    // Without the field the events parse exactly as before.
    expect(parseProRoomPlaybackPrepareEvent(prepare)).toStrictEqual(prepare);
    expect(parseProRoomPlaybackCommitEvent(commit)).toStrictEqual(commit);
  });
});

describe('PRO room administrator API', () => {
  it.each(['update', 'revoke'] as const)(
    'accepts the complete maximum-sized administrator directory after %s',
    async (operation) => {
      const directory = administratorDirectory();
      directory.administrators = [
        directory.administrators[0]!,
        ...Array.from({ length: PRO_ROOM_MAX_ADMINISTRATOR_ITEMS - 1 }, (_, index) => ({
          ...directory.administrators[1]!,
          memberId: `member_${String(index).padStart(121, '0')}`,
          memberDisplayNumber: (index % 100) + 1,
          displayName: '漢'.repeat(64),
          onlineDeviceCount: 0,
        })),
      ];
      const bytes = new TextEncoder().encode(JSON.stringify(directory)).byteLength;
      expect(bytes).toBeGreaterThan(8 * 1024);
      expect(bytes).toBeLessThan(128 * 1024);
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      fetchMock.mockResolvedValueOnce(jsonResponse(directory));
      const result =
        operation === 'update'
          ? client.updateAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID, DELEGATED_PERMISSIONS)
          : client.revokeAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID);
      await expect(result).resolves.toEqual(directory);
    },
  );

  it('rejects a directory beyond its independent administrator count budget', async () => {
    const directory = administratorDirectory();
    directory.administrators = [
      directory.administrators[0]!,
      ...Array.from({ length: PRO_ROOM_MAX_ADMINISTRATOR_ITEMS }, (_, index) => ({
        ...directory.administrators[1]!,
        memberId: `member_${String(index).padStart(10, '0')}`,
        memberDisplayNumber: (index % 100) + 1,
      })),
    ];
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse(directory));
    await expect(
      client.updateAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID, DELEGATED_PERMISSIONS),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it.each(['update', 'revoke'] as const)(
    'bounds an endless administrator %s response even if cancellation never settles',
    async (operation) => {
      const cancel = vi.fn(() => new Promise<void>(() => undefined));
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      fetchMock.mockResolvedValueOnce(
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              controller.enqueue(new Uint8Array(16 * 1024));
            },
            cancel,
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
      );
      const result =
        operation === 'update'
          ? client.updateAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID, DELEGATED_PERMISSIONS)
          : client.revokeAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID);
      await expect(result).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE', status: 200 });
      expect(cancel).toHaveBeenCalledOnce();
    },
  );

  it('mutates the room-scoped administrator directory with the active presence lease', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);

    fetchMock.mockResolvedValueOnce(jsonResponse(administratorDirectory()));
    await expect(
      client.updateAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID, DELEGATED_PERMISSIONS),
    ).resolves.toEqual(administratorDirectory());
    let { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/administrators/${DELEGATED_MEMBER_ID}`,
    );
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ permissions: DELEGATED_PERMISSIONS });
    const headers = new Headers(init.headers);
    expect(headers.get('x-mxqr-pro-participant-id')).toBe('participant_00001');
    expect(headers.get('x-mxqr-pro-presence-incarnation')).toBe('presence_0000000001');

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(administratorDirectory()));
    await expect(client.revokeAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID)).resolves.toEqual(
      administratorDirectory(),
    );
    ({ url, init } = requestParts(fetchMock));
    expect(url.pathname).toBe(
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/administrators/${DELEGATED_MEMBER_ID}`,
    );
    expect(init.method).toBe('DELETE');

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ snapshot: { ...activeSnapshot(), revision: 4 } }),
    );
    await expect(client.kickPresence(ROOM_CODE, 'participant_0000000002')).resolves.toMatchObject({
      roomCode: ROOM_CODE,
      revision: 4,
    });
    ({ url, init } = requestParts(fetchMock));
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/presence/kick-device`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      targetParticipantId: 'participant_0000000002',
    });

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ snapshot: { ...activeSnapshot(), revision: 4 } }),
    );
    await expect(client.kickMember(ROOM_CODE, DELEGATED_MEMBER_ID)).resolves.toMatchObject({
      roomCode: ROOM_CODE,
      revision: 4,
    });
    ({ url, init } = requestParts(fetchMock));
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/presence/kick`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ targetMemberId: DELEGATED_MEMBER_ID });
  });

  it('sends an explicit playback denial for a delegated administrator', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);

    const updatedDirectory = administratorDirectory();
    updatedDirectory.administrators[1] = {
      ...updatedDirectory.administrators[1]!,
      permissions: {
        ...DELEGATED_PERMISSIONS,
        'playback.control': false,
      },
      inheritedPermissions: [],
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(updatedDirectory));

    await expect(
      client.updateAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID, {
        ...DELEGATED_PERMISSIONS,
        'playback.control': false,
      }),
    ).resolves.toEqual(updatedDirectory);
    const { init } = requestParts(fetchMock);
    expect(JSON.parse(String(init.body))).toEqual({
      permissions: {
        ...DELEGATED_PERMISSIONS,
        'playback.control': false,
      },
    });
  });

  it('rejects a malformed administrator directory instead of trusting partial authority', async () => {
    const malformed = administratorDirectory();
    malformed.administrators.splice(0, 1);
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse(malformed));

    await expect(client.revokeAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('PRO snapshot schemaVersion 2 answers', () => {
  // Every PRO Worker since the one that first sent snapshot schemaVersion 2
  // sends only that wire, and its administrator directory without the
  // authority marker. The App refuses a schemaVersion 1 answer (Phase 5.5).
  const replies = [
    {
      reply: 'GET /snapshot',
      fields: activeFields,
      answer: (snapshot: unknown) => ({ snapshot }),
      call: (client: ProRoomApiClient) => client.getSnapshot(ROOM_CODE),
      result: (snapshot: unknown) => snapshot,
    },
    {
      reply: 'session',
      fields: activeFields,
      answer: (snapshot: unknown) => ({ snapshot, session: { expiresAtMs: 1_900_000_000_000 } }),
      call: (client: ProRoomApiClient) =>
        client.createSession({ code: ROOM_CODE, pin: '12345678', requestId: IDEMPOTENCY_KEY }),
      result: (snapshot: unknown) => snapshot,
    },
    {
      reply: 'account detach',
      fields: detachedFields,
      answer: (snapshot: unknown) => ({ ok: true, detached: true, snapshot }),
      call: (client: ProRoomApiClient) => client.detachCurrentAccount(ROOM_CODE),
      result: (snapshot: unknown) => ({ ok: true, detached: true, snapshot }),
    },
    {
      reply: 'full heartbeat',
      fields: activeFields,
      answer: (snapshot: unknown) => ({ snapshot, systemAudio: idleProSystemAudio(3) }),
      call: (client: ProRoomApiClient) => client.heartbeat(ROOM_CODE),
      result: (snapshot: unknown) => ({ snapshot, systemAudio: idleProSystemAudio(3) }),
    },
  ];
  it.each(replies)(
    'reads the schemaVersion 2 snapshot of a $reply answer into the memory shape',
    async ({ fields, answer, call, result }) => {
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      fetchMock.mockResolvedValueOnce(jsonResponse(answer(proSnapshotV2(fields()))));

      await expect(call(client)).resolves.toEqual(result(proSnapshotV2(fields())));
    },
  );

  it.each(replies)(
    'rejects the schemaVersion 1 snapshot of a $reply answer',
    async ({ fields, answer, call }) => {
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      fetchMock.mockResolvedValueOnce(jsonResponse(answer(proSnapshotV1(fields()))));

      await expect(call(client)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    },
  );

  it.each(['update', 'revoke'] as const)(
    'reads only the administrator directory without the authority marker after %s',
    async (operation) => {
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await establishPresence(client, fetchMock);
      const mutate = () =>
        operation === 'update'
          ? client.updateAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID, DELEGATED_PERMISSIONS)
          : client.revokeAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID);

      fetchMock.mockResolvedValueOnce(
        jsonResponse(proAdministratorDirectoryV2(administratorRows())),
      );
      await expect(mutate()).resolves.toEqual(proAdministratorDirectoryV2(administratorRows()));

      fetchMock.mockResolvedValueOnce(
        jsonResponse(proAdministratorDirectoryV1(administratorRows())),
      );
      await expect(mutate()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    },
  );

  it('rejects an administrator directory with any authority marker or other key', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    for (const answer of [
      { authorityVersion: 1, administrators: administratorRows() },
      { authorityVersion: 2, administrators: administratorRows() },
      { authorityVersion: '1', administrators: administratorRows() },
      { authorityVersion: null, administrators: administratorRows() },
      { administrators: administratorRows(), schemaVersion: 2 },
      { authorityVersion: 1 },
    ]) {
      fetchMock.mockResolvedValueOnce(jsonResponse(answer));
      await expect(
        client.updateAdministrator(ROOM_CODE, DELEGATED_MEMBER_ID, DELEGATED_PERMISSIONS),
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  });
});

describe('PRO room settings-sync API', () => {
  const effects = {
    reverb: {
      mixPercent: 40,
      decaySeconds: 1,
      preDelaySeconds: 0.02,
      lowCutPercent: 0,
      highCutPercent: 0,
    },
    equalizer: { bandsDb: [0, -2, 0, 4, 6] as [number, number, number, number, number] },
    virtualBass: { strengthPercent: 60 },
    virtualSurround: { widthPercent: 120 },
    virtualTreble: { enabled: true },
  };
  it('reads and atomically updates the settings-sync volume plus DSP resource', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    const settings = {
      schemaVersion: 1 as const,
      view: 'settings-sync' as const,
      roomCode: ROOM_CODE,
      revision: 4,
      updatedAtMs: 1_800_000_000_001,
      masterVolume: 0.45,
      effects,
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(settings))
      .mockResolvedValueOnce(jsonResponse({ ...settings, revision: 5, masterVolume: 0.7 }));

    await expect(client.getSettingsSync(ROOM_CODE)).resolves.toEqual(settings);
    await expect(
      client.updateSettingsSync({
        code: ROOM_CODE,
        coordinatorEpoch: 1,
        baseRevision: 4,
        masterVolume: 0.7,
        effects,
      }),
    ).resolves.toEqual({ ...settings, revision: 5, masterVolume: 0.7 });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      coordinatorEpoch: 1,
      baseRevision: 4,
      masterVolume: 0.7,
      effects,
    });
  });

  it('rejects invalid settings-sync volume and surfaces its CAS conflict', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);

    expect(() =>
      client.updateSettingsSync({
        code: ROOM_CODE,
        coordinatorEpoch: 1,
        baseRevision: 1,
        masterVolume: 2,
        effects,
      }),
    ).toThrow('PRO_ROOM_API_INVALID_VOLUME');
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: 'SETTINGS_SYNC_REVISION_CONFLICT' }, { status: 409 }),
    );
    await expect(
      client.updateSettingsSync({
        code: ROOM_CODE,
        coordinatorEpoch: 1,
        baseRevision: 1,
        masterVolume: 0.5,
        effects,
      }),
    ).rejects.toMatchObject({ code: 'SETTINGS_SYNC_REVISION_CONFLICT', status: 409 });
  });
});

describe('PRO room queue mode API', () => {
  const firstQueueItemId = '11111111-1111-4111-8111-111111111111';
  const secondQueueItemId = '22222222-2222-4222-8222-222222222222';
  const projection = {
    schemaVersion: 1 as const,
    view: 'queue-mode' as const,
    roomCode: ROOM_CODE,
    revision: 4,
    playlistRevision: 7,
    updatedAtMs: 1_800_000_000_000,
    repeatMode: 1 as const,
    shuffleEnabled: true,
    shuffleOrder: [secondQueueItemId, firstQueueItemId],
  };

  it('reads and coordinator-updates the dedicated persistent resource', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(projection))
      .mockResolvedValueOnce(jsonResponse({ ...projection, revision: 5 }));

    await expect(client.getQueueMode(ROOM_CODE)).resolves.toEqual(projection);
    await expect(
      client.updateQueueMode({
        code: ROOM_CODE,
        coordinatorEpoch: 2,
        baseRevision: 4,
        playlistRevision: 7,
        repeatMode: 1,
        shuffleEnabled: true,
        shuffleOrder: [secondQueueItemId, firstQueueItemId],
      }),
    ).resolves.toEqual({ ...projection, revision: 5 });

    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/queue-mode`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/queue-mode`,
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      coordinatorEpoch: 2,
      baseRevision: 4,
      playlistRevision: 7,
      repeatMode: 1,
      shuffleEnabled: true,
      shuffleOrder: [secondQueueItemId, firstQueueItemId],
    });
  });

  it('rejects malformed local input and non-canonical server order', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);

    expect(() =>
      client.updateQueueMode({
        code: ROOM_CODE,
        coordinatorEpoch: 2,
        baseRevision: 4,
        playlistRevision: -1,
        repeatMode: 0,
        shuffleEnabled: false,
        shuffleOrder: [],
      }),
    ).toThrow('PRO_ROOM_API_INVALID_PLAYLIST_REVISION');
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ ...projection, shuffleOrder: [firstQueueItemId, firstQueueItemId] }),
    );
    await expect(client.getQueueMode(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('PRO room system-audio lease API', () => {
  const leaseId = 'L'.repeat(43);
  const publication: ProRoomSystemAudioPublication = {
    publicationId: 'publication_00001',
    sessionId: 'realtime_session_01',
    track: { trackName: 'audio-stereo', mid: '0' },
  };
  const idle = {
    generation: 0,
    status: 'idle' as const,
    ownerParticipantId: null,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  };
  const preparing = {
    generation: 1,
    status: 'preparing' as const,
    ownerParticipantId: activeSnapshot().viewer!.participantId,
    claimExpiresAt: 1_900_000_045_000,
    liveExpiresAt: null,
    publication: null,
  };
  const live = {
    generation: 1,
    status: 'live' as const,
    ownerParticipantId: activeSnapshot().viewer!.participantId,
    claimExpiresAt: null,
    liveExpiresAt: 1_900_007_200_000,
    publication,
  };

  it('uses the dedicated authenticated resource and keeps the lease credential out of public state', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ systemAudio: idle }))
      .mockResolvedValueOnce(jsonResponse({ systemAudio: preparing, leaseId }))
      .mockResolvedValueOnce(jsonResponse({ systemAudio: live }))
      .mockResolvedValueOnce(jsonResponse({ systemAudio: live }))
      .mockResolvedValueOnce(jsonResponse({ systemAudio: { ...idle, generation: 2 } }));

    await expect(client.getSystemAudioState(ROOM_CODE)).resolves.toEqual(idle);
    await expect(client.acquireSystemAudioLease(ROOM_CODE)).resolves.toEqual({
      systemAudio: preparing,
      leaseId,
    });
    await expect(
      client.commitSystemAudioPublication({ code: ROOM_CODE, generation: 1, leaseId, publication }),
    ).resolves.toEqual(live);
    await expect(
      client.heartbeatSystemAudioLease({ code: ROOM_CODE, generation: 1, leaseId }),
    ).resolves.toEqual(live);
    await expect(
      client.releaseSystemAudioLease({ code: ROOM_CODE, generation: 1, leaseId }),
    ).resolves.toEqual({ ...idle, generation: 2 });

    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/system-audio`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/system-audio/acquire`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/system-audio/commit`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/system-audio/heartbeat`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/system-audio/release`,
    ]);
    for (const call of fetchMock.mock.calls) {
      const headers = new Headers(call[1]?.headers);
      expect(headers.get('x-mxqr-pro-participant-id')).toBe(activeSnapshot().viewer!.participantId);
      expect(headers.get('x-mxqr-pro-presence-incarnation')).toBe(
        activeSnapshot().viewer!.presenceIncarnationId,
      );
    }
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({});
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      generation: 1,
      leaseId,
      publication,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      generation: 1,
      leaseId,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body))).toEqual({
      generation: 1,
      leaseId,
    });
  });

  // A live LAN-direct has no media deadline: every PRO Worker since PRO
  // snapshot schemaVersion 2 sends liveExpiresAt null there, the only value
  // this App reads. The numeric compatibility value of earlier PRO Workers
  // fails the state resource and the lease answers (PLE-04).
  it('reads a live LAN-direct from the state resource and lease answers only with liveExpiresAt null', async () => {
    const direct = {
      publicationId: 'publication_00001',
      transport: 'lan-direct',
      protocolVersion: 2,
    } as const;
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    const answers = [
      () => client.getSystemAudioState(ROOM_CODE),
      () =>
        client.commitSystemAudioPublication({
          code: ROOM_CODE,
          generation: 1,
          leaseId,
          publication: direct,
        }),
      () => client.heartbeatSystemAudioLease({ code: ROOM_CODE, generation: 1, leaseId }),
    ];

    const read = { ...live, liveExpiresAt: null, publication: direct };
    fetchMock.mockImplementation(async () => jsonResponse({ systemAudio: read }));
    for (const answer of answers) await expect(answer()).resolves.toEqual(read);

    const numeric = { ...read, liveExpiresAt: 1_900_007_200_000 };
    fetchMock.mockImplementation(async () => jsonResponse({ systemAudio: numeric }));
    for (const answer of answers) {
      await expect(answer()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  });

  it('rejects malformed credentials and any leaked private field before accepting state', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);

    expect(() =>
      client.heartbeatSystemAudioLease({ code: ROOM_CODE, generation: 1, leaseId: 'short' }),
    ).toThrow('PRO_ROOM_API_INVALID_SYSTEM_AUDIO_LEASE');
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ systemAudio: { ...preparing, leaseId: 'must-not-be-public' } }),
    );
    await expect(client.getSystemAudioState(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ systemAudio: preparing, leaseId: 'not-a-32-byte-base64url-secret' }),
    );
    await expect(client.acquireSystemAudioLease(ROOM_CODE)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('PRO room private media API', () => {
  it.each([
    ['IPv6 loopback', 'http://[::1]:8789'],
    ['127/8 loopback', 'http://127.23.45.67:8789'],
    ['localhost subdomain', 'http://worker.localhost:8789'],
    ['IPv4-mapped IPv6 loopback', 'http://[::ffff:127.0.0.1]:8789'],
  ])('accepts same-origin HTTP upload and download URLs for %s', async (_label, endpoint) => {
    const asset = {
      kind: 'pro-r2' as const,
      assetId: ASSET_ID,
      version: 1,
      byteLength: 1024,
      mime: 'audio/flac',
      sha256: 'a'.repeat(64),
    };
    const uploadUrl = new URL('/local-upload', endpoint).href;
    const downloadUrl = new URL('/local-download', endpoint).href;
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ endpoint, fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          reservation: {
            assetId: ASSET_ID,
            version: 1,
            byteLength: 1024,
            expiresAtMs: 1_900_000_000_000,
            upload: { method: 'PUT', url: uploadUrl, headers: {} },
          },
          quota: quota(1024),
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          asset,
          download: { url: downloadUrl, expiresAtMs: 1_900_000_000_000 },
        }),
      );

    await expect(
      client.createMediaReservation({
        code: ROOM_CODE,
        byteLength: 1024,
        name: 'track.flac',
        mime: 'audio/flac',
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).resolves.toMatchObject({ upload: { url: uploadUrl } });
    await expect(client.getMediaDownload(ROOM_CODE, ASSET_ID)).resolves.toMatchObject({
      url: downloadUrl,
    });
  });

  it('rejects same-origin blob upload and download URLs from a loopback endpoint', async () => {
    const endpoint = 'http://127.0.0.1:8789';
    const blobUrl = `blob:${endpoint}/local-media`;
    const asset = {
      kind: 'pro-r2' as const,
      assetId: ASSET_ID,
      version: 1,
      byteLength: 1024,
      mime: 'audio/flac',
      sha256: 'a'.repeat(64),
    };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ endpoint, fetch: fetchMock });
    await establishPresence(client, fetchMock);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        reservation: {
          assetId: ASSET_ID,
          version: 1,
          byteLength: 1024,
          expiresAtMs: 1_900_000_000_000,
          upload: { method: 'PUT', url: blobUrl, headers: {} },
        },
        quota: quota(1024),
      }),
    );
    await expect(
      client.createMediaReservation({
        code: ROOM_CODE,
        byteLength: 1024,
        name: 'track.flac',
        mime: 'audio/flac',
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        asset,
        download: { url: blobUrl, expiresAtMs: 1_900_000_000_000 },
      }),
    );
    await expect(client.getMediaDownload(ROOM_CODE, ASSET_ID)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects unsigned same-origin media URLs from a production API endpoint', async () => {
    const unsignedUrl = new URL('/api/admin/private-media', PRO_ROOM_PRODUCTION_ENDPOINT).href;
    const asset = {
      kind: 'pro-r2' as const,
      assetId: ASSET_ID,
      version: 1,
      byteLength: 1024,
      mime: 'audio/flac',
      sha256: 'a'.repeat(64),
    };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({
      endpoint: PRO_ROOM_PRODUCTION_ENDPOINT,
      fetch: fetchMock,
    });
    await establishPresence(client, fetchMock);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        reservation: {
          assetId: ASSET_ID,
          version: 1,
          byteLength: 1024,
          expiresAtMs: 1_900_000_000_000,
          upload: { method: 'PUT', url: unsignedUrl, headers: {} },
        },
        quota: quota(1024),
      }),
    );
    await expect(
      client.createMediaReservation({
        code: ROOM_CODE,
        byteLength: 1024,
        name: 'track.flac',
        mime: 'audio/flac',
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        asset,
        download: { url: unsignedUrl, expiresAtMs: 1_900_000_000_000 },
      }),
    );
    await expect(client.getMediaDownload(ROOM_CODE, ASSET_ID)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('accepts only a bounded reservation and exact R2 presigned upload URL', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValue(
      jsonResponse({
        reservation: {
          assetId: ASSET_ID,
          version: 1,
          byteLength: 1024,
          expiresAtMs: 1_900_000_000_000,
          upload: {
            method: 'PUT',
            url: presignedUrl(),
            headers: { 'Content-Type': 'audio/flac' },
          },
        },
        quota: quota(1024),
      }),
    );

    await expect(
      client.createMediaReservation({
        code: ROOM_CODE,
        byteLength: 1024,
        name: ' Live.flac ',
        mime: 'audio/flac',
        sha256: 'a'.repeat(64),
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).resolves.toMatchObject({
      assetId: ASSET_ID,
      upload: { method: 'PUT', headers: { 'content-type': 'audio/flac' } },
    });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/media/reservations`);
    expect(new Headers(init.headers).get('idempotency-key')).toBe(IDEMPOTENCY_KEY);
    expect(JSON.parse(String(init.body))).toMatchObject({
      byteLength: 1024,
      name: 'Live.flac',
      mime: 'audio/flac',
    });
  });

  it.each([
    'javascript:alert(1)',
    'http://01353882e4eea3a5acaa0c45e8336af4.r2.cloudflarestorage.com/object',
    'https://evil.example/object?X-Amz-Algorithm=AWS4-HMAC-SHA256',
  ])('rejects an untrusted returned upload URL: %s', async (uploadUrl) => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValue(
      jsonResponse({
        reservation: {
          assetId: ASSET_ID,
          version: 1,
          byteLength: 1024,
          expiresAtMs: 1_900_000_000_000,
          upload: { method: 'PUT', url: uploadUrl, headers: {} },
        },
        quota: quota(1024),
      }),
    );

    await expect(
      client.createMediaReservation({
        code: ROOM_CODE,
        byteLength: 1024,
        name: 'track.flac',
        mime: 'audio/flac',
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('attaches upload duration and returns a validation rejection without a bodyless retry', async () => {
    const asset = {
      kind: 'pro-r2',
      assetId: ASSET_ID,
      version: 1,
      byteLength: 1024,
      mime: 'audio/flac',
    };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'INVALID_REQUEST' }, { status: 400 }))
      .mockResolvedValueOnce(jsonResponse({ asset, quota: quota() }));
    // Every PRO Worker the recovery floor allows accepts the duration, so the
    // completion is never resent without it.
    await expect(
      client.completeMedia({
        code: ROOM_CODE,
        assetId: ASSET_ID,
        idempotencyKey: IDEMPOTENCY_KEY,
        durationSeconds: 123.45,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST', status: 400 });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      durationSeconds: 123.45,
    });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('idempotency-key')).toBe(
      IDEMPOTENCY_KEY,
    );
  });

  it.each([
    [403, 'PERMISSION_DENIED'],
    [409, 'CONFLICT'],
    [500, 'INTERNAL_ERROR'],
    [400, 'OTHER_ERROR'],
  ])('does not strip duration on unrelated completion rejection %s/%s', async (status, error) => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValue(jsonResponse({ error }, { status }));
    await expect(
      client.completeMedia({
        code: ROOM_CODE,
        assetId: ASSET_ID,
        idempotencyKey: IDEMPOTENCY_KEY,
        durationSeconds: 10,
      }),
    ).rejects.toMatchObject({ status, code: error });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([0, -1, NaN, Infinity, 604801])(
    'rejects invalid upload duration %s before a request',
    async (durationSeconds) => {
      const fetchMock = vi.fn<typeof fetch>();
      const client = new ProRoomApiClient({ fetch: fetchMock });
      await expect(
        client.completeMedia({
          code: ROOM_CODE,
          assetId: ASSET_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          durationSeconds,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('reports decoded duration with exact asset identity and an abortable request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    const controller = new AbortController();
    await expect(
      client.reportMediaDuration(
        {
          code: ROOM_CODE,
          assetId: ASSET_ID,
          assetVersion: 2,
          byteLength: 1024,
          durationSeconds: 90.25,
        },
        controller.signal,
      ),
    ).resolves.toBeUndefined();
    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/${ROOM_CODE}/media/${ASSET_ID}/duration`,
    );
    expect(JSON.parse(String(init.body))).toEqual({
      assetVersion: 2,
      byteLength: 1024,
      durationSeconds: 90.25,
    });
    expect(new Headers(init.headers).get('idempotency-key')).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    { assetVersion: 0 },
    { assetVersion: 1.5 },
    { byteLength: 0 },
    { byteLength: PRO_ROOM_MAX_ASSET_BYTES + 1 },
    { durationSeconds: Infinity },
    { durationSeconds: 0 },
    { durationSeconds: 604801 },
  ])('rejects invalid duration backfill before issuing a request: %j', async (invalid) => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await expect(
      client.reportMediaDuration({
        code: ROOM_CODE,
        assetId: ASSET_ID,
        assetVersion: 1,
        byteLength: 1024,
        durationSeconds: 5,
        ...invalid,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exposes a 404 from the duration route without retry or presence recovery', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'NOT_FOUND' }, { status: 404 }));
    await expect(
      client.reportMediaDuration({
        code: ROOM_CODE,
        assetId: ASSET_ID,
        assetVersion: 1,
        byteLength: 1024,
        durationSeconds: 5,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('strictly parses complete, download, and delete media envelopes', async () => {
    const asset = {
      kind: 'pro-r2' as const,
      assetId: ASSET_ID,
      version: 1,
      byteLength: 1024,
      mime: 'audio/flac',
      sha256: 'a'.repeat(64),
    };
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ asset, quota: quota() }))
      .mockResolvedValueOnce(
        jsonResponse({
          asset,
          download: { url: presignedUrl(), expiresAtMs: 1_900_000_000_000 },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true, assetId: ASSET_ID, quota: quota() }));
    await expect(
      client.completeMedia({ code: ROOM_CODE, assetId: ASSET_ID, idempotencyKey: IDEMPOTENCY_KEY }),
    ).resolves.toEqual({ asset, quota: quota() });
    await expect(client.getMediaDownload(ROOM_CODE, ASSET_ID)).resolves.toEqual({
      asset,
      url: presignedUrl(),
      expiresAtMs: 1_900_000_000_000,
    });
    await expect(
      client.deleteMedia({ code: ROOM_CODE, assetId: ASSET_ID, idempotencyKey: IDEMPOTENCY_KEY }),
    ).resolves.toEqual({ assetId: ASSET_ID, quota: quota() });

    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/media/${ASSET_ID}/complete`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/media/${ASSET_ID}/download`,
      `${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/media/${ASSET_ID}`,
    ]);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('idempotency-key')).toBe(
      IDEMPOTENCY_KEY,
    );
    expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get('idempotency-key')).toBe(
      IDEMPOTENCY_KEY,
    );
  });
});

describe('PRO room playlists', () => {
  const SLOTS = {
    activeSlot: 0,
    slots: [
      { count: 1, bytes: null },
      { count: 2, bytes: 4096 },
      { count: 0, bytes: null },
    ],
  };

  it('requires the playlist summary and round-trips it', () => {
    // Every PRO Worker since release W sends it with every snapshot.
    const { playlistSlots: _omitted, ...withoutSummary } = activeSnapshot();
    expect(parseProRoomSnapshot(withoutSummary)).toBeNull();

    const parsed = parseProRoomSnapshot({ ...activeSnapshot(), playlistSlots: SLOTS });
    expect(parsed?.playlistSlots).toEqual(SLOTS);
    expect(parseProRoomSnapshot(parsed)).toEqual(parsed);
  });

  it.each([
    ['too few slots', { activeSlot: 0, slots: SLOTS.slots.slice(0, 2) }],
    ['too many slots', { activeSlot: 0, slots: [...SLOTS.slots, { count: 0, bytes: null }] }],
    ['an unknown key', { ...SLOTS, names: [] }],
    [
      'an unknown slot key',
      { activeSlot: 0, slots: [{ count: 1, bytes: null, name: 'x' }, ...SLOTS.slots.slice(1)] },
    ],
    ['an active count unlike the playlist', { ...SLOTS, activeSlot: 1 }],
    ['zero bytes', { activeSlot: 0, slots: [{ count: 1, bytes: 0 }, ...SLOTS.slots.slice(1)] }],
    ['an out-of-range active slot', { ...SLOTS, activeSlot: 3 }],
    [
      'a fractional count',
      { activeSlot: 0, slots: [{ count: 1.5, bytes: null }, ...SLOTS.slots.slice(1)] },
    ],
    [
      'an oversized count',
      { activeSlot: 0, slots: [SLOTS.slots[0], { count: 1001, bytes: null }, SLOTS.slots[2]] },
    ],
  ])('rejects a playlist summary with %s', (_label, playlistSlots) => {
    expect(parseProRoomSnapshot({ ...activeSnapshot(), playlistSlots })).toBeNull();
  });

  it('reads playlist summaries without an opt-in header on any request', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        jsonResponse({ snapshot: { ...activeSnapshot(), playlistSlots: SLOTS } }),
      );
    const client = new ProRoomApiClient({ fetch: fetchMock });

    await expect(client.enterPresence(ROOM_CODE)).resolves.toMatchObject({ playlistSlots: SLOTS });
    await client.getSnapshot(ROOM_CODE);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) expectNoOptInHeaders(init);
  });

  it('sends a playlist switch with the room revision and caller idempotency', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValue(
      jsonResponse({
        snapshot: {
          ...activeSnapshot(),
          revision: 4,
          playlistSlots: {
            ...SLOTS,
            activeSlot: 2,
            slots: [SLOTS.slots[0], SLOTS.slots[1], { count: 1, bytes: null }],
          },
        },
      }),
    );

    const snapshot = await client.switchPlaylist({
      code: ROOM_CODE,
      baseRevision: 3,
      slot: 2,
      idempotencyKey: IDEMPOTENCY_KEY,
    });

    expect(snapshot.playlistSlots?.activeSlot).toBe(2);
    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/playlists/switch`);
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('idempotency-key')).toBe(IDEMPOTENCY_KEY);
    expect(headers.get('x-mxqr-pro-participant-id')).toBe('participant_00001');
    expect(JSON.parse(String(init.body))).toEqual({ baseRevision: 3, slot: 2 });
  });

  it('sends a track transfer with exact fields', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    await establishPresence(client, fetchMock);
    fetchMock.mockResolvedValue(
      jsonResponse({ snapshot: { ...activeSnapshot(), revision: 4, playlistSlots: SLOTS } }),
    );

    await client.transferPlaylistTracks({
      code: ROOM_CODE,
      baseRevision: 3,
      queueItemIds: [QUEUE_ITEM_ID],
      targetSlots: [1, 2],
      mode: 'move',
      idempotencyKey: IDEMPOTENCY_KEY,
    });

    const { url, init } = requestParts(fetchMock);
    expect(url.pathname).toBe(`${PRO_ROOM_PRODUCTION_PATH}/v1/rooms/000001/playlists/transfer`);
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('idempotency-key')).toBe(IDEMPOTENCY_KEY);
    expect(JSON.parse(String(init.body))).toEqual({
      baseRevision: 3,
      queueItemIds: [QUEUE_ITEM_ID],
      targetSlots: [1, 2],
      mode: 'move',
    });
  });

  it('rejects malformed playlist requests before any network call', () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new ProRoomApiClient({ fetch: fetchMock });
    const base = { code: ROOM_CODE, baseRevision: 3, idempotencyKey: IDEMPOTENCY_KEY };
    const transfer = {
      ...base,
      queueItemIds: [QUEUE_ITEM_ID],
      targetSlots: [1],
      mode: 'copy' as const,
    };

    expect(() => client.switchPlaylist({ ...base, slot: 3 })).toThrow(
      expect.objectContaining({ code: 'INVALID_PLAYLIST_SLOT' }),
    );
    expect(() => client.switchPlaylist({ ...base, baseRevision: -1, slot: 1 })).toThrow(
      expect.objectContaining({ code: 'INVALID_REVISION' }),
    );
    expect(() => client.transferPlaylistTracks({ ...transfer, queueItemIds: [] })).toThrow(
      expect.objectContaining({ code: 'INVALID_QUEUE_ITEM_ID' }),
    );
    expect(() =>
      client.transferPlaylistTracks({ ...transfer, queueItemIds: [QUEUE_ITEM_ID, QUEUE_ITEM_ID] }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_QUEUE_ITEM_ID' }));
    expect(() => client.transferPlaylistTracks({ ...transfer, targetSlots: [] })).toThrow(
      expect.objectContaining({ code: 'INVALID_PLAYLIST_SLOT' }),
    );
    expect(() => client.transferPlaylistTracks({ ...transfer, targetSlots: [0, 1, 2] })).toThrow(
      expect.objectContaining({ code: 'INVALID_PLAYLIST_SLOT' }),
    );
    expect(() =>
      client.transferPlaylistTracks({ ...transfer, mode: 'swap' as unknown as 'copy' }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

/**
 * Forced update (train 9.0.14): every PRO request reports the page build in
 * X-MXQR-App-Build, and an entry refused below the App build floor (426
 * APP_UPDATE_REQUIRED) carries that floor on the error.
 */
describe('the App build on PRO requests (forced update)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function loadApi(build?: string): Promise<typeof import('../api.ts')> {
    vi.resetModules();
    if (build !== undefined) vi.stubGlobal('__MXQR_BUILD_CACHE_VERSION__', build);
    return import('../api.ts');
  }

  it('sends the build of a production page on every request', async () => {
    const api = await loadApi('v785');
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse({ error: 'ROOM_NOT_FOUND' }, { status: 404 }));
    const client = new api.ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });
    await expect(
      client.transferOwner({
        code: ROOM_CODE,
        claimToken: CLAIM_TOKEN,
        requestId: IDEMPOTENCY_KEY,
      }),
    ).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers(init?.headers).get('X-MXQR-App-Build')).toBe('785');
    }
  });

  it('reports the platform that an iPad hides in its user agent', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    });
    const api = await loadApi();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: 'ROOM_NOT_FOUND' }, { status: 404 }));
    const client = new api.ProRoomApiClient({ fetch: fetchMock });

    await expect(client.enterPresence(ROOM_CODE)).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });

    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get('X-MXQR-Device-Platform')).toBe('ios');
  });

  it('sends no build header from a build without a cache epoch', async () => {
    const api = await loadApi();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: 'ROOM_NOT_FOUND' }, { status: 404 }));
    const client = new api.ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has('X-MXQR-App-Build')).toBe(false);
  });

  it('carries the floor of a refusal, and no floor on any other error', async () => {
    const api = await loadApi('v785');
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: 'APP_UPDATE_REQUIRED', minAppBuild: 786 }, { status: 426 }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: 'APP_UPDATE_REQUIRED', minAppBuild: '786x' }, { status: 426 }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: 'ROOM_FULL', minAppBuild: 786 }, { status: 409 }),
      );
    const client = new api.ProRoomApiClient({ fetch: fetchMock });

    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'APP_UPDATE_REQUIRED',
      status: 426,
      minAppBuild: 786,
    });
    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'APP_UPDATE_REQUIRED',
      minAppBuild: null,
    });
    await expect(client.getBootstrap(ROOM_CODE)).rejects.toMatchObject({
      code: 'ROOM_FULL',
      minAppBuild: null,
    });
  });
});
