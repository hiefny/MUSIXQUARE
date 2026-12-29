import { afterEach, describe, expect, it, vi } from 'vitest';
import facadeWorker from '../../../cloudflare/developer-api-facade-worker.ts';
import { resetWorkerLogForTests } from '../../../cloudflare/worker-log.ts';
import { PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS } from '../../../cloudflare/pro-room-media-timing.ts';

const ROOM_CODE = '000001';
const KEY_ID = 'A'.repeat(16);
const COMMAND_ID = `cmd_${'C'.repeat(22)}`;
const IDEMPOTENCY_KEY = 'request.command-0001';
const QUEUE_ITEM_ID = '123e4567-e89b-42d3-a456-426614174000';
const ASSET_ID = `asset_${'D'.repeat(32)}`;
const UPLOAD_URL =
  'https://01353882e4eea3a5acaa0c45e8336af4.r2.cloudflarestorage.com/musixquare-pro-media/staging?X-Amz-Signature=' +
  'a'.repeat(64);

afterEach(() => {
  vi.useRealTimers();
});

function effectsPayload() {
  return {
    schemaVersion: 1,
    view: 'effects',
    roomCode: ROOM_CODE,
    revision: 5,
    updatedAtMs: 1_784_262_910_000,
    effects: {
      reverb: {
        mixPercent: 20,
        decaySeconds: 2.5,
        preDelaySeconds: 0.04,
        lowCutPercent: 5,
        highCutPercent: 90,
      },
      equalizer: { bandsDb: [-6, -3, 0, 3, 6] },
      virtualBass: { strengthPercent: 40 },
      virtualSurround: { widthPercent: 125 },
    },
  };
}

function effectsPayloadV2() {
  return {
    ...effectsPayload(),
    schemaVersion: 2,
    effects: {
      ...effectsPayload().effects,
      virtualTreble: { enabled: true },
    },
  };
}

function queueModePayload() {
  return {
    schemaVersion: 1,
    view: 'queue-mode',
    roomCode: ROOM_CODE,
    revision: 6,
    playlistRevision: 4,
    updatedAtMs: 1_784_262_910_000,
    repeatMode: 'all',
    shuffleEnabled: true,
  };
}

function request(body: unknown, options: RequestInit = {}, path = '/internal/v1/read'): Request {
  const headers = new Headers(options.headers);
  if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  if (!headers.has('x-mxqr-pro-room-generation')) {
    headers.set('x-mxqr-pro-room-generation', '0');
  }
  const canonicalBody =
    body && typeof body === 'object' && !Array.isArray(body)
      ? { roomGeneration: 0, developerAuthorityEpoch: 0, ...body }
      : body;
  return new Request(`https://developer-api-facade.internal${path}`, {
    method: 'POST',
    ...options,
    headers,
    body: JSON.stringify(canonicalBody),
  });
}

/** A request whose body starts and never ends. */
function halfRequest(cancel: (reason: unknown) => void, signal?: AbortSignal): Request {
  const init: RequestInit & { duplex: 'half' } = {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-mxqr-pro-room-generation': '0' },
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"roomCode":'));
      },
      cancel,
    }),
    duplex: 'half',
    ...(signal && { signal }),
  };
  return new Request('https://developer-api-facade.internal/internal/v1/read', init);
}

function namespace(responseFactory: (request: Request) => Response | Promise<Response>) {
  const seen: Request[] = [];
  return {
    seen,
    idFromName: vi.fn((name: string) => name),
    get: vi.fn((_id: string) => ({
      fetch: vi.fn(async (incoming: Request) => {
        seen.push(incoming.clone());
        return responseFactory(incoming);
      }),
    })),
  };
}

describe('private Developer API facade', () => {
  it.each([
    ['UNAUTHORIZED', 401],
    ['FORBIDDEN', 403],
    ['BACKEND_UNAVAILABLE', 503],
  ] as const)('preserves the room mutation credential verdict %s', async (error, status) => {
    const rooms = namespace(() => Response.json({ error }, { status }));
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          mutation: { type: 'clear' },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error });
  });

  it('forwards one fixed caller-relative projection intent without bearer credentials or paths', async () => {
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'room',
        roomCode: ROOM_CODE,
        status: 'active',
        runtime: 'awake',
        revision: 8,
        participantCount: 2,
        controlAvailable: false,
        quota: {
          limitBytes: 1_073_741_824,
          perAssetLimitBytes: 209_715_200,
          usedBytes: 512,
          reservedBytes: 0,
        },
        participants: [{ participantId: 'private', displayName: 'Private' }],
        ownerMemberId: 'private-owner',
      }),
    );
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' }),
      {
        PRO_ROOM_DEVELOPER_ROOMS: rooms,
        CF_VERSION_METADATA: { id: 'facade-version-1' },
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('x-mxqr-developer-api-facade-version')).toBe('facade-version-1');
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      view: 'room',
      roomCode: ROOM_CODE,
      status: 'active',
      runtime: 'awake',
      revision: 8,
      participantCount: 2,
      controlAvailable: false,
      quota: {
        limitBytes: 1_073_741_824,
        perAssetLimitBytes: 209_715_200,
        usedBytes: 512,
        reservedBytes: 0,
      },
    });
    expect(rooms.idFromName).toHaveBeenCalledWith(`${ROOM_CODE}:generation:0`);
    expect(rooms.seen).toHaveLength(1);
    const forwarded = rooms.seen[0]!;
    expect(new URL(forwarded.url).pathname).toBe('/internal/developer/v1/read');
    expect(forwarded.headers.get('x-mxqr-pro-room-code')).toBe(ROOM_CODE);
    expect(forwarded.headers.has('authorization')).toBe(false);
    expect(forwarded.headers.has('cookie')).toBe(false);
    await expect(forwarded.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'room',
    });
  });

  it('bounds a room response whose JSON body stalls after its headers', async () => {
    vi.useFakeTimers();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"schemaVersion":1'));
      },
    });
    const rooms = namespace(
      () => new Response(body, { headers: { 'content-type': 'application/json' } }),
    );

    const pending = facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    await vi.advanceTimersByTimeAsync(5_001);
    const response = await pending;

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: 'BACKEND_UNAVAILABLE' });
  });

  it('gives up on a request body that stops halfway, and never asks the room', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const rooms = namespace(() => Response.json({}));

    const pending = facadeWorker.fetch(halfRequest(cancel), { PRO_ROOM_DEVELOPER_ROOMS: rooms });
    await vi.advanceTimersByTimeAsync(10_001);
    const response = await pending;

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    expect(cancel).toHaveBeenCalledWith('REQUEST_BODY_TIMEOUT');
    expect(rooms.seen).toHaveLength(0);
  });

  it('stops reading a request whose caller has gone', async () => {
    const cancel = vi.fn();
    const caller = new AbortController();
    const rooms = namespace(() => Response.json({}));

    const pending = facadeWorker.fetch(halfRequest(cancel, caller.signal), {
      PRO_ROOM_DEVELOPER_ROOMS: rooms,
    });
    caller.abort('caller left');
    const response = await pending;

    expect(response.status).toBe(400);
    expect(cancel).toHaveBeenCalledWith('caller left');
    expect(rooms.seen).toHaveLength(0);
  });

  it('routes later generations to a distinct room object and rejects body/header mismatches', async () => {
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'room',
        roomCode: ROOM_CODE,
        status: 'active',
        runtime: 'awake',
        revision: 1,
        participantCount: 0,
        controlAvailable: false,
        quota: {
          limitBytes: 1_073_741_824,
          perAssetLimitBytes: 209_715_200,
          usedBytes: 0,
          reservedBytes: 0,
        },
      }),
    );
    const accepted = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, roomGeneration: 7, keyId: KEY_ID, projection: 'room' },
        { headers: { 'x-mxqr-pro-room-generation': '7' } },
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(accepted.status).toBe(200);
    expect(rooms.idFromName).toHaveBeenCalledWith(`${ROOM_CODE}:generation:7`);
    expect(rooms.seen[0]?.headers.get('x-mxqr-pro-room-generation')).toBe('7');
    await expect(rooms.seen[0]?.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'room',
    });

    const rejected = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, roomGeneration: 7, keyId: KEY_ID, projection: 'room' },
        { headers: { 'x-mxqr-pro-room-generation': '8' } },
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(rejected.status).toBe(400);
    expect(rooms.get).toHaveBeenCalledTimes(1);
  });

  it('forwards caller-relative read provenance', async () => {
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'room',
        roomCode: ROOM_CODE,
        status: 'active',
        runtime: 'sleeping',
        revision: 1,
        participantCount: 0,
        controlAvailable: false,
        quota: {
          limitBytes: 1_073_741_824,
          perAssetLimitBytes: 209_715_200,
          usedBytes: 0,
          reservedBytes: 0,
        },
      }),
    );
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, projection: 'room' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(200);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      projection: 'room',
    });
  });

  it('forwards an explicit effects v2 negotiation and rejects a downgraded backend', async () => {
    const rooms = namespace(() => Response.json(effectsPayloadV2()));
    const response = await facadeWorker.fetch(
      request({
        roomCode: ROOM_CODE,
        keyId: KEY_ID,
        projection: 'effects',
        effectsVersion: 2,
      }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(effectsPayloadV2());
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'effects',
      effectsVersion: 2,
    });

    const downgradedRooms = namespace(() => Response.json(effectsPayload()));
    const downgraded = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, projection: 'effects', effectsVersion: 2 }),
      { PRO_ROOM_DEVELOPER_ROOMS: downgradedRooms },
    );
    expect(downgraded.status).toBe(503);
    await expect(downgraded.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });
  });

  it('rejects the retired effects v1 contract', async () => {
    const rooms = namespace(() => Response.json(effectsPayload()));
    const response = await facadeWorker.fetch(
      request({
        roomCode: ROOM_CODE,
        keyId: KEY_ID,
        projection: 'effects',
        effectsVersion: 1,
      }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(400);
    expect(rooms.seen).toHaveLength(0);
  });

  it('forwards and sanitizes the exact queue-mode projection', async () => {
    const rooms = namespace(() => Response.json(queueModePayload()));
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'queue-mode' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(queueModePayload());
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'queue-mode',
    });
  });

  it('forwards one exact queue-mode update and never exposes private shuffle order', async () => {
    const rooms = namespace(() => Response.json(queueModePayload()));
    const queueMode = { baseRevision: 5, repeatMode: 'all', shuffleEnabled: true };
    const response = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, queueMode },
        {},
        '/internal/v1/queue-mode/update',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(queueModePayload());
    expect(rooms.seen).toHaveLength(1);
    const forwarded = rooms.seen[0]!;
    expect(new URL(forwarded.url).pathname).toBe('/internal/developer/v1/queue-mode/update');
    expect([...forwarded.headers.keys()].sort()).toEqual([
      'content-type',
      'x-mxqr-pro-room-code',
      'x-mxqr-pro-room-generation',
    ]);
    await expect(forwarded.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      queueMode,
    });

    const privateRooms = namespace(() =>
      Response.json({ ...queueModePayload(), shuffleOrder: [QUEUE_ITEM_ID] }),
    );
    const privateResponse = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, queueMode },
        {},
        '/internal/v1/queue-mode/update',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: privateRooms },
    );
    expect(privateResponse.status).toBe(503);
    await expect(privateResponse.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });
  });

  it('rejects malformed queue-mode updates before the PRO room boundary', async () => {
    const invalidQueueModes = [
      { repeatMode: 'all', shuffleEnabled: true },
      { baseRevision: -1, repeatMode: 'all', shuffleEnabled: true },
      { baseRevision: 1.5, repeatMode: 'all', shuffleEnabled: true },
      { baseRevision: 5, repeatMode: 'invalid', shuffleEnabled: true },
      { baseRevision: 5, repeatMode: 'all', shuffleEnabled: 'true' },
      { baseRevision: 5, repeatMode: 'all', shuffleEnabled: true, shuffleOrder: [] },
    ];
    for (const queueMode of invalidQueueModes) {
      const rooms = namespace(() => Response.json(queueModePayload()));
      const response = await facadeWorker.fetch(
        request(
          { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, queueMode },
          {},
          '/internal/v1/queue-mode/update',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
      expect(rooms.seen).toHaveLength(0);
    }
  });

  it('maps queue-mode revision conflicts without leaking backend payloads', async () => {
    const rooms = namespace(() =>
      Response.json(
        { error: 'QUEUE_MODE_REVISION_CONFLICT', queueMode: queueModePayload() },
        { status: 409 },
      ),
    );
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          queueMode: { baseRevision: 5, repeatMode: 'one', shuffleEnabled: false },
        },
        {},
        '/internal/v1/queue-mode/update',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: 'BACKEND_UNAVAILABLE' });

    const exactRooms = namespace(() =>
      Response.json({ error: 'QUEUE_MODE_REVISION_CONFLICT' }, { status: 409 }),
    );
    const exact = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          queueMode: { baseRevision: 5, repeatMode: 'one', shuffleEnabled: false },
        },
        {},
        '/internal/v1/queue-mode/update',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: exactRooms },
    );
    expect(exact.status).toBe(409);
    await expect(exact.json()).resolves.toEqual({ error: 'QUEUE_MODE_REVISION_CONFLICT' });
  });

  it('forwards a canonical command to one fixed PRO room path and strips private response fields', async () => {
    const createdAtMs = 1_784_262_910_000;
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          commandId: COMMAND_ID,
          status: 'pending',
          createdAtMs,
          expiresAtMs: createdAtMs + 30_000,
          coordinatorParticipantId: 'private-participant',
          attempts: 1,
        },
        { status: 202 },
      ),
    );
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          command: { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 2 },
        },
        {},
        '/internal/v1/commands/create',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      commandId: COMMAND_ID,
      status: 'pending',
      createdAtMs,
      expiresAtMs: createdAtMs + 30_000,
    });
    expect(rooms.seen).toHaveLength(1);
    const forwarded = rooms.seen[0]!;
    expect(new URL(forwarded.url).pathname).toBe('/internal/developer/v1/commands/create');
    expect(forwarded.headers.get('x-mxqr-pro-room-code')).toBe(ROOM_CODE);
    expect([...forwarded.headers.keys()].sort()).toEqual([
      'content-type',
      'x-mxqr-pro-room-code',
      'x-mxqr-pro-room-generation',
    ]);
    await expect(forwarded.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      command: { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 2 },
    });
  });

  it('forwards only the exact next command to the PRO room boundary', async () => {
    const createdAtMs = 1_784_262_910_000;
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          commandId: COMMAND_ID,
          status: 'pending',
          createdAtMs,
          expiresAtMs: createdAtMs + 30_000,
        },
        { status: 202 },
      ),
    );
    const base = {
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: 'request.playback-next-0001',
    };
    const response = await facadeWorker.fetch(
      request({ ...base, command: { type: 'next' } }, {}, '/internal/v1/commands/create'),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(202);
    expect(rooms.seen).toHaveLength(1);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      ...base,
      command: { type: 'next' },
    });

    const rejected = await facadeWorker.fetch(
      request(
        {
          ...base,
          idempotencyKey: 'request.playback-next-0002',
          command: { type: 'next', force: true },
        },
        {},
        '/internal/v1/commands/create',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(rejected.status).toBe(400);
    await expect(rejected.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    expect(rooms.seen).toHaveLength(1);
  });

  it('forwards a strictly validated partial effects command', async () => {
    const createdAtMs = 1_784_262_910_000;
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          commandId: COMMAND_ID,
          status: 'pending',
          createdAtMs,
          expiresAtMs: createdAtMs + 30_000,
        },
        { status: 202 },
      ),
    );
    const command = {
      type: 'set_effects',
      effects: {
        reverb: { mixPercent: 0, decaySeconds: 10, preDelaySeconds: 1 },
        equalizer: { bandsDb: [-12, -6, 0, 6, 12] },
        virtualBass: { strengthPercent: 100 },
        virtualSurround: { widthPercent: 200 },
        virtualTreble: { enabled: true },
      },
    };
    const response = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, command },
        {},
        '/internal/v1/commands/create',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(202);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      command,
    });
  });

  it('rejects malformed effects commands before the PRO room boundary', async () => {
    const invalidCommands = [
      { type: 'set_effects', effects: {} },
      { type: 'set_effects', effects: { reverb: {} } },
      { type: 'set_effects', effects: { reverb: { decaySeconds: 10.01 } } },
      { type: 'set_effects', effects: { reverb: { decaySeconds: 30 } } },
      { type: 'set_effects', effects: { reverb: { lowCutPercent: 101 } } },
      { type: 'set_effects', effects: { equalizer: { bandsDb: [0, 0, 0, 0] } } },
      { type: 'set_effects', effects: { virtualBass: { strengthPercent: Number.NaN } } },
      { type: 'set_effects', effects: { virtualSurround: { widthPercent: -1 } } },
      { type: 'set_effects', effects: { virtualTreble: { enabled: 'yes' } } },
      { type: 'set_effects', effects: { preset: 'private' } },
    ];
    for (const command of invalidCommands) {
      const rooms = namespace(() => Response.json({}));
      const response = await facadeWorker.fetch(
        request(
          { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, command },
          {},
          '/internal/v1/commands/create',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
      expect(rooms.seen).toHaveLength(0);
    }
  });

  it('preserves a terminal command when an accepted response is retried idempotently', async () => {
    const createdAtMs = 1_784_262_910_000;
    const rooms = namespace(() =>
      Response.json(
        {
          commandId: COMMAND_ID,
          status: 'applied',
          createdAtMs,
          expiresAtMs: createdAtMs + 30_000,
          completedAtMs: createdAtMs + 100,
          resultCode: 'already_applied',
          keyId: 'private-key-id',
        },
        { status: 202 },
      ),
    );
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          command: { type: 'play' },
        },
        {},
        '/internal/v1/commands/create',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      commandId: COMMAND_ID,
      status: 'applied',
      createdAtMs,
      expiresAtMs: createdAtMs + 30_000,
      completedAtMs: createdAtMs + 100,
      resultCode: 'already_applied',
    });
  });

  it('forwards only canonical queue mutation intents and returns a sanitized queue projection', async () => {
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          view: 'queue',
          roomCode: ROOM_CODE,
          playlistRevision: 5,
          currentQueueItemId: QUEUE_ITEM_ID,
          items: [
            {
              queueItemId: QUEUE_ITEM_ID,
              kind: 'youtube',
              name: 'API track',
              title: 'API track',
              addedBy: 'current_api_key',
              keyId: 'private-key-id',
              privateSource: { videoId: 'dQw4w9WgXcQ' },
            },
          ],
          ownerMemberId: 'private-owner',
        },
        { status: 201 },
      ),
    );
    const mutation = {
      type: 'add_youtube',
      videoId: 'dQw4w9WgXcQ',
      name: 'API track',
      title: 'API track',
    };
    const response = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, mutation },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(201);
    const payload = await response.json();
    expect(payload).toEqual({
      schemaVersion: 1,
      view: 'queue',
      roomCode: ROOM_CODE,
      playlistRevision: 5,
      currentQueueItemId: QUEUE_ITEM_ID,
      items: [
        {
          queueItemId: QUEUE_ITEM_ID,
          kind: 'youtube',
          name: 'API track',
          title: 'API track',
          addedBy: 'current_api_key',
        },
      ],
    });
    expect(rooms.seen).toHaveLength(1);
    const forwarded = rooms.seen[0]!;
    expect(new URL(forwarded.url).pathname).toBe('/internal/developer/v1/queue/mutate');
    expect([...forwarded.headers.keys()].sort()).toEqual([
      'content-type',
      'x-mxqr-pro-room-code',
      'x-mxqr-pro-room-generation',
    ]);
    await expect(forwarded.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      mutation,
    });
    expect(JSON.stringify(payload)).not.toContain('private-key-id');
  });

  it('forwards an exact queue order and refuses any other before the room boundary', async () => {
    const second = '223e4567-e89b-42d3-a456-426614174000';
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'queue',
        roomCode: ROOM_CODE,
        playlistRevision: 6,
        currentQueueItemId: null,
        items: [],
      }),
    );
    const send = (mutation: unknown) =>
      facadeWorker.fetch(
        request(
          { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, mutation },
          {},
          '/internal/v1/queue/mutate',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
    const order = {
      type: 'reorder',
      basePlaylistRevision: 5,
      queueItemIds: [second, QUEUE_ITEM_ID],
    };

    expect((await send(order)).status).toBe(200);
    expect(rooms.seen).toHaveLength(1);
    await expect(rooms.seen[0]!.json()).resolves.toMatchObject({ mutation: order });

    for (const wrong of [
      { ...order, queueItemIds: [second, second] },
      { ...order, queueItemIds: [second, 'not-a-queue-item'] },
      { ...order, basePlaylistRevision: -1 },
      { ...order, playlist: 1 },
    ]) {
      const response = await send(wrong);
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    }
    expect(rooms.seen).toHaveLength(1);
  });

  it('forwards one exact bounded YouTube batch and sanitizes its queue response', async () => {
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          view: 'queue',
          roomCode: ROOM_CODE,
          playlistRevision: 8,
          currentQueueItemId: null,
          items: [
            {
              queueItemId: QUEUE_ITEM_ID,
              kind: 'youtube',
              name: 'First API track',
              addedBy: 'current_api_key',
              developerOwnerKeyId: KEY_ID,
            },
          ],
          privateRoomState: true,
        },
        { status: 201 },
      ),
    );
    const mutation = {
      type: 'add_youtube_batch',
      items: [
        { videoId: 'dQw4w9WgXcQ', name: 'First API track' },
        {
          videoId: 'M7lc1UVf-VE',
          playlistId: 'PL1234567890',
          videoIds: ['dQw4w9WgXcQ', 'M7lc1UVf-VE'],
          name: 'Second API track',
          artist: 'API artist',
        },
      ],
    };
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          actorName: 'Friend integration',
          idempotencyKey: 'request.queue-batch-0001',
          mutation,
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      view: 'queue',
      roomCode: ROOM_CODE,
      playlistRevision: 8,
      currentQueueItemId: null,
      items: [
        {
          queueItemId: QUEUE_ITEM_ID,
          kind: 'youtube',
          name: 'First API track',
          addedBy: 'current_api_key',
        },
      ],
    });
    expect(rooms.seen).toHaveLength(1);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      actorName: 'Friend integration',
      idempotencyKey: 'request.queue-batch-0001',
      mutation,
    });
  });

  it('normalizes repeated playlist aggregates and preserves ordered video IDs', async () => {
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          view: 'queue',
          roomCode: ROOM_CODE,
          playlistRevision: 9,
          currentQueueItemId: null,
          items: [],
        },
        { status: 201 },
      ),
    );
    const items = [
      {
        videoId: 'dQw4w9WgXcQ',
        playlistId: 'PL_ALPHA',
        videoIds: ['dQw4w9WgXcQ', '9bZkp7q19f0', 'dQw4w9WgXcQ'],
        name: 'Playlist alpha first',
      },
      { videoId: 'M7lc1UVf-VE', name: 'Standalone one' },
      {
        videoId: '9bZkp7q19f0',
        playlistId: 'PL_ALPHA',
        videoIds: ['dQw4w9WgXcQ', '9bZkp7q19f0', 'dQw4w9WgXcQ'],
        name: 'Playlist alpha duplicate',
      },
      {
        videoId: 'aqz-KE-bpKQ',
        playlistId: 'PL_BETA',
        name: 'Playlist beta first',
      },
      { videoId: 'ScMzIvxBSi4', name: 'Standalone two' },
      {
        videoId: 'jNQXAC9IVRw',
        playlistId: 'PL_BETA',
        name: 'Playlist beta duplicate',
      },
    ];

    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          actorName: 'Friend integration',
          idempotencyKey: 'request.queue-batch-playlist-dedupe',
          mutation: { type: 'add_youtube_batch', items },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(201);
    expect(rooms.seen).toHaveLength(1);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      actorName: 'Friend integration',
      idempotencyKey: 'request.queue-batch-playlist-dedupe',
      mutation: {
        type: 'add_youtube_batch',
        items: [
          {
            ...items[0],
            videoIds: ['dQw4w9WgXcQ', '9bZkp7q19f0', 'dQw4w9WgXcQ'],
          },
          items[1],
          { ...items[3], videoIds: ['aqz-KE-bpKQ', 'jNQXAC9IVRw'] },
          items[4],
        ],
      },
    });
  });

  it('rejects malformed, oversized, or untrusted-label YouTube batches before the room boundary', async () => {
    const mutations = [
      { type: 'add_youtube_batch', items: [] },
      {
        type: 'add_youtube_batch',
        items: Array.from({ length: 101 }, (_, index) => ({
          videoId: 'dQw4w9WgXcQ',
          name: `Track ${index}`,
        })),
      },
      {
        type: 'add_youtube_batch',
        items: [
          { videoId: 'dQw4w9WgXcQ', name: 'Valid' },
          { videoId: 'not-valid', name: 'Invalid' },
        ],
      },
      {
        type: 'add_youtube_batch',
        items: [{ videoId: 'dQw4w9WgXcQ', name: 'Unexpected', private: true }],
      },
      {
        type: 'add_youtube_batch',
        items: [
          {
            videoId: 'dQw4w9WgXcQ',
            videoIds: ['dQw4w9WgXcQ'],
            name: 'Manifest without playlist',
          },
        ],
      },
      {
        type: 'add_youtube_batch',
        items: [
          {
            videoId: 'dQw4w9WgXcQ',
            playlistId: 'PL_MIXED',
            videoIds: ['dQw4w9WgXcQ', 'M7lc1UVf-VE'],
            name: 'Manifest row',
          },
          {
            videoId: 'M7lc1UVf-VE',
            playlistId: 'PL_MIXED',
            name: 'Manifest-less row',
          },
        ],
      },
      {
        type: 'add_youtube_batch',
        items: [
          {
            videoId: 'dQw4w9WgXcQ',
            playlistId: 'PL_TOO_LARGE',
            videoIds: Array.from({ length: 5_001 }, () => 'dQw4w9WgXcQ'),
            name: 'Too large manifest',
          },
        ],
      },
      {
        type: 'add_youtube_batch',
        items: [
          {
            videoId: 'dQw4w9WgXcQ',
            playlistId: 'PL_MISMATCH',
            videoIds: ['M7lc1UVf-VE'],
            name: 'Mismatched manifest entry',
          },
        ],
      },
      {
        type: 'add_youtube_batch',
        items: [
          {
            videoId: 'dQw4w9WgXcQ',
            playlistId: 'PL_OVERFLOW',
            videoIds: Array.from({ length: 3_000 }, () => 'dQw4w9WgXcQ'),
            name: 'First half',
          },
          {
            videoId: 'M7lc1UVf-VE',
            playlistId: 'PL_OVERFLOW',
            videoIds: Array.from({ length: 3_000 }, () => 'M7lc1UVf-VE'),
            name: 'Second half',
          },
        ],
      },
    ];
    for (const [index, mutation] of mutations.entries()) {
      const rooms = namespace(() => Response.json({}));
      const response = await facadeWorker.fetch(
        request(
          {
            roomCode: ROOM_CODE,
            keyId: KEY_ID,
            idempotencyKey: `request.queue-batch-invalid-${index}`,
            mutation,
          },
          {},
          '/internal/v1/queue/mutate',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
      expect(rooms.seen).toHaveLength(0);
    }

    const rooms = namespace(() => Response.json({}));
    const invalidActor = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          actorName: 'A'.repeat(65),
          idempotencyKey: 'request.queue-batch-invalid-actor',
          mutation: {
            type: 'add_youtube_batch',
            items: [{ videoId: 'dQw4w9WgXcQ', name: 'Valid' }],
          },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(invalidActor.status).toBe(400);
    await expect(invalidActor.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    expect(rooms.seen).toHaveLength(0);
  });

  it('accepts a wrapped manifest above 64 KiB at the private boundary', async () => {
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          view: 'queue',
          roomCode: ROOM_CODE,
          playlistRevision: 1,
          currentQueueItemId: null,
          items: [],
        },
        { status: 201 },
      ),
    );
    const videoIds = [...Array.from({ length: 4_999 }, () => 'dQw4w9WgXcQ'), 'M7lc1UVf-VE'];
    const items = [
      {
        videoId: 'M7lc1UVf-VE',
        playlistId: 'PL_LARGE_MANIFEST',
        videoIds,
        name: 'Large playlist manifest',
      },
    ];
    const body = {
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      actorName: 'A'.repeat(64),
      idempotencyKey: 'request.queue-batch-boundary',
      mutation: { type: 'add_youtube_batch', items },
    };
    expect(new TextEncoder().encode(JSON.stringify(body)).byteLength).toBeGreaterThan(64 * 1024);
    expect(new TextEncoder().encode(JSON.stringify(body)).byteLength).toBeLessThan(192 * 1024);

    const response = await facadeWorker.fetch(request(body, {}, '/internal/v1/queue/mutate'), {
      PRO_ROOM_DEVELOPER_ROOMS: rooms,
    });
    expect(response.status).toBe(201);
    expect(rooms.seen).toHaveLength(1);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({ developerAuthorityEpoch: 0, ...body });
  });

  it('keeps the 192-KiB envelope allowance scoped to queue mutations only', async () => {
    const queueRooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          view: 'queue',
          roomCode: ROOM_CODE,
          playlistRevision: 1,
          currentQueueItemId: null,
          items: [],
        },
        { status: 201 },
      ),
    );
    const queueResponse = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: 'request.queue-declared-envelope',
          mutation: {
            type: 'add_youtube_batch',
            items: [{ videoId: 'dQw4w9WgXcQ', name: 'Declared envelope' }],
          },
        },
        { headers: { 'content-length': String(150 * 1024) } },
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: queueRooms },
    );
    expect(queueResponse.status).toBe(201);
    expect(queueRooms.seen).toHaveLength(1);

    const readRooms = namespace(() => Response.json({}));
    const oversizedRead = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' },
        { headers: { 'content-length': String(70 * 1024) } },
        '/internal/v1/read',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: readRooms },
    );
    expect(oversizedRead.status).toBe(400);
    await expect(oversizedRead.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    expect(readRooms.seen).toHaveLength(0);
  });

  it('forwards only the exact atomic queue-clear mutation', async () => {
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'queue',
        roomCode: ROOM_CODE,
        playlistRevision: 6,
        currentQueueItemId: null,
        items: [],
      }),
    );
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: 'request.queue-clear-0001',
          mutation: { type: 'clear' },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      view: 'queue',
      roomCode: ROOM_CODE,
      playlistRevision: 6,
      currentQueueItemId: null,
      items: [],
    });
    expect(rooms.seen).toHaveLength(1);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: 'request.queue-clear-0001',
      mutation: { type: 'clear' },
    });

    const invalidRooms = namespace(() => Response.json({}));
    const invalid = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: 'request.queue-clear-0002',
          mutation: { type: 'clear', unexpected: true },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: invalidRooms },
    );
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    expect(invalidRooms.seen).toHaveLength(0);
  });

  it('forwards only the exact caller-owned queue-clear mutation', async () => {
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'queue',
        roomCode: ROOM_CODE,
        playlistRevision: 7,
        currentQueueItemId: QUEUE_ITEM_ID,
        items: [
          {
            queueItemId: QUEUE_ITEM_ID,
            kind: 'youtube',
            name: 'Participant track',
            addedBy: 'participant',
          },
        ],
      }),
    );
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: 'request.queue-clear-owned-0001',
          mutation: { type: 'clear_owned' },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      playlistRevision: 7,
      items: [{ queueItemId: QUEUE_ITEM_ID, addedBy: 'participant' }],
    });
    expect(rooms.seen).toHaveLength(1);
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: 'request.queue-clear-owned-0001',
      mutation: { type: 'clear_owned' },
    });

    const invalidRooms = namespace(() => Response.json({}));
    const invalid = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: 'request.queue-clear-owned-0002',
          mutation: { type: 'clear_owned', queueItemId: QUEUE_ITEM_ID },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: invalidRooms },
    );
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    expect(invalidRooms.seen).toHaveLength(0);
  });

  it('sanitizes direct-upload reservations and completions across fixed internal paths', async () => {
    const quota = {
      limitBytes: 1_073_741_824,
      perAssetLimitBytes: 209_715_200,
      usedBytes: 0,
      reservedBytes: 4_096,
    };
    const rooms = namespace((incoming) => {
      const path = new URL(incoming.url).pathname;
      if (path.endsWith('/create')) {
        return Response.json(
          {
            schemaVersion: 1,
            roomCode: ROOM_CODE,
            assetId: ASSET_ID,
            queueItemId: QUEUE_ITEM_ID,
            byteLength: 4_096,
            uploadExpiresAtMs: 1_784_263_810_000,
            completionExpiresAtMs: 1_784_263_990_000,
            upload: {
              method: 'PUT',
              url: UPLOAD_URL,
              headers: {
                'content-length': '4096',
                'content-type': 'audio/flac',
                'x-amz-meta-mxqr-room': ROOM_CODE,
                'x-amz-meta-mxqr-generation': '0',
                'x-amz-meta-mxqr-asset': ASSET_ID,
                'x-amz-meta-mxqr-version': '1',
                'x-amz-meta-mxqr-bytes': '4096',
              },
            },
            quota,
          },
          { status: 201 },
        );
      }
      return Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          asset: {
            kind: 'pro-r2',
            assetId: ASSET_ID,
            version: 1,
            byteLength: 4_096,
            mime: 'audio/flac',
          },
          queueItem: {
            queueItemId: QUEUE_ITEM_ID,
            kind: 'audio',
            name: 'Orchestra.flac',
            addedBy: 'current_api_key',
            byteLength: 4_096,
          },
          playlistRevision: 8,
          quota: { ...quota, usedBytes: 4_096, reservedBytes: 0 },
        },
        { status: 201 },
      );
    });
    const media = { name: 'Orchestra.flac', byteLength: 4_096, mime: 'audio/flac' };
    const create = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, media },
        {},
        '/internal/v1/media/uploads/create',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(create.status).toBe(201);
    const created = await create.json();
    expect(created).toMatchObject({
      assetId: ASSET_ID,
      queueItemId: QUEUE_ITEM_ID,
      upload: {
        method: 'PUT',
        url: UPLOAD_URL,
        headers: { 'content-length': '4096', 'content-type': 'audio/flac' },
      },
    });

    const complete = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: 'request.upload-complete-0001',
          assetId: ASSET_ID,
        },
        {},
        '/internal/v1/media/uploads/complete',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(complete.status).toBe(201);
    const completed = await complete.json();
    expect(completed).toMatchObject({
      asset: { assetId: ASSET_ID, kind: 'pro-r2', mime: 'audio/flac' },
      queueItem: { queueItemId: QUEUE_ITEM_ID, kind: 'audio', byteLength: 4_096 },
      playlistRevision: 8,
    });
    expect(rooms.seen.map((seen) => new URL(seen.url).pathname)).toEqual([
      '/internal/developer/v1/media/uploads/create',
      '/internal/developer/v1/media/uploads/complete',
    ]);
  });

  it('waits for the storage copy of an upload completion and for nothing else', async () => {
    vi.useFakeTimers();
    let answer!: (response: Response) => void;
    const rooms = namespace(() => new Promise<Response>((resolve) => (answer = resolve)));
    const complete = () =>
      facadeWorker.fetch(
        request(
          {
            roomCode: ROOM_CODE,
            keyId: KEY_ID,
            idempotencyKey: 'request.upload-complete-slow',
            assetId: ASSET_ID,
          },
          {},
          '/internal/v1/media/uploads/complete',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );

    const slow = complete();
    await vi.advanceTimersByTimeAsync(PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS - 1);
    answer(Response.json({ error: 'UPLOAD_INCOMPLETE' }, { status: 409 }));
    const answered = await slow;
    expect(answered.status).toBe(409);
    await expect(answered.json()).resolves.toEqual({ error: 'UPLOAD_INCOMPLETE' });

    const lost = complete();
    await vi.advanceTimersByTimeAsync(PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS + 1);
    expect((await lost).status).toBe(503);
  });

  it('requires later-generation upload metadata to match the routed incarnation', async () => {
    const reservation = (metadataGeneration: string) =>
      Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          assetId: ASSET_ID,
          queueItemId: QUEUE_ITEM_ID,
          byteLength: 4_096,
          uploadExpiresAtMs: 1_784_263_810_000,
          completionExpiresAtMs: 1_784_263_990_000,
          upload: {
            method: 'PUT',
            url: UPLOAD_URL,
            headers: {
              'content-length': '4096',
              'content-type': 'audio/flac',
              'x-amz-meta-mxqr-room': ROOM_CODE,
              'x-amz-meta-mxqr-generation': metadataGeneration,
              'x-amz-meta-mxqr-asset': ASSET_ID,
              'x-amz-meta-mxqr-version': '1',
              'x-amz-meta-mxqr-bytes': '4096',
            },
          },
          quota: {
            limitBytes: 1_073_741_824,
            perAssetLimitBytes: 209_715_200,
            usedBytes: 0,
            reservedBytes: 4_096,
          },
        },
        { status: 201 },
      );
    const body = {
      roomCode: ROOM_CODE,
      roomGeneration: 7,
      keyId: KEY_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      media: { name: 'Orchestra.flac', byteLength: 4_096, mime: 'audio/flac' },
    };
    const headers = { 'x-mxqr-pro-room-generation': '7' };
    const matchingRooms = namespace(() => reservation('7'));
    const accepted = await facadeWorker.fetch(
      request(body, { headers }, '/internal/v1/media/uploads/create'),
      { PRO_ROOM_DEVELOPER_ROOMS: matchingRooms },
    );
    expect(accepted.status).toBe(201);
    expect(matchingRooms.idFromName).toHaveBeenCalledWith(`${ROOM_CODE}:generation:7`);

    const mismatchedRooms = namespace(() => reservation('6'));
    const rejected = await facadeWorker.fetch(
      request(body, { headers }, '/internal/v1/media/uploads/create'),
      { PRO_ROOM_DEVELOPER_ROOMS: mismatchedRooms },
    );
    expect(rejected.status).toBe(503);
    await expect(rejected.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });
  });

  it('fails closed when an upload reservation contains a non-R2 URL or unsigned headers', async () => {
    for (const invalid of ['url', 'headers']) {
      const rooms = namespace(() =>
        Response.json(
          {
            schemaVersion: 1,
            roomCode: ROOM_CODE,
            assetId: ASSET_ID,
            queueItemId: QUEUE_ITEM_ID,
            byteLength: 4_096,
            uploadExpiresAtMs: 1_784_263_810_000,
            completionExpiresAtMs: 1_784_263_990_000,
            upload: {
              method: 'PUT',
              url:
                invalid === 'url'
                  ? 'https://example.invalid/upload?X-Amz-Signature=stolen'
                  : UPLOAD_URL,
              headers: {
                'content-length': '4096',
                'content-type': 'audio/flac',
                'x-amz-meta-mxqr-room': ROOM_CODE,
                'x-amz-meta-mxqr-generation': '0',
                'x-amz-meta-mxqr-asset': ASSET_ID,
                'x-amz-meta-mxqr-version': '1',
                'x-amz-meta-mxqr-bytes': '4096',
                ...(invalid === 'headers' ? { authorization: 'must-not-be-forwarded' } : {}),
              },
            },
            quota: {
              limitBytes: 1_073_741_824,
              perAssetLimitBytes: 209_715_200,
              usedBytes: 0,
              reservedBytes: 4_096,
            },
          },
          { status: 201 },
        ),
      );
      const response = await facadeWorker.fetch(
        request(
          {
            roomCode: ROOM_CODE,
            keyId: KEY_ID,
            idempotencyKey: IDEMPOTENCY_KEY,
            media: { name: 'Orchestra.flac', byteLength: 4_096, mime: 'audio/flac' },
          },
          {},
          '/internal/v1/media/uploads/create',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });
    }
  });

  it('fails closed when upload responses do not echo the requested media or asset identity', async () => {
    const quota = {
      limitBytes: 1_073_741_824,
      perAssetLimitBytes: 209_715_200,
      usedBytes: 0,
      reservedBytes: 4_097,
    };
    const mismatchedCreate = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          assetId: ASSET_ID,
          queueItemId: QUEUE_ITEM_ID,
          byteLength: 4_097,
          uploadExpiresAtMs: 1_784_263_810_000,
          completionExpiresAtMs: 1_784_263_990_000,
          upload: {
            method: 'PUT',
            url: UPLOAD_URL,
            headers: {
              'content-length': '4097',
              'content-type': 'audio/flac',
              'x-amz-meta-mxqr-room': ROOM_CODE,
              'x-amz-meta-mxqr-generation': '0',
              'x-amz-meta-mxqr-asset': ASSET_ID,
              'x-amz-meta-mxqr-version': '1',
              'x-amz-meta-mxqr-bytes': '4097',
            },
          },
          quota,
        },
        { status: 201 },
      ),
    );
    const create = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          media: { name: 'Orchestra.flac', byteLength: 4_096, mime: 'audio/flac' },
        },
        {},
        '/internal/v1/media/uploads/create',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: mismatchedCreate },
    );
    expect(create.status).toBe(503);
    await expect(create.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });

    const otherAssetId = `asset_${'E'.repeat(32)}`;
    const mismatchedComplete = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          asset: {
            kind: 'pro-r2',
            assetId: otherAssetId,
            version: 1,
            byteLength: 4_096,
            mime: 'audio/flac',
          },
          queueItem: {
            queueItemId: QUEUE_ITEM_ID,
            kind: 'audio',
            name: 'Orchestra.flac',
            addedBy: 'current_api_key',
            byteLength: 4_096,
          },
          playlistRevision: 8,
          quota: { ...quota, usedBytes: 4_096, reservedBytes: 0 },
        },
        { status: 201 },
      ),
    );
    const complete = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: 'request.upload-complete-mismatch',
          assetId: ASSET_ID,
        },
        {},
        '/internal/v1/media/uploads/complete',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: mismatchedComplete },
    );
    expect(complete.status).toBe(503);
    await expect(complete.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });
  });

  it('delegates command ownership lookup and returns a bounded terminal status', async () => {
    const createdAtMs = 1_784_262_910_000;
    const rooms = namespace(() =>
      Response.json({
        commandId: COMMAND_ID,
        status: 'applied',
        createdAtMs,
        expiresAtMs: createdAtMs + 30_000,
        completedAtMs: createdAtMs + 250,
        resultCode: 'already_applied',
        keyId: 'private-key-id',
      }),
    );
    const response = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, commandId: COMMAND_ID },
        {},
        '/internal/v1/commands/status',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      roomCode: ROOM_CODE,
      commandId: COMMAND_ID,
      status: 'applied',
      createdAtMs,
      expiresAtMs: createdAtMs + 30_000,
      completedAtMs: createdAtMs + 250,
      resultCode: 'already_applied',
    });
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      commandId: COMMAND_ID,
    });
  });

  it('rejects non-canonical commands and normalizes private backend errors', async () => {
    const unusedRooms = namespace(() => Response.json({}));
    for (const command of [
      { type: 'play', expectedQueueItemId: QUEUE_ITEM_ID },
      { type: 'seek', positionSeconds: -1 },
      { type: 'play_item', queueItemId: 'queue_item_000001' },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: -1 },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 2.5 },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 5_000 },
    ]) {
      const response = await facadeWorker.fetch(
        request(
          {
            roomCode: ROOM_CODE,
            keyId: KEY_ID,
            idempotencyKey: IDEMPOTENCY_KEY,
            command,
          },
          {},
          '/internal/v1/commands/create',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: unusedRooms },
      );
      expect(response.status).toBe(400);
    }
    expect(unusedRooms.get).not.toHaveBeenCalled();

    const unavailable = namespace(() => Response.json({ error: 'ROOM_SLEEPING' }, { status: 409 }));
    const response = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          command: { type: 'play' },
        },
        {},
        '/internal/v1/commands/create',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: unavailable },
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'ROOM_SLEEPING' });

    const exhausted = namespace(() =>
      Response.json({ error: 'PLAYBACK_REVISION_EXHAUSTED' }, { status: 409 }),
    );
    const exhaustedResponse = await facadeWorker.fetch(
      request(
        {
          roomCode: ROOM_CODE,
          keyId: KEY_ID,
          idempotencyKey: IDEMPOTENCY_KEY,
          mutation: { type: 'clear_owned' },
        },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: exhausted },
    );
    expect(exhaustedResponse.status).toBe(409);
    await expect(exhaustedResponse.json()).resolves.toEqual({
      error: 'ROOM_STATE_CAPACITY_EXCEEDED',
    });
  });

  it('logs why the room failed once a minute, without room or key', async () => {
    resetWorkerLogForTests();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    const read = (factory: (request: Request) => Response | Promise<Response>) =>
      facadeWorker.fetch(request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' }), {
        PRO_ROOM_DEVELOPER_ROOMS: namespace(factory),
      });
    const answers = [
      () => Response.json({ error: 'ROOM_STATE_INVALID' }, { status: 503 }),
      () => Response.json({ error: 'ROOM_STATE_INVALID' }, { status: 503 }),
      () => Response.json({ error: 'private text' }, { status: 500 }),
      () => {
        throw new Error('Durable Object is overloaded.');
      },
      () => Response.json({ private: true }),
    ];
    for (const answer of answers) expect((await read(answer)).status).toBe(503);
    const refused = await read(() => Response.json({ error: 'ROOM_SLEEPING' }, { status: 409 }));
    expect(refused.status).toBe(409);

    const path = '/internal/developer/v1/read';
    expect(warn.mock.calls).toEqual([
      [
        '[Developer API facade] Room call failed',
        { path, status: 503, reason: 'ROOM_STATE_INVALID' },
      ],
      [
        '[Developer API facade] Request failed',
        { operation: '/internal/v1/read', code: 'BACKEND_UNAVAILABLE' },
      ],
      ['[Developer API facade] Room call failed', { path, status: 500, reason: 'unknown' }],
      ['[Developer API facade] Room call failed', { path, status: null, reason: 'overloaded' }],
      [
        '[Developer API facade] Request failed',
        { operation: '/internal/v1/read', code: 'INVALID_BACKEND_RESPONSE' },
      ],
    ]);
    const text = JSON.stringify(warn.mock.calls);
    expect(text).not.toMatch(/private/u);
    expect(text).not.toContain(ROOM_CODE);
    expect(text).not.toContain(KEY_ID);
    warn.mockRestore();
    resetWorkerLogForTests();
  });

  it('reconstructs queue items without asset IDs, object keys, or raw sources', async () => {
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'queue',
        roomCode: ROOM_CODE,
        playlistRevision: 3,
        currentQueueItemId: 'queue_item_000001',
        items: [
          {
            queueItemId: 'queue_item_000001',
            kind: 'audio',
            name: 'Music.flac',
            addedBy: 'participant',
            title: 'Music',
            byteLength: 1_024,
            assetId: 'private-asset-id',
            objectKey: 'rooms/000001/private.flac',
            source: { kind: 'pro-r2', assetId: 'private-asset-id' },
          },
        ],
      }),
    );
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'queue' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toEqual({
      schemaVersion: 1,
      view: 'queue',
      roomCode: ROOM_CODE,
      playlistRevision: 3,
      currentQueueItemId: 'queue_item_000001',
      items: [
        {
          queueItemId: 'queue_item_000001',
          kind: 'audio',
          name: 'Music.flac',
          addedBy: 'participant',
          title: 'Music',
          byteLength: 1_024,
        },
      ],
    });
    expect(JSON.stringify(payload)).not.toContain('private-asset-id');
    expect(JSON.stringify(payload)).not.toContain('objectKey');
    expect(JSON.stringify(payload)).not.toContain('source');
  });

  it('exposes only a bounded YouTube manifest summary and current sub-item identity', async () => {
    const item = {
      queueItemId: QUEUE_ITEM_ID,
      kind: 'youtube',
      name: 'Server playlist',
      addedBy: 'participant',
      youtubeSubItemCount: 4,
      youtubeEntrySubIndex: 1,
      source: {
        kind: 'youtube',
        videoId: 'dQw4w9WgXcQ',
        videoIds: ['9bZkp7q19f0', 'dQw4w9WgXcQ', 'M7lc1UVf-VE', 'jNQXAC9IVRw'],
      },
    };
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'playback',
        roomCode: ROOM_CODE,
        revision: 3,
        playlistRevision: 4,
        state: 'playing',
        queueItemId: QUEUE_ITEM_ID,
        positionSeconds: 12.5,
        youtubeVideoId: 'M7lc1UVf-VE',
        youtubeSubIndex: 2,
        observedAtMs: 1_784_262_910_000,
        item,
      }),
    );
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'playback' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toMatchObject({
      youtubeVideoId: 'M7lc1UVf-VE',
      youtubeSubIndex: 2,
      item: { youtubeSubItemCount: 4, youtubeEntrySubIndex: 1 },
    });
    expect(JSON.stringify(payload)).not.toContain('videoIds');
    expect(JSON.stringify(payload)).not.toContain('source');
  });

  it.each(['participant', 'current_api_key', 'another_api_key'])(
    'passes through the bounded caller-relative queue provenance %s',
    async (addedBy) => {
      const rooms = namespace(() =>
        Response.json({
          schemaVersion: 1,
          view: 'queue',
          roomCode: ROOM_CODE,
          playlistRevision: 1,
          currentQueueItemId: QUEUE_ITEM_ID,
          items: [
            {
              queueItemId: QUEUE_ITEM_ID,
              kind: 'youtube',
              name: 'Track',
              addedBy,
            },
          ],
        }),
      );
      const response = await facadeWorker.fetch(
        request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'queue' }),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ items: [{ addedBy }] });
    },
  );

  it('rejects queue items with missing or invalid provenance', async () => {
    const payload = {
      schemaVersion: 1,
      view: 'queue',
      roomCode: ROOM_CODE,
      playlistRevision: 1,
      currentQueueItemId: QUEUE_ITEM_ID,
      items: [
        {
          queueItemId: QUEUE_ITEM_ID,
          kind: 'youtube',
          name: 'Track',
        },
      ],
    };
    const missingRooms = namespace(() => Response.json(payload));
    const missing = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'queue' }),
      { PRO_ROOM_DEVELOPER_ROOMS: missingRooms },
    );
    expect(missing.status).toBe(503);
    await expect(missing.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });

    const invalidRooms = namespace(() =>
      Response.json({
        ...payload,
        items: [{ ...payload.items[0], addedBy: KEY_ID }],
      }),
    );
    const invalid = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'queue' }),
      { PRO_ROOM_DEVELOPER_ROOMS: invalidRooms },
    );
    expect(invalid.status).toBe(503);
    await expect(invalid.json()).resolves.toEqual({ error: 'INVALID_BACKEND_RESPONSE' });
  });

  it('bounds long metadata without splitting a surrogate pair', async () => {
    const longName = `${'a'.repeat(511)}😀${'b'.repeat(1_000)}`;
    const rooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'queue',
        roomCode: ROOM_CODE,
        playlistRevision: 1,
        currentQueueItemId: 'queue_item_000001',
        items: [
          {
            queueItemId: 'queue_item_000001',
            kind: 'audio',
            name: longName,
            addedBy: 'participant',
            title: 't'.repeat(2_048),
            byteLength: 1,
          },
        ],
      }),
    );
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'queue' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { items: Array<{ name: string; title: string }> };
    expect(payload.items[0]?.name).toBe('a'.repeat(511));
    expect(payload.items[0]?.title).toBe('t'.repeat(512));
  });

  it('accepts only the exact internal path and exact projection body', async () => {
    const rooms = namespace(() => Response.json({}));
    const wrongPath = await facadeWorker.fetch(
      new Request('https://developer-api-facade.internal/internal/admin/provision', {
        method: 'POST',
      }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(wrongPath.status).toBe(404);

    const extraField = await facadeWorker.fetch(
      request({
        roomCode: ROOM_CODE,
        keyId: KEY_ID,
        projection: 'room',
        path: '/internal/admin/provision',
      }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(extraField.status).toBe(400);

    const wrongProjection = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'admin' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(wrongProjection.status).toBe(400);
    expect(rooms.get).not.toHaveBeenCalled();
  });

  it('rejects requests carrying browser or caller credentials', async () => {
    const rooms = namespace(() => Response.json({}));
    const credentialHeaders: HeadersInit[] = [
      { authorization: 'Bearer secret' },
      { cookie: 'session=secret' },
      { origin: 'https://attacker.example' },
    ];
    for (const headers of credentialHeaders) {
      const response = await facadeWorker.fetch(
        request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' }, { headers }),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(404);
    }
    expect(rooms.get).not.toHaveBeenCalled();
  });

  it('fails closed on missing bindings, backend failures, and malformed projections', async () => {
    const missing = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' }),
      {},
    );
    expect(missing.status).toBe(503);

    const unavailableRooms = namespace(() =>
      Response.json({ error: 'ROOM_STATE_INVALID' }, { status: 503 }),
    );
    const unavailable = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' }),
      { PRO_ROOM_DEVELOPER_ROOMS: unavailableRooms },
    );
    expect(unavailable.status).toBe(503);

    const malformedRooms = namespace(() =>
      Response.json({
        schemaVersion: 1,
        view: 'playback',
        roomCode: ROOM_CODE,
        revision: 1,
        playlistRevision: 1,
        state: 'playing',
        queueItemId: 'queue_item_000001',
        positionSeconds: -1,
        observedAtMs: Date.now(),
        item: null,
      }),
    );
    const malformed = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'playback' }),
      { PRO_ROOM_DEVELOPER_ROOMS: malformedRooms },
    );
    expect(malformed.status).toBe(503);
  });

  it('passes on that system audio is shared and refuses any other value of that field', async () => {
    const read = (systemAudioShared?: unknown) =>
      facadeWorker.fetch(request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'playback' }), {
        PRO_ROOM_DEVELOPER_ROOMS: namespace(() =>
          Response.json({
            schemaVersion: 1,
            view: 'playback',
            roomCode: ROOM_CODE,
            revision: 1,
            playlistRevision: 1,
            state: 'idle',
            queueItemId: null,
            positionSeconds: 0,
            observedAtMs: Date.now(),
            item: null,
            systemAudioShared,
          }),
        ),
      });
    await expect((await read(true)).json()).resolves.toMatchObject({ systemAudioShared: true });
    await expect((await read()).json()).resolves.not.toHaveProperty('systemAudioShared');
    expect((await read(false)).status).toBe(503);
  });

  it('enforces playback state invariants and string queue identities', async () => {
    const base = {
      schemaVersion: 1,
      view: 'playback',
      roomCode: ROOM_CODE,
      revision: 1,
      playlistRevision: 1,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      observedAtMs: Date.now(),
      item: null,
    };
    for (const payload of [
      { ...base, state: 'idle', positionSeconds: 1 },
      {
        ...base,
        state: 'playing',
        queueItemId: null,
        item: null,
      },
      {
        ...base,
        state: 'paused',
        queueItemId: 1234567890123456,
        item: {
          queueItemId: 1234567890123456,
          kind: 'audio',
          name: 'Music',
          byteLength: 1,
        },
      },
    ]) {
      const rooms = namespace(() => Response.json(payload));
      const response = await facadeWorker.fetch(
        request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'playback' }),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(503);
    }
  });

  it('maps an unavailable or suspended room to the same private 404', async () => {
    const rooms = namespace(() => Response.json({ error: 'ROOM_NOT_FOUND' }, { status: 404 }));
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'room' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'NOT_FOUND' });
  });
});

describe('private Developer API facade room playlists', () => {
  const queueItem = {
    queueItemId: QUEUE_ITEM_ID,
    kind: 'audio',
    name: 'Orchestra.flac',
    addedBy: 'participant',
    byteLength: 4_096,
  };

  function playlistsPayload() {
    return {
      schemaVersion: 1,
      view: 'playlists',
      roomCode: ROOM_CODE,
      playlistRevision: 9,
      activePlaylist: 1,
      playlists: [
        { playlist: 1, active: true, itemCount: 1, byteLength: 4_096 },
        { playlist: 2, active: false, itemCount: 2, byteLength: null },
        { playlist: 3, active: false, itemCount: 0, byteLength: null },
      ],
    };
  }

  function playlistQueuePayload(playlist = 2) {
    return {
      schemaVersion: 1,
      view: 'playlist-queue',
      roomCode: ROOM_CODE,
      playlist,
      active: false,
      playlistRevision: 9,
      currentQueueItemId: null,
      items: [queueItem],
    };
  }

  it('forwards the playlists projection and sanitizes its exact summary', async () => {
    const rooms = namespace(() => Response.json(playlistsPayload()));
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'playlists' }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(playlistsPayload());
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'playlists',
    });
  });

  it('requires a playlist number exactly for the per-playlist queue', async () => {
    const rooms = namespace(() => Response.json(playlistQueuePayload(2)));
    const response = await facadeWorker.fetch(
      request({ roomCode: ROOM_CODE, keyId: KEY_ID, projection: 'playlist-queue', playlist: 2 }),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(playlistQueuePayload(2));
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'playlist-queue',
      playlist: 2,
    });

    for (const body of [
      { roomCode: ROOM_CODE, projection: 'playlist-queue' },
      { roomCode: ROOM_CODE, projection: 'playlist-queue', playlist: 0 },
      { roomCode: ROOM_CODE, projection: 'playlist-queue', playlist: 4 },
      { roomCode: ROOM_CODE, projection: 'playlist-queue', playlist: '2' },
      { roomCode: ROOM_CODE, projection: 'queue', playlist: 2 },
      { roomCode: ROOM_CODE, projection: 'playlists', playlist: 1 },
    ]) {
      const rejected = await facadeWorker.fetch(request(body), {
        PRO_ROOM_DEVELOPER_ROOMS: rooms,
      });
      expect(rejected.status).toBe(400);
    }
    expect(rooms.seen).toHaveLength(1);
  });

  it('fails closed on malformed playlist projections', async () => {
    const summaries = playlistsPayload();
    const queue = playlistQueuePayload(2);
    const cases: Array<{ body: Record<string, unknown>; payload: unknown }> = [
      { body: { projection: 'playlists' }, payload: { ...summaries, private: true } },
      {
        body: { projection: 'playlists' },
        payload: { ...summaries, playlists: summaries.playlists.slice(1) },
      },
      { body: { projection: 'playlists' }, payload: { ...summaries, activePlaylist: 3 } },
      {
        body: { projection: 'playlists' },
        payload: {
          ...summaries,
          playlists: [
            { ...summaries.playlists[0], assetIds: ['private'] },
            ...summaries.playlists.slice(1),
          ],
        },
      },
      {
        body: { projection: 'playlists' },
        payload: {
          ...summaries,
          playlists: [
            { ...summaries.playlists[0], itemCount: 1_001 },
            ...summaries.playlists.slice(1),
          ],
        },
      },
      { body: { projection: 'playlist-queue', playlist: 2 }, payload: { ...queue, playlist: 3 } },
      {
        body: { projection: 'playlist-queue', playlist: 2 },
        payload: { ...queue, currentQueueItemId: QUEUE_ITEM_ID },
      },
      {
        body: { projection: 'playlist-queue', playlist: 2 },
        payload: { ...queue, ownerMemberId: 'private-owner' },
      },
      {
        body: { projection: 'playlist-queue', playlist: 2 },
        payload: { ...queue, items: [queueItem, queueItem] },
      },
    ];
    for (const { body, payload } of cases) {
      const rooms = namespace(() => Response.json(payload));
      const response = await facadeWorker.fetch(
        request({ roomCode: ROOM_CODE, keyId: KEY_ID, ...body }),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(503);
    }
  });

  it('forwards a playlist removal and answers with that playlist queue', async () => {
    const rooms = namespace(() => Response.json(playlistQueuePayload(3)));
    const mutation = { type: 'remove', queueItemId: QUEUE_ITEM_ID, playlist: 3 };
    const response = await facadeWorker.fetch(
      request(
        { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, mutation },
        {},
        '/internal/v1/queue/mutate',
      ),
      { PRO_ROOM_DEVELOPER_ROOMS: rooms },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(playlistQueuePayload(3));
    await expect(rooms.seen[0]!.json()).resolves.toEqual({
      developerAuthorityEpoch: 0,
      roomCode: ROOM_CODE,
      keyId: KEY_ID,
      idempotencyKey: IDEMPOTENCY_KEY,
      mutation,
    });

    // A response for a different playlist, or the active-queue view, is rejected.
    for (const payload of [
      playlistQueuePayload(2),
      {
        schemaVersion: 1,
        view: 'queue',
        roomCode: ROOM_CODE,
        playlistRevision: 9,
        currentQueueItemId: null,
        items: [queueItem],
      },
    ]) {
      const mismatched = namespace(() => Response.json(payload));
      const invalid = await facadeWorker.fetch(
        request(
          { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, mutation },
          {},
          '/internal/v1/queue/mutate',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: mismatched },
      );
      expect(invalid.status).toBe(503);
    }

    for (const playlist of [0, 4, '1', null]) {
      const rejected = await facadeWorker.fetch(
        request(
          {
            roomCode: ROOM_CODE,
            keyId: KEY_ID,
            idempotencyKey: IDEMPOTENCY_KEY,
            mutation: { type: 'remove', queueItemId: QUEUE_ITEM_ID, playlist },
          },
          {},
          '/internal/v1/queue/mutate',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(rejected.status).toBe(400);
    }
    expect(rooms.seen).toHaveLength(1);
  });

  it('forwards play_item with a playlist and the exact switch_playlist command', async () => {
    const rooms = namespace(() =>
      Response.json(
        {
          schemaVersion: 1,
          roomCode: ROOM_CODE,
          commandId: COMMAND_ID,
          status: 'pending',
          createdAtMs: 1_000,
          expiresAtMs: 31_000,
        },
        { status: 202 },
      ),
    );
    const commands = [
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, playlist: 3 },
      { type: 'switch_playlist', playlist: 2 },
    ];
    for (const command of commands) {
      const response = await facadeWorker.fetch(
        request(
          { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, command },
          {},
          '/internal/v1/commands/create',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(response.status).toBe(202);
    }
    const forwarded = await Promise.all(rooms.seen.map((seen) => seen.json()));
    expect(forwarded.map((body) => (body as { command: unknown }).command)).toEqual(commands);

    for (const command of [
      { type: 'switch_playlist' },
      { type: 'switch_playlist', playlist: 4 },
      { type: 'switch_playlist', playlist: 2, extra: true },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, playlist: 0 },
    ]) {
      const rejected = await facadeWorker.fetch(
        request(
          { roomCode: ROOM_CODE, keyId: KEY_ID, idempotencyKey: IDEMPOTENCY_KEY, command },
          {},
          '/internal/v1/commands/create',
        ),
        { PRO_ROOM_DEVELOPER_ROOMS: rooms },
      );
      expect(rejected.status).toBe(400);
    }
    expect(rooms.seen).toHaveLength(commands.length);
  });
});
