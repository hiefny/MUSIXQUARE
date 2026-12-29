import { createProClient } from '../../../scripts/mx/pro.mts';
import { runLine } from '../../../scripts/mx/cli.mts';
import { createMcpHandler } from '../../../scripts/mx/mcp.mts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import developerApiWorker, {
  DeveloperApiRateLimiter,
  deriveDeveloperApiKeyDigest,
  developerApiScopes,
  expireDeveloperApiKeys,
  isDeveloperApiRequestId,
  parseDeveloperApiKey,
} from '../../../cloudflare/developer-api-worker.ts';
import { actions, reads } from '../../../cloudflare/developer-api-catalog.ts';
import { resetWorkerLogForTests } from '../../../cloudflare/worker-log.ts';
import developerApiFacadeWorker from '../../../cloudflare/developer-api-facade-worker.ts';
import { PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS } from '../../../cloudflare/pro-room-media-timing.ts';

const ROOM_CODE = '000001';
const KEY_ID = 'A'.repeat(16);
const KEY_SECRET = 'B'.repeat(43);
const API_KEY = `mxqr_live_${KEY_ID}.${KEY_SECRET}`;
const KEY_PEPPER = 'p'.repeat(32);
const RATE_SECRET = 'r'.repeat(32);
const OBSERVED_AT_MS = 1_784_262_910_000;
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

type KeyRow = {
  key_id: string;
  room_code: string;
  room_generation?: number;
  authority_epoch: number;
  label: string;
  secret_digest: string;
  digest_version: number;
  scope_mask: number;
  status: 'active' | 'revoked';
  created_at: number;
  updated_at: number;
  expires_at: number;
  revoked_at: number | null;
  last_used_hour: number | null;
};

// Service fixtures include storage metadata. The HTTP contract has its own shape.
function publicFields<T extends { schemaVersion: number }>({
  schemaVersion: _schema,
  ...fields
}: T) {
  return fields;
}

function roomPayload() {
  return {
    schemaVersion: 1,
    view: 'room',
    roomCode: ROOM_CODE,
    status: 'active',
    runtime: 'awake',
    revision: 7,
    participantCount: 2,
    controlAvailable: false,
    quota: {
      limitBytes: 1_073_741_824,
      perAssetLimitBytes: 209_715_200,
      usedBytes: 1_024,
      reservedBytes: 0,
    },
  };
}

function playbackPayload() {
  return {
    schemaVersion: 1,
    view: 'playback',
    roomCode: ROOM_CODE,
    revision: 3,
    playlistRevision: 4,
    state: 'playing',
    queueItemId: QUEUE_ITEM_ID,
    positionSeconds: 12.5,
    observedAtMs: OBSERVED_AT_MS,
    item: {
      queueItemId: QUEUE_ITEM_ID,
      kind: 'audio',
      name: 'Orchestra.flac',
      addedBy: 'participant',
      title: 'Orchestra',
      byteLength: 1_024,
    },
  };
}

function youtubePlaybackPayload() {
  return {
    schemaVersion: 1,
    view: 'playback',
    roomCode: ROOM_CODE,
    revision: 5,
    playlistRevision: 6,
    state: 'playing',
    queueItemId: QUEUE_ITEM_ID,
    positionSeconds: 21,
    youtubeVideoId: 'M7lc1UVf-VE',
    youtubeSubIndex: 2,
    observedAtMs: OBSERVED_AT_MS,
    item: {
      queueItemId: QUEUE_ITEM_ID,
      kind: 'youtube',
      name: 'Server playlist',
      addedBy: 'participant',
      youtubeSubItemCount: 4,
      youtubeEntrySubIndex: 1,
    },
  };
}

function queuePayload() {
  return {
    schemaVersion: 1,
    view: 'queue',
    roomCode: ROOM_CODE,
    playlistRevision: 4,
    currentQueueItemId: QUEUE_ITEM_ID,
    items: [playbackPayload().item],
  };
}

function effectsPayload() {
  return {
    schemaVersion: 1,
    view: 'effects',
    roomCode: ROOM_CODE,
    revision: 5,
    updatedAtMs: OBSERVED_AT_MS,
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
    updatedAtMs: OBSERVED_AT_MS,
    repeatMode: 'all',
    shuffleEnabled: true,
  };
}

function commandPayload(
  status: 'pending' | 'dispatched' | 'applied' | 'rejected' | 'expired' = 'pending',
) {
  const createdAtMs = OBSERVED_AT_MS;
  const base = {
    schemaVersion: 1,
    roomCode: ROOM_CODE,
    commandId: COMMAND_ID,
    status,
    createdAtMs,
    expiresAtMs: createdAtMs + 30_000,
  };
  return status === 'applied'
    ? {
        ...base,
        completedAtMs: createdAtMs + 100,
        resultCode: 'applied',
      }
    : base;
}

function uploadPayload() {
  return {
    schemaVersion: 1,
    roomCode: ROOM_CODE,
    assetId: ASSET_ID,
    queueItemId: QUEUE_ITEM_ID,
    byteLength: 4_096,
    uploadExpiresAtMs: OBSERVED_AT_MS + 600_000,
    completionExpiresAtMs: OBSERVED_AT_MS + 900_000,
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
    quota: {
      limitBytes: 1_073_741_824,
      perAssetLimitBytes: 209_715_200,
      usedBytes: 0,
      reservedBytes: 4_096,
    },
  };
}

function uploadCompletionPayload() {
  return {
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
      title: 'Orchestra',
      byteLength: 4_096,
    },
    playlistRevision: 5,
    quota: {
      limitBytes: 1_073_741_824,
      perAssetLimitBytes: 209_715_200,
      usedBytes: 4_096,
      reservedBytes: 0,
    },
  };
}

function jsonResponse(value: unknown, status = 200, headers: HeadersInit = {}): Response {
  return Response.json(value, { status, headers });
}

function limiterNamespace(options: { block?: (name: string) => boolean } = {}) {
  const calls: Array<{ name: string; body: Record<string, unknown> }> = [];
  return {
    calls,
    idFromName: vi.fn((name: string) => name),
    get: vi.fn((name: string) => ({
      fetch: vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        calls.push({ name, body });
        const blocked = options.block?.(name) === true;
        return jsonResponse({
          allowed: !blocked,
          limit: name.startsWith('room:') ? 60 : 120,
          remaining: blocked ? 0 : 59,
          resetAtMs: Date.now() + 60_000,
          retryAfterSeconds: blocked ? 60 : 0,
        });
      }),
    })),
  };
}

function fakeDatabase(row: KeyRow | null, options: { fail?: boolean } = {}) {
  const first = vi.fn(async () => {
    if (options.fail) throw new Error('D1 unavailable');
    return row ? { ...row } : null;
  });
  const run = vi.fn(async () => ({ meta: { changes: 1 } }));
  const prepare = vi.fn((_sql: string) => ({
    bind: vi.fn((..._values: unknown[]) => ({ first, run })),
  }));
  return { prepare, first, run };
}

async function createEnvironment(
  options: {
    row?: KeyRow | null;
    scopeMask?: number;
    status?: 'active' | 'revoked';
    expiresAt?: number;
    dbFail?: boolean;
    limiter?: ReturnType<typeof limiterNamespace>;
    facadePayload?: unknown;
    facadeStatus?: number;
    mode?: string;
    label?: string;
    roomGeneration?: number;
    authorityEpoch?: number;
  } = {},
) {
  const now = Date.now();
  // Fixed pre-V2 credential fixture. Generating this with the verifier would mask a breaking change.
  const digest = 't-WvXWz3W0zg8BS5_vRbRl-hNe2ZlGHHq2vCek5CogE';
  const defaultRow: KeyRow = {
    key_id: KEY_ID,
    room_code: ROOM_CODE,
    room_generation: options.roomGeneration ?? 0,
    authority_epoch: options.authorityEpoch ?? 0,
    label: options.label ?? 'Friend integration',
    secret_digest: digest,
    digest_version: 1,
    scope_mask:
      options.scopeMask ??
      developerApiScopes['room:read'] |
        developerApiScopes['playback:read'] |
        developerApiScopes['queue:read'],
    status: options.status ?? 'active',
    created_at: now - 1_000,
    updated_at: now - 1_000,
    expires_at: options.expiresAt ?? now + 86_400_000,
    revoked_at: options.status === 'revoked' ? now - 100 : null,
    last_used_hour: null,
  };
  const row = options.row === undefined ? defaultRow : options.row;
  const database = fakeDatabase(row, { fail: options.dbFail });
  const limiter = options.limiter ?? limiterNamespace();
  const facadeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' ? input : input.toString()).pathname;
    const body = JSON.parse(String(init?.body || '{}')) as {
      projection?: string;
      mutation?: { type?: string };
    };
    const payload =
      options.facadePayload ??
      (path === '/internal/v1/commands/create'
        ? commandPayload()
        : path === '/internal/v1/commands/status'
          ? commandPayload('applied')
          : path === '/internal/v1/queue-mode/update'
            ? queueModePayload()
            : path === '/internal/v1/media/uploads/create'
              ? uploadPayload()
              : path === '/internal/v1/media/uploads/complete'
                ? uploadCompletionPayload()
                : path === '/internal/v1/queue/mutate'
                  ? queuePayload()
                  : body.projection === 'playback'
                    ? playbackPayload()
                    : body.projection === 'queue'
                      ? queuePayload()
                      : body.projection === 'effects'
                        ? effectsPayloadV2()
                        : body.projection === 'queue-mode'
                          ? queueModePayload()
                          : roomPayload());
    const defaultStatus =
      path === '/internal/v1/commands/create'
        ? 202
        : path === '/internal/v1/media/uploads/create' ||
            path === '/internal/v1/media/uploads/complete' ||
            (path === '/internal/v1/queue/mutate' &&
              (body.mutation?.type === 'add_youtube' ||
                body.mutation?.type === 'add_youtube_batch'))
          ? 201
          : 200;
    return jsonResponse(payload, options.facadeStatus ?? defaultStatus, {
      'X-MXQR-Developer-API-Facade-Version': 'facade-version-1',
    });
  });
  return {
    env: {
      DEVELOPER_API_MODE: options.mode ?? 'canary',
      DEVELOPER_API_CANARY_ROOMS: ROOM_CODE,
      MXQR_DEVELOPER_API_KEY_PEPPER: KEY_PEPPER,
      MXQR_DEVELOPER_API_RATE_SECRET: RATE_SECRET,
      DEVELOPER_API_DB: database,
      DEVELOPER_API_LIMITERS: limiter,
      DEVELOPER_API_FACADE: { fetch: facadeFetch },
      CF_VERSION_METADATA: { id: 'developer-api-version-1' },
    },
    database,
    limiter,
    facadeFetch,
  };
}

function apiRequest(path = `/rooms/${ROOM_CODE}`, options: RequestInit = {}): Request {
  const headers = new Headers(options.headers);
  if (!headers.has('authorization')) headers.set('authorization', `Bearer ${API_KEY}`);
  headers.set('cf-connecting-ip', '203.0.113.10');
  return new Request(`https://api.musixquare.com${path}`, { ...options, headers });
}

async function errorCode(response: Response): Promise<string | undefined> {
  const value = (await response.json()) as { error?: { code?: string } };
  return value.error?.code;
}

describe('Developer API key credentials', () => {
  it.each([
    ['UNAUTHORIZED', 401],
    ['FORBIDDEN', 403],
    ['BACKEND_UNAVAILABLE', 503],
  ] as const)('preserves the final room credential verdict %s', async (code, status) => {
    const current = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      facadePayload: { error: code },
      facadeStatus: status,
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.add`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': IDEMPOTENCY_KEY },
        body: JSON.stringify({ videoId: 'M7lc1UVf-VE', name: 'Credential policy' }),
      }),
      current.env,
    );
    expect(response.status).toBe(status);
    expect(await errorCode(response)).toBe(code);
  });

  it('parses only the exact 96-bit id and 256-bit secret envelope', () => {
    expect(parseDeveloperApiKey(API_KEY)).toEqual({ keyId: KEY_ID, secret: KEY_SECRET });
    expect(parseDeveloperApiKey(`${API_KEY}.extra`)).toBeNull();
    expect(parseDeveloperApiKey(`mxqr_test_${KEY_ID}.${KEY_SECRET}`)).toBeNull();
    expect(parseDeveloperApiKey(`mxqr_live_${KEY_ID.slice(1)}.${KEY_SECRET}`)).toBeNull();
  });

  it('derives the versioned domain-separated HMAC known vector', async () => {
    await expect(deriveDeveloperApiKeyDigest(KEY_PEPPER, KEY_ID, KEY_SECRET)).resolves.toBe(
      't-WvXWz3W0zg8BS5_vRbRl-hNe2ZlGHHq2vCek5CogE',
    );
  });

  it('accepts a 64-character key label as the private actor name and rejects unsafe labels', async () => {
    const actorName = 'A'.repeat(64);
    const accepted = await createEnvironment({
      label: actorName,
      scopeMask: developerApiScopes['queue:write'],
    });
    const acceptedResponse = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.add`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.actor-name-max',
        },
        body: JSON.stringify({ videoId: 'dQw4w9WgXcQ', name: 'Actor test' }),
      }),
      accepted.env,
    );
    expect(acceptedResponse.status).toBe(201);
    expect(JSON.parse(String(accepted.facadeFetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      actorName,
    });

    const unsafe = await createEnvironment({
      label: 'Unsafe\nlabel',
      scopeMask: developerApiScopes['queue:write'],
    });
    const rejected = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.add`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.actor-name-unsafe',
        },
        body: JSON.stringify({ videoId: 'dQw4w9WgXcQ', name: 'Actor test' }),
      }),
      unsafe.env,
    );
    expect(rejected.status).toBe(401);
    expect(await errorCode(rejected)).toBe('UNAUTHORIZED');
    expect(unsafe.facadeFetch).not.toHaveBeenCalled();
  });
});

describe('Developer API key expiry maintenance', () => {
  it('schedules the indexed active-key expiry transition at the cron timestamp', async () => {
    const run = vi.fn(async () => ({ meta: { changes: 2 } }));
    const bind = vi.fn(() => ({ run }));
    const prepare = vi.fn(() => ({ bind }));
    const waits: Promise<unknown>[] = [];

    developerApiWorker.scheduled(
      { scheduledTime: OBSERVED_AT_MS },
      { DEVELOPER_API_DB: { prepare } },
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
    );

    expect(waits).toHaveLength(1);
    await Promise.all(waits);
    expect(prepare).toHaveBeenCalledWith(expect.stringContaining("WHERE status = 'active'"));
    expect(prepare).toHaveBeenCalledWith(expect.stringContaining('revoked_at = expires_at'));
    expect(prepare).toHaveBeenCalledWith(
      expect.stringContaining(
        'updated_at = CASE WHEN updated_at > expires_at THEN updated_at ELSE expires_at END',
      ),
    );
    expect(bind).toHaveBeenCalledWith(OBSERVED_AT_MS);
    // One expiry transition, then one delete for each of the two audit tables.
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('fails the maintenance job closed for invalid timestamps or a missing D1 binding', async () => {
    await expect(expireDeveloperApiKeys({}, OBSERVED_AT_MS)).rejects.toThrow(
      'DEVELOPER_API_DB_MISSING',
    );
    await expect(
      expireDeveloperApiKeys({ DEVELOPER_API_DB: { prepare: vi.fn() } }, Number.NaN),
    ).rejects.toThrow('Invalid Developer API expiry timestamp');
  });

  it('defines a six-hour global cron and an atomic, idempotent natural-expiry audit', () => {
    const config = readFileSync(
      new URL('../../../cloudflare/wrangler.developer-api.toml', import.meta.url),
      'utf8',
    );
    const schema = readFileSync(
      new URL('../../../cloudflare/developer-api.schema.sql', import.meta.url),
      'utf8',
    );
    const generationMigration = readFileSync(
      new URL('../../../cloudflare/developer-api-room-generation.migration.sql', import.meta.url),
      'utf8',
    );

    expect(config).toMatch(/\[triggers\]\s+crons = \["0 \*\/6 \* \* \*"\]/);
    expect(schema).toMatch(
      /idx_mxqr_developer_api_keys_status_expiry[\s\S]*?\(status, expires_at\)/,
    );
    expect(schema).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS idx_mxqr_developer_api_admin_audit_key_expiry[\s\S]*?WHERE action = 'key\.expire'/,
    );
    expect(schema).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS idx_mxqr_developer_api_admin_audit_key_revoke[\s\S]*?WHERE action = 'key\.revoke'/,
    );
    expect(schema).toMatch(
      /CREATE TRIGGER IF NOT EXISTS trg_mxqr_developer_api_keys_natural_expiry_audit[\s\S]*?OLD\.status = 'active'[\s\S]*?NEW\.status = 'revoked'[\s\S]*?NEW\.revoked_at = OLD\.expires_at[\s\S]*?INSERT OR IGNORE INTO mxqr_developer_api_admin_audit/,
    );
    expect(schema).toMatch(
      /CREATE TABLE IF NOT EXISTS mxqr_developer_api_room_generation_tombstones[\s\S]*?PRIMARY KEY \(room_code, room_generation\)/,
    );
    expect(schema).toMatch(
      /mxqr_developer_api_keys[\s\S]*?room_generation INTEGER NOT NULL DEFAULT 0/,
    );
    expect(schema).toMatch(
      /trg_mxqr_developer_api_keys_active_insert[\s\S]*?room_code = NEW\.room_code[\s\S]*?room_generation = NEW\.room_generation/,
    );
    for (const trigger of [
      'trg_mxqr_developer_api_keys_decommissioned_room',
      'trg_mxqr_developer_api_audit_decommissioned_room',
      'trg_mxqr_developer_api_admin_audit_decommissioned_room',
    ]) {
      expect(schema).toContain(`CREATE TRIGGER IF NOT EXISTS ${trigger}`);
    }
    for (const table of [
      'mxqr_developer_api_keys',
      'mxqr_developer_api_audit',
      'mxqr_developer_api_admin_audit',
    ]) {
      expect(generationMigration).toMatch(
        new RegExp(
          `ALTER TABLE ${table}[\\s\\S]*?ADD COLUMN room_generation INTEGER NOT NULL DEFAULT 0`,
        ),
      );
    }
    expect(generationMigration).toContain(
      'CREATE TABLE IF NOT EXISTS mxqr_developer_api_room_generation_tombstones',
    );
    for (const trigger of [
      'trg_mxqr_developer_api_keys_incarnation_immutable',
      'trg_mxqr_developer_api_room_generation_tombstones_monotonic',
      'trg_mxqr_developer_api_room_generation_tombstones_no_delete',
    ]) {
      expect(schema).toContain(`CREATE TRIGGER IF NOT EXISTS ${trigger}`);
      expect(generationMigration).toContain(`CREATE TRIGGER ${trigger}`);
    }
  });
});

describe('Developer API read-only public Worker', () => {
  it('publishes a versioned health envelope without opening API data', async () => {
    const response = await developerApiWorker.fetch(
      new Request('https://api.musixquare.com/health'),
      { CF_VERSION_METADATA: { id: 'api-version-1' } },
    );
    expect(response.status).toBe(200);
    expect(response.headers.has('Musixquare-Version')).toBe(false);
    expect(isDeveloperApiRequestId(response.headers.get('x-request-id'))).toBe(true);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: 'musixquare-developer-api',
      workerVersionId: 'api-version-1',
    });
  });

  it('authenticates a room-bound key and returns a private ETag response', async () => {
    const { env, database, limiter, facadeFetch } = await createEnvironment();
    const waits: Promise<unknown>[] = [];
    const response = await developerApiWorker.fetch(apiRequest(), env, {
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toMatch(/^"mxqr-room-[A-Za-z0-9_-]{43}"$/);
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    expect(response.headers.get('Musixquare-Version')).toBe('2');
    expect(response.headers.get('vary')).toBe('Musixquare-Version');
    expect(response.headers.get('x-mxqr-developer-api-version')).toBe('developer-api-version-1');
    expect(response.headers.get('x-mxqr-developer-api-facade-version')).toBe('facade-version-1');
    expect(isDeveloperApiRequestId(response.headers.get('x-request-id'))).toBe(true);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'room.get',
      data: publicFields(roomPayload()),
    });
    expect(database.first).toHaveBeenCalledTimes(1);
    expect(limiter.calls).toHaveLength(2);
    expect(limiter.calls[0]?.name).toMatch(/^ingress:[A-Za-z0-9_-]{43}$/);
    expect(limiter.calls[0]?.name).not.toContain('203.0.113.10');
    expect(limiter.calls[1]?.name).toBe(`room:${ROOM_CODE}:generation:0`);
    expect(limiter.calls[1]?.body).toEqual({
      operation: 'authenticated-read',
      keyId: KEY_ID,
      roomGeneration: 0,
    });
    expect(facadeFetch).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(facadeFetch.mock.calls)).not.toContain(API_KEY);
    const [facadeInput, facadeInit] = facadeFetch.mock.calls[0]!;
    expect(new URL(String(facadeInput)).pathname).toBe('/internal/v1/read');
    expect(JSON.parse(String(facadeInit?.body))).toEqual({
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'room',
    });
    await Promise.all(waits);
    expect(database.run).toHaveBeenCalledTimes(1);
  });

  it('binds a later-generation key to generation-specific limiter and facade identities', async () => {
    const setup = await createEnvironment({ roomGeneration: 7, authorityEpoch: 11 });
    const response = await developerApiWorker.fetch(apiRequest(), setup.env);

    expect(response.status).toBe(200);
    expect(setup.limiter.calls[1]).toEqual({
      name: `room:${ROOM_CODE}:generation:7`,
      body: {
        operation: 'authenticated-read',
        keyId: KEY_ID,
        roomGeneration: 7,
      },
    });
    const [, facadeInit] = setup.facadeFetch.mock.calls[0]!;
    expect(new Headers(facadeInit?.headers).get('x-mxqr-pro-room-generation')).toBe('7');
    expect(JSON.parse(String(facadeInit?.body))).toEqual({
      roomCode: ROOM_CODE,
      roomGeneration: 7,
      developerAuthorityEpoch: 11,
      keyId: KEY_ID,
      projection: 'room',
    });
  });

  it('authenticates the smoke room key that admin issuance gave No expiry', async () => {
    // No expiry is a 36,525-day (100-year) expiry, issued in room 000001 only.
    const setup = await createEnvironment({ expiresAt: Date.now() + 36_525 * 86_400_000 });
    const response = await developerApiWorker.fetch(apiRequest(), setup.env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'room.get',
      data: publicFields(roomPayload()),
    });
  });

  it('does not enqueue another last-used write when the key was already seen this hour', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-19T06:30:00.000Z'));
    const setup = await createEnvironment();
    const row = (await setup.database.first()) as KeyRow;
    row.last_used_hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    setup.database.first.mockResolvedValue(row);
    setup.database.run.mockClear();
    const waits: Promise<unknown>[] = [];

    const response = await developerApiWorker.fetch(apiRequest(), setup.env, {
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });

    expect(response.status).toBe(200);
    expect(waits).toHaveLength(0);
    expect(setup.database.run).not.toHaveBeenCalled();
  });

  it('supports separate playback and queue scopes and revision ETags', async () => {
    const { env } = await createEnvironment();
    const playback = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/playback`),
      env,
    );
    expect(playback.status).toBe(200);
    expect(playback.headers.get('etag')).toMatch(/^"mxqr-playback-[A-Za-z0-9_-]{43}"$/);
    await expect(playback.json()).resolves.toEqual({
      ok: true,
      command: 'playback.get',
      data: publicFields(playbackPayload()),
    });

    const queue = await developerApiWorker.fetch(apiRequest(`/rooms/${ROOM_CODE}/queue`), env);
    expect(queue.status).toBe(200);
    expect(queue.headers.get('etag')).toMatch(/^"mxqr-queue-[A-Za-z0-9_-]{43}"$/);
    await expect(queue.json()).resolves.toEqual({
      ok: true,
      command: 'queue.get',
      data: publicFields(queuePayload()),
    });
  });

  it('passes through the bounded YouTube manifest summary and current sub-item identity', async () => {
    const setup = await createEnvironment({ facadePayload: youtubePlaybackPayload() });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/playback`),
      setup.env,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'playback.get',
      data: publicFields(youtubePlaybackPayload()),
    });
  });

  it('says that system audio is shared and refuses any other value of that field', async () => {
    const read = async (systemAudioShared: unknown) => {
      const { env } = await createEnvironment({
        facadePayload: { ...playbackPayload(), systemAudioShared },
      });
      return developerApiWorker.fetch(apiRequest(`/rooms/${ROOM_CODE}/playback`), env);
    };
    const shared = await read(true);
    expect(shared.status).toBe(200);
    await expect(shared.json()).resolves.toMatchObject({
      data: { state: 'playing', systemAudioShared: true },
    });
    expect((await read(false)).status).toBe(503);
  });

  it('returns a strictly bounded effects v2 projection through effects:read', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['effects:read'] });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/effects`),
      setup.env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toMatch(/^"mxqr-effects-[A-Za-z0-9_-]{43}"$/);
    expect(response.headers.get('vary')).toBe('Musixquare-Version');
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'audio.getEffects',
      data: publicFields(effectsPayloadV2()),
    });
    expect(JSON.parse(String(setup.facadeFetch.mock.calls[0]?.[1]?.body))).toEqual({
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'effects',
      effectsVersion: 2,
    });

    const playbackOnly = await createEnvironment({
      scopeMask: developerApiScopes['playback:read'],
    });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/effects`),
      playbackOnly.env,
    );
    expect(forbidden.status).toBe(403);
    expect(playbackOnly.facadeFetch).not.toHaveBeenCalled();
  });

  it('rejects public version numbers substituted for the private room schema', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['room:read'],
      facadePayload: { ...roomPayload(), schemaVersion: 2 },
    });
    const response = await developerApiWorker.fetch(apiRequest(), setup.env);
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe('INTERNAL_RESPONSE_INVALID');
  });

  it('rejects a downgraded effects backend response', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['effects:read'],
      facadePayload: effectsPayloadV2(),
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/effects`),
      setup.env,
    );

    expect(response.status).toBe(200);

    const mismatched = await createEnvironment({
      scopeMask: developerApiScopes['effects:read'],
      facadePayload: effectsPayload(),
    });
    const mismatchResponse = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/effects`),
      mismatched.env,
    );
    expect(mismatchResponse.status).toBe(503);
    expect(await errorCode(mismatchResponse)).toBe('INTERNAL_RESPONSE_INVALID');
  });

  it.each(['2', '02', '2.0', 'v2'])(
    'rejects the obsolete effects version header %s',
    async (version) => {
      const setup = await createEnvironment({ scopeMask: developerApiScopes['effects:read'] });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/effects`, {
          headers: { 'x-mxqr-effects-version': version },
        }),
        setup.env,
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message: expect.stringContaining('Remove X-MXQR-Effects-Version'),
          retryable: false,
        },
      });
      expect(setup.database.first).not.toHaveBeenCalled();
      expect(setup.facadeFetch).not.toHaveBeenCalled();
    },
  );

  it('returns repeat and shuffle state through playback:read without exposing shuffle order', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['playback:read'] });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/queue-mode`),
      setup.env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toMatch(/^"mxqr-queue-mode-[A-Za-z0-9_-]{43}"$/);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'queue.getMode',
      data: publicFields(queueModePayload()),
    });
    expect(JSON.parse(String(setup.facadeFetch.mock.calls[0]?.[1]?.body))).toEqual({
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'queue-mode',
    });

    const queueReadOnly = await createEnvironment({
      scopeMask: developerApiScopes['queue:read'],
    });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/queue-mode`),
      queueReadOnly.env,
    );
    expect(forbidden.status).toBe(403);
    expect(queueReadOnly.facadeFetch).not.toHaveBeenCalled();
  });

  it('fails closed when a queue-mode facade response carries private shuffle order', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['playback:read'],
      facadePayload: { ...queueModePayload(), shuffleOrder: [QUEUE_ITEM_ID] },
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/queue-mode`),
      setup.env,
    );
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe('INTERNAL_RESPONSE_INVALID');
  });

  it('fails closed when the effects facade projection is partial or carries private fields', async () => {
    for (const payload of [
      {
        ...effectsPayloadV2(),
        effects: { ...effectsPayloadV2().effects, equalizer: { bandsDb: [0, 0, 0, 0] } },
      },
      {
        ...effectsPayloadV2(),
        effects: { ...effectsPayloadV2().effects, privatePresetId: 'secret' },
      },
      { ...effectsPayloadV2(), revision: -1 },
    ]) {
      const setup = await createEnvironment({
        scopeMask: developerApiScopes['effects:read'],
        facadePayload: payload,
      });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/effects`),
        setup.env,
      );
      expect(response.status).toBe(503);
      expect(await errorCode(response)).toBe('INTERNAL_RESPONSE_INVALID');
    }
  });

  it.each(['participant', 'current_api_key', 'another_api_key'])(
    'returns the bounded caller-relative queue provenance %s without a raw key identifier',
    async (addedBy) => {
      const payload = {
        ...queuePayload(),
        items: [{ ...queuePayload().items[0], addedBy }],
      };
      const { env } = await createEnvironment({ facadePayload: payload });
      const response = await developerApiWorker.fetch(apiRequest(`/rooms/${ROOM_CODE}/queue`), env);

      expect(response.status).toBe(200);
      const value = await response.json();
      expect(value).toEqual({ ok: true, command: 'queue.get', data: publicFields(payload) });
      expect(JSON.stringify(value)).not.toContain(KEY_ID);
    },
  );

  it('rejects missing, invalid, or extra queue provenance', async () => {
    const { addedBy: _addedBy, ...missingProvenance } = queuePayload().items[0];
    for (const item of [
      missingProvenance,
      { ...queuePayload().items[0], addedBy: KEY_ID },
      { ...queuePayload().items[0], addedBy: 'current_api_key', keyId: KEY_ID },
    ]) {
      const invalid = await createEnvironment({
        facadePayload: { ...queuePayload(), items: [item] },
      });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/queue`),
        invalid.env,
      );
      expect(response.status).toBe(503);
      const errorPayload = await response.json();
      expect(errorPayload).toMatchObject({ error: { code: 'INTERNAL_RESPONSE_INVALID' } });
      expect(JSON.stringify(errorPayload)).not.toContain(KEY_ID);
    }
  });

  it('sends the documented rate limit headers with successes and 429 only', async () => {
    const names = ['ratelimit-limit', 'ratelimit-remaining', 'ratelimit-reset', 'retry-after'];
    const headersOf = (response: Response) => names.map((name) => response.headers.get(name));
    vi.useFakeTimers({ toFake: ['Date'] });

    const setup = await createEnvironment();
    const read = await developerApiWorker.fetch(apiRequest(), setup.env);
    expect(read.status).toBe(200);
    expect(headersOf(read)).toEqual(['60', '59', '60', null]);
    const unchanged = await developerApiWorker.fetch(
      apiRequest(undefined, { headers: { 'if-none-match': read.headers.get('etag') ?? '' } }),
      setup.env,
    );
    expect(unchanged.status).toBe(304);
    expect(headersOf(unchanged)).toEqual(['60', '59', '60', null]);

    const limited = await developerApiWorker.fetch(
      apiRequest(),
      (
        await createEnvironment({
          limiter: limiterNamespace({ block: (name) => name.startsWith('room:') }),
        })
      ).env,
    );
    expect(limited.status).toBe(429);
    expect(headersOf(limited)).toEqual(['60', '0', '60', '60']);

    const forbidden = await developerApiWorker.fetch(
      apiRequest(),
      (await createEnvironment({ scopeMask: developerApiScopes['queue:read'] })).env,
    );
    expect(forbidden.status).toBe(403);
    expect(headersOf(forbidden)).toEqual([null, null, null, null]);
  });

  it('returns 304 for the current projection ETag without a body', async () => {
    const { env, facadeFetch } = await createEnvironment();
    const initial = await developerApiWorker.fetch(apiRequest(), env);
    const etag = initial.headers.get('etag');
    if (!etag) throw new Error('missing ETag');
    const response = await developerApiWorker.fetch(
      apiRequest(undefined, { headers: { 'if-none-match': etag, 'musixquare-version': '2' } }),
      env,
    );
    expect(response.status).toBe(304);
    expect(response.body).toBeNull();
    expect(response.headers.get('etag')).toBe(etag);
    expect(response.headers.get('Musixquare-Version')).toBe('2');
    expect(response.headers.get('vary')).toBe('Musixquare-Version');
    expect(facadeFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a weak validator', (etag: string) => `W/${etag}`],
    ['a validator list', (etag: string) => ` "unrelated" , W/${etag} `],
  ])('returns 304 when If-None-Match contains %s for the current projection', async (_, header) => {
    const { env } = await createEnvironment();
    const initial = await developerApiWorker.fetch(apiRequest(), env);
    const etag = initial.headers.get('etag');
    if (!etag) throw new Error('missing ETag');

    const response = await developerApiWorker.fetch(
      apiRequest(undefined, { headers: { 'if-none-match': header(etag) } }),
      env,
    );

    expect(response.status).toBe(304);
    expect(response.body).toBeNull();
    expect(response.headers.get('etag')).toBe(etag);
  });

  it('does not match a malformed or stale If-None-Match validator', async () => {
    const { env } = await createEnvironment();
    const malformed = await developerApiWorker.fetch(
      apiRequest(undefined, { headers: { 'if-none-match': 'W/ "mxqr-room-stale"' } }),
      env,
    );
    const stale = await developerApiWorker.fetch(
      apiRequest(undefined, { headers: { 'if-none-match': 'W/"mxqr-room-stale"' } }),
      env,
    );

    expect(malformed.status).toBe(200);
    expect(stale.status).toBe(200);
  });

  it('answers a read whose If-None-Match is too long as if it had none', async () => {
    const { env } = await createEnvironment();
    const initial = await developerApiWorker.fetch(apiRequest(), env);
    const etag = initial.headers.get('etag');
    if (!etag) throw new Error('missing ETag');

    const response = await developerApiWorker.fetch(
      apiRequest(undefined, {
        headers: { 'if-none-match': [etag, etag, etag].join(', ') },
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toBe(etag);
    await expect(response.json()).resolves.toMatchObject({ ok: true, command: 'room.get' });
  });

  it('changes ETags whenever a response representation changes without a revision bump', async () => {
    const playbackSetup = await createEnvironment({
      facadePayload: { ...playbackPayload(), observedAtMs: OBSERVED_AT_MS },
    });
    const firstPlayback = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/playback`),
      playbackSetup.env,
    );
    const firstPlaybackEtag = firstPlayback.headers.get('etag');
    playbackSetup.env.DEVELOPER_API_FACADE.fetch = vi.fn(async () =>
      jsonResponse({ ...playbackPayload(), observedAtMs: OBSERVED_AT_MS + 1 }),
    );
    const changedPlayback = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/playback`, {
        headers: { 'if-none-match': firstPlaybackEtag || '' },
      }),
      playbackSetup.env,
    );
    expect(changedPlayback.status).toBe(200);
    expect(changedPlayback.headers.get('etag')).not.toBe(firstPlaybackEtag);

    const secondQueueItem = {
      queueItemId: '123e4567-e89b-42d3-a456-426614174001',
      kind: 'youtube',
      name: 'Second item',
      addedBy: 'participant',
    };
    const queueSetup = await createEnvironment({
      facadePayload: {
        ...queuePayload(),
        currentQueueItemId: secondQueueItem.queueItemId,
        items: [...queuePayload().items, secondQueueItem],
      },
    });
    const firstQueue = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/queue`),
      queueSetup.env,
    );
    const firstQueueEtag = firstQueue.headers.get('etag');
    queueSetup.env.DEVELOPER_API_FACADE.fetch = vi.fn(async () =>
      jsonResponse({
        ...queuePayload(),
        currentQueueItemId: QUEUE_ITEM_ID,
        items: [...queuePayload().items, secondQueueItem],
      }),
    );
    const changedQueue = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/queue`, {
        headers: { 'if-none-match': firstQueueEtag || '' },
      }),
      queueSetup.env,
    );
    expect(changedQueue.status).toBe(200);
    expect(changedQueue.headers.get('etag')).not.toBe(firstQueueEtag);
  });

  it('uses one indistinguishable 401 contract for unknown, wrong, revoked, and expired keys', async () => {
    const cases: Array<{ env: Awaited<ReturnType<typeof createEnvironment>>['env']; key: string }> =
      [];
    cases.push({ env: (await createEnvironment({ row: null })).env, key: API_KEY });
    cases.push({
      env: (await createEnvironment()).env,
      key: `mxqr_live_${KEY_ID}.${'C'.repeat(43)}`,
    });
    cases.push({ env: (await createEnvironment({ status: 'revoked' })).env, key: API_KEY });
    cases.push({
      env: (await createEnvironment({ expiresAt: Date.now() - 1 })).env,
      key: API_KEY,
    });

    for (const entry of cases) {
      const response = await developerApiWorker.fetch(
        apiRequest(undefined, { headers: { authorization: `Bearer ${entry.key}` } }),
        entry.env,
      );
      expect(response.status).toBe(401);
      expect(await errorCode(response)).toBe('UNAUTHORIZED');
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('does not positively cache a key after it is revoked', async () => {
    const setup = await createEnvironment();
    const first = await developerApiWorker.fetch(apiRequest(), setup.env);
    expect(first.status).toBe(200);
    const row = await setup.database.first();
    if (!row) throw new Error('missing test row');
    row.status = 'revoked';
    row.revoked_at = Date.now();
    setup.database.first.mockResolvedValue(row);
    const second = await developerApiWorker.fetch(apiRequest(), setup.env);
    expect(second.status).toBe(401);
    expect(setup.database.first).toHaveBeenCalledTimes(3);
  });

  it('fails closed on D1 errors before calling the facade', async () => {
    const { env, facadeFetch } = await createEnvironment({ dbFail: true });
    const response = await developerApiWorker.fetch(apiRequest(), env);
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe('BACKEND_UNAVAILABLE');
    expect(facadeFetch).not.toHaveBeenCalled();
  });

  describe('logs of a failed request', () => {
    async function warningsOf(env: object, request = apiRequest()) {
      resetWorkerLogForTests();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      warn.mockClear();
      const waiting: Promise<unknown>[] = [];
      try {
        const response = await developerApiWorker.fetch(request, env, {
          waitUntil: (task) => waiting.push(task),
        });
        await Promise.all(waiting);
        const calls = warn.mock.calls.map((call) => [...call]);
        const text = JSON.stringify(calls);
        for (const secret of [API_KEY, KEY_ID, ROOM_CODE, '203.0.113.10', 'private']) {
          expect(text).not.toContain(secret);
        }
        return { calls, response, requestId: response.headers.get('x-request-id') };
      } finally {
        warn.mockRestore();
      }
    }

    it('names a failing key database and the request number that the caller sees', async () => {
      const { env } = await createEnvironment({ dbFail: true });
      const { calls, response, requestId } = await warningsOf(env);
      expect(response.status).toBe(503);
      const answer = (await response.json()) as { error: { requestId: string } };
      expect(requestId).toBe(answer.error.requestId);
      expect(calls).toEqual([
        [
          '[Developer API] Dependency failed',
          { dependency: 'key_database', status: null, reason: 'Error' },
        ],
        [
          '[Developer API] Request failed',
          { requestId, operation: 'room.get', code: 'BACKEND_UNAVAILABLE' },
        ],
      ]);
    });

    it('names a facade that fails, answers wrongly or does not exist', async () => {
      const operation = 'room.get';
      const failing = (facade: unknown) =>
        createEnvironment().then(({ env }) => warningsOf({ ...env, DEVELOPER_API_FACADE: facade }));
      const lost = await failing({
        fetch: async () => {
          throw new Error('Network connection lost.');
        },
      });
      expect(lost.calls).toEqual([
        [
          '[Developer API] Dependency failed',
          { dependency: 'facade', status: null, reason: 'network_lost' },
        ],
        [
          '[Developer API] Request failed',
          { requestId: lost.requestId, operation, code: 'BACKEND_UNAVAILABLE' },
        ],
      ]);
      const refused = await failing({
        fetch: async () => jsonResponse({ error: 'private text' }, 500),
      });
      expect(refused.calls[0]).toEqual([
        '[Developer API] Dependency failed',
        { dependency: 'facade', status: 500, reason: 'unexpected_answer' },
      ]);
      const invalid = await failing({ fetch: async () => jsonResponse({ private: true }) });
      expect(invalid.calls).toEqual([
        [
          '[Developer API] Request failed',
          { requestId: invalid.requestId, operation, code: 'INTERNAL_RESPONSE_INVALID' },
        ],
      ]);
      const missing = await failing(undefined);
      expect(missing.calls[0]).toEqual([
        '[Developer API] Dependency failed',
        { dependency: 'facade', status: null, reason: 'not_configured' },
      ]);
    });

    it('names a limiter that does not answer', async () => {
      const { env } = await createEnvironment();
      const { calls } = await warningsOf({
        ...env,
        DEVELOPER_API_LIMITERS: {
          idFromName: (name: string) => name,
          get: () => ({ fetch: async () => jsonResponse({ error: 'private' }, 503) }),
        },
      });
      expect(calls.map(([, fields]) => fields)).toEqual([
        { dependency: 'rate_limiter', status: 503, reason: 'unexpected_answer' },
        expect.objectContaining({ code: 'API_NOT_CONFIGURED' }),
      ]);
    });

    it('logs nothing for an answer that is no failure or a mode that is off', async () => {
      const { env } = await createEnvironment();
      expect((await warningsOf(env)).calls).toEqual([]);
      const unauthorized = apiRequest(undefined, { headers: { authorization: 'Bearer nothing' } });
      expect((await warningsOf(env, unauthorized)).calls).toEqual([]);
      expect((await warningsOf({ ...env, DEVELOPER_API_MODE: 'off' })).calls).toEqual([]);
    });
  });

  it('fails closed on malformed scope, expiry, and revocation rows', async () => {
    const now = Date.now();
    const base = (await createEnvironment()).database.first.mock.results;
    expect(base).toEqual([]);
    for (const mutation of [
      { scope_mask: 0 },
      { scope_mask: 256 },
      { scope_mask: 4_294_967_297 },
      { scope_mask: 1.5 },
      { expires_at: null },
      { expires_at: now - 2_000, created_at: now - 1_000 },
      { authority_epoch: null },
      { authority_epoch: -1 },
      { authority_epoch: 1.5 },
      { last_used_hour: -1 },
      { last_used_hour: 1.5 },
      { status: 'active', revoked_at: now },
      { status: 'revoked', revoked_at: null },
    ]) {
      const valid = await createEnvironment();
      const row = (await valid.database.first()) as KeyRow;
      // These fixtures intentionally model malformed, untyped D1 rows at the
      // Worker boundary, so they must not satisfy the valid KeyRow contract.
      valid.database.first.mockResolvedValue({ ...row, ...mutation } as unknown as KeyRow);
      const response = await developerApiWorker.fetch(apiRequest(), valid.env);
      expect(response.status).toBe(401);
      expect(await errorCode(response)).toBe('UNAUTHORIZED');
    }
  });

  it('rejects a principal when room authority advances after D1 authentication', async () => {
    const staleResponse = { error: 'DEVELOPER_API_AUTHORITY_STALE' };
    const read = await createEnvironment({
      authorityEpoch: 7,
      facadePayload: staleResponse,
      facadeStatus: 409,
    });
    const readResponse = await developerApiWorker.fetch(apiRequest(), read.env);

    expect(readResponse.status).toBe(409);
    await expect(readResponse.json()).resolves.toMatchObject({
      error: {
        code: 'DEVELOPER_API_AUTHORITY_STALE',
        message:
          'The room authority changed after this key was issued. Request a new key from contact@musixquare.com.',
      },
    });
    expect(JSON.parse(String(read.facadeFetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 7,
      keyId: KEY_ID,
    });

    const command = await createEnvironment({
      authorityEpoch: 7,
      scopeMask: developerApiScopes['playback:control'],
      facadePayload: staleResponse,
      facadeStatus: 409,
      mode: 'enabled',
    });
    const commandResponse = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.play`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.authority-stale-0001',
        },
        body: JSON.stringify({}),
      }),
      command.env,
    );

    expect(commandResponse.status).toBe(409);
    expect(await errorCode(commandResponse)).toBe('DEVELOPER_API_AUTHORITY_STALE');
    expect(JSON.parse(String(command.facadeFetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 7,
      keyId: KEY_ID,
    });
  });

  it('tells a refused reorder that its list may be wrong and not only outdated', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      facadePayload: { error: 'PLAYLIST_REVISION_CONFLICT' },
      facadeStatus: 409,
      mode: 'enabled',
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.reorder`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-reorder-0002',
        },
        body: JSON.stringify({ basePlaylistRevision: 4, queueItemIds: [QUEUE_ITEM_ID] }),
      }),
      setup.env,
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: 'PLAYLIST_REVISION_CONFLICT',
        message:
          'The playlist changed, or queueItemIds does not list exactly its current items. Read the queue again and send its revision with the complete order.',
        retryable: false,
      },
    });
  });

  it('hides room existence across room binding and enforces same-room scopes', async () => {
    const mismatch = await createEnvironment();
    const otherRoom = await developerApiWorker.fetch(apiRequest('/rooms/000000'), mismatch.env);
    expect(otherRoom.status).toBe(404);
    expect(await errorCode(otherRoom)).toBe('NOT_FOUND');
    expect(mismatch.facadeFetch).not.toHaveBeenCalled();

    const noQueueScope = await createEnvironment({ scopeMask: developerApiScopes['room:read'] });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/queue`),
      noQueueScope.env,
    );
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('FORBIDDEN');
    expect(noQueueScope.facadeFetch).not.toHaveBeenCalled();
  });

  it('keeps write routes closed in read-only mode before authentication', async () => {
    const { env, database, facadeFetch } = await createEnvironment({ mode: 'read-only' });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.play`, { method: 'POST' }),
      env,
    );
    expect(response.status).toBe(404);
    expect(database.first).not.toHaveBeenCalled();
    expect(facadeFetch).not.toHaveBeenCalled();
  });

  it('adds YouTube queue items through the queue-write scope and dedicated limiter', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const item = {
      videoId: 'dQw4w9WgXcQ',
      name: 'Never Gonna Give You Up',
      title: 'Never Gonna Give You Up',
      artist: 'Rick Astley',
    };
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.add`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-add-0001',
        },
        body: JSON.stringify(item),
      }),
      setup.env,
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'queue.add',
      data: publicFields(queuePayload()),
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-queue-write',
    ]);
    expect(setup.facadeFetch).toHaveBeenCalledTimes(1);
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/queue/mutate');
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      actorName: 'Friend integration',
      idempotencyKey: 'request.queue-add-0001',
      mutation: { type: 'add_youtube', ...item },
    });

    const readOnlyKey = await createEnvironment({ scopeMask: developerApiScopes['queue:read'] });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.add`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-add-0002',
        },
        body: JSON.stringify(item),
      }),
      readOnlyKey.env,
    );
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('FORBIDDEN');
    expect(readOnlyKey.facadeFetch).not.toHaveBeenCalled();
  });

  it('atomically adds a bounded YouTube batch through one queue write and audit event', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const waits: Promise<unknown>[] = [];
    const items = [
      { videoId: 'dQw4w9WgXcQ', name: 'First', title: 'First title' },
      {
        videoId: 'M7lc1UVf-VE',
        playlistId: 'PL1234567890',
        name: 'Second',
        artist: 'Second artist',
      },
    ];
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.addBatch`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-batch-0001',
        },
        body: JSON.stringify({ items }),
      }),
      setup.env,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'queue.addBatch',
      data: publicFields(queuePayload()),
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-queue-write',
    ]);
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/queue/mutate');
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      actorName: 'Friend integration',
      idempotencyKey: 'request.queue-batch-0001',
      mutation: { type: 'add_youtube_batch', items },
    });

    await Promise.all(waits);
    const auditIndex = setup.database.prepare.mock.calls.findIndex(([sql]) =>
      String(sql).includes('INSERT INTO mxqr_developer_api_audit'),
    );
    const auditStatement = setup.database.prepare.mock.results[auditIndex]?.value;
    expect(auditStatement.bind).toHaveBeenCalledWith(
      expect.stringMatching(/^req_/),
      KEY_ID,
      ROOM_CODE,
      0,
      'queue.add_youtube_batch',
      'applied',
      201,
      expect.any(Number),
    );
  });

  it('collapses repeated playlist aggregates while preserving every ordered video ID', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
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

    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.addBatch`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-batch-playlist-dedupe',
        },
        body: JSON.stringify({ items }),
      }),
      setup.env,
    );

    expect(response.status).toBe(201);
    expect(setup.facadeFetch).toHaveBeenCalledTimes(1);
    const [, init] = setup.facadeFetch.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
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

  it('accepts one complete playlist manifest beyond the former 64-KiB request bound', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const videoIds = [...Array.from({ length: 4_999 }, () => 'dQw4w9WgXcQ'), 'M7lc1UVf-VE'];
    const item = {
      videoId: 'M7lc1UVf-VE',
      videoIds,
      playlistId: 'PL_LARGE_MANIFEST',
      name: 'Large playlist manifest',
    };
    const body = JSON.stringify(item);
    expect(new TextEncoder().encode(body).byteLength).toBeGreaterThan(64 * 1024);
    expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(128 * 1024);

    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.add`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-large-manifest',
        },
        body,
      }),
      setup.env,
    );

    expect(response.status).toBe(201);
    const forwarded = JSON.parse(String(setup.facadeFetch.mock.calls[0]?.[1]?.body));
    expect(forwarded.mutation).toEqual({ type: 'add_youtube', ...item });
  });

  it('rejects an empty, oversized, malformed, or unscoped YouTube batch before forwarding', async () => {
    const invalidBodies = [
      { items: [] },
      {
        items: Array.from({ length: 101 }, (_, index) => ({
          videoId: 'dQw4w9WgXcQ',
          name: `Track ${index}`,
        })),
      },
      {
        items: Array.from({ length: 100 }, (_, index) => ({
          videoId: 'dQw4w9WgXcQ',
          name: `${index}`.padEnd(513, 'N'),
          title: 'T'.repeat(513),
        })),
      },
      {
        items: [
          { videoId: 'dQw4w9WgXcQ', name: 'Valid' },
          { videoId: 'invalid', name: 'Invalid' },
        ],
      },
      { items: [{ videoId: 'dQw4w9WgXcQ', name: 'Valid', unexpected: true }] },
      {
        items: [
          {
            videoId: 'dQw4w9WgXcQ',
            videoIds: ['dQw4w9WgXcQ'],
            name: 'Manifest without playlist',
          },
        ],
      },
      {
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
    expect(new TextEncoder().encode(JSON.stringify(invalidBodies[2])).byteLength).toBeGreaterThan(
      64 * 1024,
    );
    for (const [index, body] of invalidBodies.entries()) {
      const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/commands/queue.addBatch`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': `request.queue-batch-invalid-${index}`,
          },
          body: JSON.stringify(body),
        }),
        setup.env,
      );
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe('INVALID_REQUEST');
      expect(setup.facadeFetch).not.toHaveBeenCalled();
    }

    const unscoped = await createEnvironment({ scopeMask: developerApiScopes['queue:read'] });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.addBatch`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-batch-unscoped',
        },
        body: JSON.stringify({
          items: [{ videoId: 'dQw4w9WgXcQ', name: 'Forbidden' }],
        }),
      }),
      unscoped.env,
    );
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('FORBIDDEN');
    expect(unscoped.facadeFetch).not.toHaveBeenCalled();
  });

  it('allows a valid dense 100-item batch to gain its private authentication envelope', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const items = Array.from({ length: 100 }, (_, index) => ({
      videoId: 'dQw4w9WgXcQ',
      name: `${index}`.padEnd(304, 'N'),
      title: 'T'.repeat(304),
    }));
    const publicBody = JSON.stringify({ items });
    expect(new TextEncoder().encode(publicBody).byteLength).toBeLessThanOrEqual(64 * 1024);

    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.addBatch`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-batch-boundary',
        },
        body: publicBody,
      }),
      setup.env,
    );
    expect(response.status).toBe(201);
    const forwarded = String(setup.facadeFetch.mock.calls[0]?.[1]?.body);
    expect(new TextEncoder().encode(forwarded).byteLength).toBeGreaterThan(64 * 1024);
  });

  it('removes and reorders queue items through canonical mutation envelopes', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const removed = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.remove`, {
        method: 'POST',
        body: JSON.stringify({ queueItemId: QUEUE_ITEM_ID }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-remove-0001',
        },
      }),
      setup.env,
    );
    expect(removed.status).toBe(200);
    await expect(removed.json()).resolves.toEqual({
      ok: true,
      command: 'queue.remove',
      data: publicFields(queuePayload()),
    });

    const reordered = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.reorder`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-reorder-0001',
        },
        body: JSON.stringify({ basePlaylistRevision: 4, queueItemIds: [QUEUE_ITEM_ID] }),
      }),
      setup.env,
    );
    expect(reordered.status).toBe(200);
    await expect(reordered.json()).resolves.toEqual({
      ok: true,
      command: 'queue.reorder',
      data: publicFields(queuePayload()),
    });

    expect(setup.facadeFetch).toHaveBeenCalledTimes(2);
    const forwarded = setup.facadeFetch.mock.calls.map(([input, init]) => ({
      path: new URL(String(input)).pathname,
      body: JSON.parse(String(init?.body)),
    }));
    expect(forwarded).toEqual([
      {
        path: '/internal/v1/queue/mutate',
        body: {
          keyId: KEY_ID,
          roomCode: ROOM_CODE,
          roomGeneration: 0,
          developerAuthorityEpoch: 0,
          idempotencyKey: 'request.queue-remove-0001',
          mutation: { type: 'remove', queueItemId: QUEUE_ITEM_ID },
        },
      },
      {
        path: '/internal/v1/queue/mutate',
        body: {
          keyId: KEY_ID,
          roomCode: ROOM_CODE,
          roomGeneration: 0,
          developerAuthorityEpoch: 0,
          idempotencyKey: 'request.queue-reorder-0001',
          mutation: {
            type: 'reorder',
            basePlaylistRevision: 4,
            queueItemIds: [QUEUE_ITEM_ID],
          },
        },
      },
    ]);
  });

  it('clears the queue atomically with queue-write scope, idempotency, rate, and audit controls', async () => {
    const setup = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const waits: Promise<unknown>[] = [];
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clear`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-0001',
        },
      }),
      setup.env,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'queue.clear',
      data: publicFields(queuePayload()),
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-queue-write',
    ]);
    expect(setup.facadeFetch).toHaveBeenCalledTimes(1);
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/queue/mutate');
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      idempotencyKey: 'request.queue-clear-0001',
      mutation: { type: 'clear' },
    });

    await Promise.all(waits);
    const auditIndex = setup.database.prepare.mock.calls.findIndex(([sql]) =>
      String(sql).includes('INSERT INTO mxqr_developer_api_audit'),
    );
    expect(auditIndex).toBeGreaterThanOrEqual(0);
    const auditStatement = setup.database.prepare.mock.results[auditIndex]?.value;
    expect(auditStatement.bind).toHaveBeenCalledWith(
      expect.stringMatching(/^req_/),
      KEY_ID,
      ROOM_CODE,
      0,
      'queue.clear',
      'applied',
      200,
      expect.any(Number),
    );
  });

  it('clears only caller-owned queue items with queue-write rate, idempotency, and audit controls', async () => {
    const payload = {
      ...queuePayload(),
      items: [{ ...queuePayload().items[0], addedBy: 'participant' }],
    };
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      facadePayload: payload,
    });
    const waits: Promise<unknown>[] = [];
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clearOwned`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-owned-0001',
        },
      }),
      setup.env,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'queue.clearOwned',
      data: publicFields(payload),
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-queue-write',
    ]);
    expect(setup.facadeFetch).toHaveBeenCalledTimes(1);
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/queue/mutate');
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      idempotencyKey: 'request.queue-clear-owned-0001',
      mutation: { type: 'clear_owned' },
    });
    expect(JSON.stringify(setup.facadeFetch.mock.calls)).not.toContain(API_KEY);

    await Promise.all(waits);
    const auditIndex = setup.database.prepare.mock.calls.findIndex(([sql]) =>
      String(sql).includes('INSERT INTO mxqr_developer_api_audit'),
    );
    expect(auditIndex).toBeGreaterThanOrEqual(0);
    const auditStatement = setup.database.prepare.mock.results[auditIndex]?.value;
    expect(auditStatement.bind).toHaveBeenCalledWith(
      expect.stringMatching(/^req_/),
      KEY_ID,
      ROOM_CODE,
      0,
      'queue.clear_owned',
      'applied',
      200,
      expect.any(Number),
    );
  });

  it('preserves the stable 409 contract when an owned clear exhausts room revisions', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      facadePayload: { error: 'ROOM_STATE_CAPACITY_EXCEEDED' },
      facadeStatus: 409,
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clearOwned`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-owned-overflow',
        },
      }),
      setup.env,
    );

    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe('ROOM_STATE_CAPACITY_EXCEEDED');
  });

  it('fails closed for unauthorized, unscoped, rate-limited, non-idempotent, or unconfirmed owned clears', async () => {
    const unauthorizedSetup = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
    });
    const unauthorized = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clearOwned`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer mxqr_live_${KEY_ID}.${'C'.repeat(43)}`,
          'idempotency-key': 'request.queue-clear-owned-0002',
        },
      }),
      unauthorizedSetup.env,
    );
    expect(unauthorized.status).toBe(401);
    expect(await errorCode(unauthorized)).toBe('UNAUTHORIZED');
    expect(unauthorizedSetup.facadeFetch).not.toHaveBeenCalled();

    const noScope = await createEnvironment({ scopeMask: developerApiScopes['queue:read'] });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clearOwned`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-owned-0003',
        },
      }),
      noScope.env,
    );
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('FORBIDDEN');
    expect(noScope.facadeFetch).not.toHaveBeenCalled();

    const missingKey = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const missing = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clearOwned`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      }),
      missingKey.env,
    );
    expect(missing.status).toBe(400);
    expect(await errorCode(missing)).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(missingKey.facadeFetch).not.toHaveBeenCalled();

    const bodyful = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const invalidBody = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clearOwned`, {
        method: 'POST',
        headers: {
          'content-length': '0',
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-owned-0004',
        },
        body: '{}',
      }),
      bodyful.env,
    );
    expect(invalidBody.status).toBe(400);
    expect(await errorCode(invalidBody)).toBe('INVALID_REQUEST');
    expect(bodyful.database.first).toHaveBeenCalledOnce();
    expect(bodyful.facadeFetch).not.toHaveBeenCalled();

    const limiter = limiterNamespace({
      block: (name) => name === `room:${ROOM_CODE}:generation:0`,
    });
    const rateLimited = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      limiter,
    });
    const limited = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clearOwned`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-owned-0005',
        },
      }),
      rateLimited.env,
    );
    expect(limited.status).toBe(429);
    expect(await errorCode(limited)).toBe('RATE_LIMITED');
    expect(rateLimited.facadeFetch).not.toHaveBeenCalled();
  });

  it('rejects queue clear without queue-write scope, idempotency, or explicit confirmation', async () => {
    const noScope = await createEnvironment({ scopeMask: developerApiScopes['queue:read'] });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clear`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-0002',
        },
      }),
      noScope.env,
    );
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('FORBIDDEN');
    expect(noScope.facadeFetch).not.toHaveBeenCalled();

    const missingIdempotency = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
    });
    const missing = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clear`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      }),
      missingIdempotency.env,
    );
    expect(missing.status).toBe(400);
    expect(await errorCode(missing)).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(missingIdempotency.facadeFetch).not.toHaveBeenCalled();

    const withBody = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const invalidBody = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clear`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-0003',
        },
        body: '{}',
      }),
      withBody.env,
    );
    expect(invalidBody.status).toBe(400);
    expect(await errorCode(invalidBody)).toBe('INVALID_REQUEST');
    expect(withBody.database.first).toHaveBeenCalledOnce();
    expect(withBody.facadeFetch).not.toHaveBeenCalled();

    const forgedLength = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
    });
    const forgedLengthBody = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clear`, {
        method: 'POST',
        headers: {
          'content-length': '0',
          'content-type': 'application/json',
          'idempotency-key': 'request.queue-clear-0004',
        },
        body: '{}',
      }),
      forgedLength.env,
    );
    expect(forgedLengthBody.status).toBe(400);
    expect(await errorCode(forgedLengthBody)).toBe('INVALID_REQUEST');
    expect(forgedLength.database.first).toHaveBeenCalledOnce();
    expect(forgedLength.facadeFetch).not.toHaveBeenCalled();

    const emptyStream = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
    });
    const zeroByteStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    });
    const emptyStreamResponse = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.clear`, {
        method: 'POST',
        headers: {
          'content-length': '0',
          'idempotency-key': 'request.queue-clear-0005',
        },
        body: zeroByteStream,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
      emptyStream.env,
    );
    expect(emptyStreamResponse.status).toBe(400);
    expect(emptyStream.facadeFetch).not.toHaveBeenCalled();
  });

  it('reserves and completes direct uploads through media and queue scopes without proxying bytes', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
    });
    const media = {
      name: 'Orchestra.flac',
      byteLength: 4_096,
      mime: 'audio/flac',
      title: 'Orchestra',
    };
    const reserved = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.beginUpload`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.upload-reserve-0001',
        },
        body: JSON.stringify(media),
      }),
      setup.env,
    );
    expect(reserved.status).toBe(201);
    await expect(reserved.json()).resolves.toEqual({
      ok: true,
      command: 'media.beginUpload',
      data: publicFields(uploadPayload()),
    });
    expect(uploadPayload().upload.headers['content-length']).toBe(String(media.byteLength));

    const completed = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.completeUpload`, {
        method: 'POST',
        body: JSON.stringify({ assetId: ASSET_ID }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.upload-complete-0001',
        },
      }),
      setup.env,
    );
    expect(completed.status).toBe(201);
    await expect(completed.json()).resolves.toEqual({
      ok: true,
      command: 'media.completeUpload',
      data: {
        ...publicFields(uploadCompletionPayload()),
        asset: { kind: 'pro-r2', assetId: ASSET_ID, byteLength: 4096, mime: 'audio/flac' },
      },
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-media-upload-create',
      'ingress-read',
      'authenticated-media-upload-complete',
    ]);

    expect(setup.facadeFetch).toHaveBeenCalledTimes(2);
    const forwarded = setup.facadeFetch.mock.calls.map(([input, init]) => ({
      path: new URL(String(input)).pathname,
      body: JSON.parse(String(init?.body)),
    }));
    expect(forwarded).toEqual([
      {
        path: '/internal/v1/media/uploads/create',
        body: {
          keyId: KEY_ID,
          roomCode: ROOM_CODE,
          roomGeneration: 0,
          developerAuthorityEpoch: 0,
          idempotencyKey: 'request.upload-reserve-0001',
          media,
        },
      },
      {
        path: '/internal/v1/media/uploads/complete',
        body: {
          keyId: KEY_ID,
          roomCode: ROOM_CODE,
          roomGeneration: 0,
          developerAuthorityEpoch: 0,
          actorName: 'Friend integration',
          idempotencyKey: 'request.upload-complete-0001',
          assetId: ASSET_ID,
        },
      },
    ]);

    const queueOnlyKey = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.beginUpload`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.upload-reserve-0002',
        },
        body: JSON.stringify(media),
      }),
      queueOnlyKey.env,
    );
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe('FORBIDDEN');
    expect(queueOnlyKey.facadeFetch).not.toHaveBeenCalled();

    const mediaOnlyKey = await createEnvironment({ scopeMask: developerApiScopes['media:upload'] });
    const mediaOnlyForbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.beginUpload`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.upload-reserve-0003',
        },
        body: JSON.stringify(media),
      }),
      mediaOnlyKey.env,
    );
    expect(mediaOnlyForbidden.status).toBe(403);
    expect(await errorCode(mediaOnlyForbidden)).toBe('FORBIDDEN');
    expect(mediaOnlyKey.facadeFetch).not.toHaveBeenCalled();
  });

  it('fails closed when a later-generation upload response echoes another incarnation', async () => {
    const matchingPayload = uploadPayload();
    (matchingPayload.upload.headers as Record<string, string>)['x-amz-meta-mxqr-generation'] = '7';
    const matching = await createEnvironment({
      roomGeneration: 7,
      scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
      facadePayload: matchingPayload,
      facadeStatus: 201,
    });
    const requestOptions: RequestInit = {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'request.generation-upload',
      },
      body: JSON.stringify({
        name: 'Orchestra.flac',
        byteLength: 4_096,
        mime: 'audio/flac',
      }),
    };
    const accepted = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.beginUpload`, requestOptions),
      matching.env,
    );
    expect(accepted.status).toBe(201);

    const mismatchedPayload = uploadPayload();
    (mismatchedPayload.upload.headers as Record<string, string>)['x-amz-meta-mxqr-generation'] =
      '6';
    const mismatched = await createEnvironment({
      roomGeneration: 7,
      scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
      facadePayload: mismatchedPayload,
      facadeStatus: 201,
    });
    const rejected = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.beginUpload`, requestOptions),
      mismatched.env,
    );
    expect(rejected.status).toBe(503);
    expect(await errorCode(rejected)).toBe('INTERNAL_RESPONSE_INVALID');
  });

  it('requires idempotency for every queue and upload mutation', async () => {
    const queue = await createEnvironment({ scopeMask: developerApiScopes['queue:write'] });
    const missingQueueKey = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.add`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ videoId: 'dQw4w9WgXcQ', name: 'Track' }),
      }),
      queue.env,
    );
    expect(missingQueueKey.status).toBe(400);
    expect(await errorCode(missingQueueKey)).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(queue.facadeFetch).not.toHaveBeenCalled();

    const media = await createEnvironment({
      scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
    });
    const missingCompletionKey = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.completeUpload`, {
        method: 'POST',
        body: JSON.stringify({ assetId: ASSET_ID }),
      }),
      media.env,
    );
    expect(missingCompletionKey.status).toBe(400);
    expect(await errorCode(missingCompletionKey)).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(media.facadeFetch).not.toHaveBeenCalled();
  });

  it.each([
    ['media.completeUpload', { assetId: ASSET_ID }, uploadCompletionPayload(), 201],
    ['queue.add', { videoId: 'dQw4w9WgXcQ', name: 'Track' }, queuePayload(), 503],
  ])(
    'outlasts its facade only while an upload is completed: %s',
    async (command, body, answer, status) => {
      vi.useFakeTimers();
      const setup = await createEnvironment({
        scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
      });
      let answerFacade!: (response: Response) => void;
      let markCalled!: () => void;
      const called = new Promise<void>((resolve) => (markCalled = resolve));
      setup.facadeFetch.mockImplementation(() => {
        markCalled();
        return new Promise<Response>((resolve) => (answerFacade = resolve));
      });
      const pending = developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/commands/${command}`, {
          method: 'POST',
          body: JSON.stringify(body),
          headers: {
            'content-type': 'application/json',
            'idempotency-key': 'request.slow-mutation-0001',
          },
        }),
        setup.env,
      );
      await called;
      await vi.advanceTimersByTimeAsync(PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS + 1);
      answerFacade(jsonResponse(answer, 201));
      expect((await pending).status).toBe(status);
    },
  );

  it('marks an incomplete direct upload as retryable with a short retry hint', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
      facadePayload: { error: 'UPLOAD_INCOMPLETE' },
      facadeStatus: 409,
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.completeUpload`, {
        method: 'POST',
        body: JSON.stringify({ assetId: ASSET_ID }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.upload-complete-retry',
        },
      }),
      setup.env,
    );
    expect(response.status).toBe(409);
    expect(response.headers.get('retry-after')).toBe('1');
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'UPLOAD_INCOMPLETE', retryable: true },
    });
  });

  it('refuses an upload in an audio type that no browser plays', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
      facadePayload: uploadPayload(),
      facadeStatus: 201,
    });
    for (const [mime, isRefused] of [
      ['audio/x-ms-wma', true],
      ['Audio/MIDI', true],
      ['audio/x-unfamiliar', false],
    ] as const) {
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/commands/media.beginUpload`, {
          method: 'POST',
          body: JSON.stringify({ name: 'Orchestra', byteLength: 4_096, mime }),
          headers: {
            'content-type': 'application/json',
            'idempotency-key': 'request.upload-type-check',
          },
        }),
        setup.env,
      );
      expect(response.status === 400, mime).toBe(isRefused);
    }
  });

  it('names the key and the room when the limit of unfinished uploads is reached', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['media:upload'] | developerApiScopes['queue:write'],
      facadePayload: { error: 'RESERVATION_CAPACITY_EXCEEDED' },
      facadeStatus: 409,
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/media.beginUpload`, {
        method: 'POST',
        body: JSON.stringify({ name: 'Orchestra.flac', byteLength: 4_096, mime: 'audio/flac' }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.upload-limit',
        },
      }),
      setup.env,
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: 'RESERVATION_CAPACITY_EXCEEDED',
        message: 'This API key or the room has too many unfinished uploads.',
        retryable: false,
      },
    });
  });

  it('updates repeat and shuffle together with playback control, idempotency, and revision fencing', async () => {
    const setup = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const queueMode = { baseRevision: 5, repeatMode: 'all', shuffleEnabled: true };
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.setMode`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify(queueMode),
      }),
      setup.env,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'queue.setMode',
      data: publicFields(queueModePayload()),
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-command',
    ]);
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/queue-mode/update');
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      idempotencyKey: IDEMPOTENCY_KEY,
      queueMode,
    });
  });

  it('requires playback:control and an exact full queue-mode update body', async () => {
    const readOnly = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:read'],
    });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.setMode`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({ baseRevision: 5, repeatMode: 'all', shuffleEnabled: true }),
      }),
      readOnly.env,
    );
    expect(forbidden.status).toBe(403);
    expect(readOnly.facadeFetch).not.toHaveBeenCalled();

    const invalidBodies = [
      { repeatMode: 'all', shuffleEnabled: true },
      { baseRevision: -1, repeatMode: 'all', shuffleEnabled: true },
      { baseRevision: 1.5, repeatMode: 'all', shuffleEnabled: true },
      { baseRevision: 5, repeatMode: 'track', shuffleEnabled: true },
      { baseRevision: 5, repeatMode: 'all', shuffleEnabled: 1 },
      { baseRevision: 5, repeatMode: 'all', shuffleEnabled: true, shuffleOrder: [] },
    ];
    for (const body of invalidBodies) {
      const setup = await createEnvironment({
        mode: 'enabled',
        scopeMask: developerApiScopes['playback:control'],
      });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/commands/queue.setMode`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': IDEMPOTENCY_KEY,
          },
          body: JSON.stringify(body),
        }),
        setup.env,
      );
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe('INVALID_REQUEST');
      expect(setup.facadeFetch).not.toHaveBeenCalled();
    }

    const missingIdempotency = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const missingKeyResponse = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.setMode`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baseRevision: 5, repeatMode: 'all', shuffleEnabled: true }),
      }),
      missingIdempotency.env,
    );
    expect(missingKeyResponse.status).toBe(400);
    expect(await errorCode(missingKeyResponse)).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('surfaces stale queue-mode updates as a revision conflict', async () => {
    const setup = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
      facadePayload: { error: 'QUEUE_MODE_REVISION_CONFLICT' },
      facadeStatus: 409,
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.setMode`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({ baseRevision: 4, repeatMode: 'one', shuffleEnabled: false }),
      }),
      setup.env,
    );
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe('QUEUE_MODE_REVISION_CONFLICT');
  });

  it('creates an allowlisted playback command with idempotency, rate, and audit controls', async () => {
    const setup = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const waits: Promise<unknown>[] = [];
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.seek`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({ positionSeconds: 42.5 }),
      }),
      setup.env,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
    );
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'playback.seek',
      data: publicFields(commandPayload()),
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-command',
    ]);
    expect(setup.facadeFetch).toHaveBeenCalledTimes(1);
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/commands/create');
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      idempotencyKey: IDEMPOTENCY_KEY,
      command: { type: 'seek', positionSeconds: 42.5 },
    });
    expect(JSON.stringify(init)).not.toContain(API_KEY);
    await Promise.all(waits);
    expect(setup.database.run).toHaveBeenCalledTimes(2);
  });

  it('forwards only the exact next playback command', async () => {
    const setup = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.next`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playback-next-0001',
        },
        body: JSON.stringify({}),
      }),
      setup.env,
    );

    expect(response.status).toBe(202);
    expect(setup.facadeFetch).toHaveBeenCalledOnce();
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/commands/create');
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      idempotencyKey: 'request.playback-next-0001',
      command: { type: 'next' },
    });

    const malformed = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const rejected = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.next`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playback-next-0002',
        },
        body: JSON.stringify({ force: true }),
      }),
      malformed.env,
    );
    expect(rejected.status).toBe(400);
    expect(await errorCode(rejected)).toBe('INVALID_REQUEST');
    expect(malformed.facadeFetch).not.toHaveBeenCalled();
  });

  it('creates a partial effects command with effects:control without granting playback control', async () => {
    const setup = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['effects:control'],
    });
    const command = {
      type: 'set_effects',
      effects: {
        reverb: { mixPercent: 35, decaySeconds: 10, preDelaySeconds: 1 },
        equalizer: { bandsDb: [-12, -6, 0, 6, 12] },
        virtualBass: { strengthPercent: 75 },
        virtualSurround: { widthPercent: 200 },
        virtualTreble: { enabled: true },
      },
    };
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/audio.setEffects`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({ ...command, type: undefined }),
      }),
      setup.env,
    );

    expect(response.status).toBe(202);
    const [, init] = setup.facadeFetch.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      keyId: KEY_ID,
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      idempotencyKey: IDEMPOTENCY_KEY,
      command,
    });

    const playback = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.play`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playback-with-effects-key',
        },
        body: JSON.stringify({}),
      }),
      setup.env,
    );
    expect(playback.status).toBe(403);
  });

  it('keeps playback and effects command scopes independent', async () => {
    const playbackOnly = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/audio.setEffects`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({
          effects: { virtualBass: { strengthPercent: 50 } },
        }),
      }),
      playbackOnly.env,
    );
    expect(response.status).toBe(403);
    expect(playbackOnly.facadeFetch).not.toHaveBeenCalled();
  });

  it('rejects empty, out-of-range, incomplete, and extra effects command fields', async () => {
    const invalidCommands = [
      { type: 'set_effects', effects: {} },
      { type: 'set_effects', effects: { reverb: {} } },
      { type: 'set_effects', effects: { reverb: { decaySeconds: 0.09 } } },
      { type: 'set_effects', effects: { reverb: { decaySeconds: 10.01 } } },
      { type: 'set_effects', effects: { reverb: { decaySeconds: 30 } } },
      { type: 'set_effects', effects: { reverb: { preDelaySeconds: 1.01 } } },
      { type: 'set_effects', effects: { equalizer: { bandsDb: [0, 0, 0, 0] } } },
      { type: 'set_effects', effects: { equalizer: { bandsDb: [0, 0, 0, 0, 12.1] } } },
      { type: 'set_effects', effects: { virtualBass: { strengthPercent: -1 } } },
      { type: 'set_effects', effects: { virtualSurround: { widthPercent: 201 } } },
      { type: 'set_effects', effects: { virtualTreble: { enabled: 'yes' } } },
      {
        type: 'set_effects',
        effects: { virtualBass: { strengthPercent: 50, privatePreset: true } },
      },
      {
        type: 'set_effects',
        effects: { virtualBass: { strengthPercent: 50 } },
        unexpected: true,
      },
    ];
    for (const command of invalidCommands) {
      const setup = await createEnvironment({
        mode: 'enabled',
        scopeMask: developerApiScopes['effects:control'],
      });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/commands/audio.setEffects`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': IDEMPOTENCY_KEY,
          },
          body: JSON.stringify({ ...command, type: undefined }),
        }),
        setup.env,
      );
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe('INVALID_REQUEST');
      expect(setup.facadeFetch).not.toHaveBeenCalled();
    }
  });

  it('returns the canonical terminal result when an accepted command response was lost', async () => {
    const setup = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
      facadePayload: commandPayload('applied'),
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.play`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({}),
      }),
      setup.env,
    );

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'playback.play',
      data: publicFields(commandPayload('applied')),
    });
  });

  it('accepts only exact public command bodies and UUID v4 queue item identities', async () => {
    const invalidCommands = [
      { type: 'play', expectedQueueItemId: QUEUE_ITEM_ID },
      { type: 'pause', extra: true },
      { type: 'seek' },
      { type: 'seek', positionSeconds: 10 * 365 * 24 * 60 * 60 + 1 },
      { type: 'play_item', queueItemId: 'queue_item_000001' },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: -1 },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 2.5 },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 5_000 },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 2, extra: true },
    ];
    for (const command of invalidCommands) {
      const setup = await createEnvironment({
        mode: 'enabled',
        scopeMask: developerApiScopes['playback:control'],
      });
      const response = await developerApiWorker.fetch(
        apiRequest(
          `/rooms/${ROOM_CODE}/commands/${command.type === 'play_item' ? 'playback.playItem' : 'playback.' + command.type}`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'idempotency-key': IDEMPOTENCY_KEY,
            },
            body: JSON.stringify({ ...command, type: undefined }),
          },
        ),
        setup.env,
      );
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe('INVALID_REQUEST');
      expect(setup.facadeFetch).not.toHaveBeenCalled();
    }

    const valid = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const accepted = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.playItem`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({
          queueItemId: QUEUE_ITEM_ID,
          youtubeSubIndex: 2,
        }),
      }),
      valid.env,
    );
    expect(accepted.status).toBe(202);
    expect(JSON.parse(String(valid.facadeFetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      command: { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 2 },
    });
  });

  it('requires a bounded Idempotency-Key and a body no larger than 1 KiB', async () => {
    const headerCases: Array<{
      headers: Record<string, string>;
      expectedCode: 'INVALID_REQUEST' | 'IDEMPOTENCY_KEY_REQUIRED';
    }> = [
      {
        headers: { 'content-type': 'application/json' },
        expectedCode: 'IDEMPOTENCY_KEY_REQUIRED',
      },
      {
        headers: { 'content-type': 'application/json', 'idempotency-key': 'short' },
        expectedCode: 'INVALID_REQUEST',
      },
    ];
    for (const { headers, expectedCode } of headerCases) {
      const setup = await createEnvironment({
        mode: 'enabled',
        scopeMask: developerApiScopes['playback:control'],
      });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/commands/playback.play`, {
          method: 'POST',
          headers,
          body: JSON.stringify({}),
        }),
        setup.env,
      );
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe(expectedCode);
    }

    const oversized = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playback.play`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': IDEMPOTENCY_KEY,
        },
        body: JSON.stringify({ padding: 'x'.repeat(1_100) }),
      }),
      oversized.env,
    );
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('INVALID_REQUEST');
    expect(oversized.facadeFetch).not.toHaveBeenCalled();
  });

  it('delegates command ownership to the facade and permits status reads in read-only mode', async () => {
    const setup = await createEnvironment({
      mode: 'read-only',
      scopeMask: developerApiScopes['effects:read'],
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/${COMMAND_ID}`),
      setup.env,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'commands.get',
      data: publicFields(commandPayload('applied')),
    });
    const [input, init] = setup.facadeFetch.mock.calls[0]!;
    expect(new URL(String(input)).pathname).toBe('/internal/v1/commands/status');
    await expect(Promise.resolve(JSON.parse(String(init?.body)))).resolves.toEqual({
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      commandId: COMMAND_ID,
    });
    expect(setup.limiter.calls[1]?.body.operation).toBe('authenticated-read');
  });

  it('rejects arbitrary browser origins without emitting CORS headers', async () => {
    const cases: Array<{
      setup: Awaited<ReturnType<typeof createEnvironment>>;
      path?: string;
      options: RequestInit;
    }> = [
      { setup: await createEnvironment(), path: undefined, options: {} },
      {
        setup: await createEnvironment({ scopeMask: developerApiScopes['queue:write'] }),
        path: `/rooms/${ROOM_CODE}/commands/queue.add`,
        options: {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': 'request.browser-write-0001',
          },
          body: JSON.stringify({ videoId: 'dQw4w9WgXcQ', name: 'Track' }),
        },
      },
    ];
    for (const entry of cases) {
      const headers = new Headers(entry.options.headers);
      headers.set('origin', 'https://attacker.example');
      const response = await developerApiWorker.fetch(
        apiRequest(entry.path, { ...entry.options, headers }),
        entry.setup.env,
      );
      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe('BROWSER_ORIGIN_FORBIDDEN');
      expect(response.headers.has('access-control-allow-origin')).toBe(false);
      expect(entry.setup.database.first).not.toHaveBeenCalled();
      expect(entry.setup.facadeFetch).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['read', {}, {}],
    [
      'write',
      { path: `/rooms/${ROOM_CODE}/commands/playback.pause` },
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.plain-http-0001',
        },
        body: '{}',
      },
    ],
    ['read while the API is off', { mode: 'off' }, {}],
  ] as Array<[string, { path?: string; mode?: string }, RequestInit]>)(
    'refuses a %s over HTTP before it looks at the key',
    async (_name, { path, mode }, options) => {
      const setup = await createEnvironment({
        scopeMask: developerApiScopes['room:read'] | developerApiScopes['playback:control'],
        ...(mode ? { mode } : {}),
      });
      const { headers } = apiRequest(path, options);
      const response = await developerApiWorker.fetch(
        new Request(`http://api.musixquare.com${path ?? `/rooms/${ROOM_CODE}`}`, {
          ...options,
          headers,
        }),
        setup.env,
      );

      expect(response.status).toBe(403);
      expect(response.headers.has('location')).toBe(false);
      await expect(response.json()).resolves.toMatchObject({
        ok: false,
        error: { code: 'HTTPS_REQUIRED', retryable: false },
      });
      expect(setup.limiter.calls).toEqual([]);
      expect(setup.database.first).not.toHaveBeenCalled();
      expect(setup.facadeFetch).not.toHaveBeenCalled();
    },
  );

  it.each(['localhost:8787', '127.0.0.1:8787', '[::1]:8787'])(
    'answers a local Worker over HTTP at %s',
    async (host) => {
      const { env } = await createEnvironment();
      const { headers } = apiRequest();
      const response = await developerApiWorker.fetch(
        new Request(`http://${host}/rooms/${ROOM_CODE}`, { headers }),
        env,
      );
      expect(response.status).toBe(200);
    },
  );

  it('applies the HMAC ingress limiter before D1 and returns Retry-After', async () => {
    const limiter = limiterNamespace({ block: (name) => name.startsWith('ingress:') });
    const { env, database } = await createEnvironment({ limiter });
    const response = await developerApiWorker.fetch(apiRequest(), env);
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(await errorCode(response)).toBe('RATE_LIMITED');
    expect(database.first).not.toHaveBeenCalled();
  });

  it('fails closed when an ingress limiter response body stalls after its headers', async () => {
    vi.useFakeTimers();
    const setup = await createEnvironment();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            JSON.stringify({
              allowed: true,
              limit: 120,
              remaining: 119,
              resetAtMs: Date.now() + 60_000,
              retryAfterSeconds: 0,
            }),
          ),
        );
      },
    });
    let markResponseStarted!: () => void;
    const responseStarted = new Promise<void>((resolve) => {
      markResponseStarted = resolve;
    });
    (setup.env as Record<string, unknown>).DEVELOPER_API_LIMITERS = {
      idFromName: vi.fn((name: string) => name),
      get: vi.fn(() => ({
        fetch: vi.fn(async () => {
          markResponseStarted();
          return new Response(body, { headers: { 'content-type': 'application/json' } });
        }),
      })),
    };

    const pending = developerApiWorker.fetch(apiRequest(), setup.env);
    await responseStarted;
    await vi.advanceTimersByTimeAsync(5_001);
    const response = await pending;

    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe('API_NOT_CONFIGURED');
    expect(setup.database.first).not.toHaveBeenCalled();
  });

  it('fails closed when the facade adds a private or unknown field', async () => {
    const { env } = await createEnvironment({
      facadePayload: { ...roomPayload(), participants: [{ displayName: 'Private' }] },
    });
    const response = await developerApiWorker.fetch(apiRequest(), env);
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe('INTERNAL_RESPONSE_INVALID');
  });

  it('keeps canary keys confined to the configured room and defaults to off', async () => {
    const canary = await createEnvironment();
    canary.env.DEVELOPER_API_CANARY_ROOMS = '000000';
    const hidden = await developerApiWorker.fetch(apiRequest(), canary.env);
    expect(hidden.status).toBe(404);
    expect(await errorCode(hidden)).toBe('NOT_FOUND');

    const off = await createEnvironment({ mode: 'off' });
    const disabled = await developerApiWorker.fetch(apiRequest(), off.env);
    expect(disabled.status).toBe(503);
    expect(await errorCode(disabled)).toBe('API_DISABLED');
    expect(off.database.first).not.toHaveBeenCalled();
  });
});

function facadeRequest(path: string, body: Record<string, unknown>): Request {
  return new Request(`https://developer-api-facade.internal${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-mxqr-pro-room-generation': '0',
    },
    body: JSON.stringify(body),
  });
}

describe('Developer API authority epoch facade contract', () => {
  it('forwards a present exact epoch and omits an absent mixed-rollout epoch', async () => {
    const forwarded: unknown[] = [];
    const roomFetch = vi.fn(async (request: Request) => {
      forwarded.push(await request.json());
      return jsonResponse(roomPayload());
    });
    const env = {
      PRO_ROOM_DEVELOPER_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({ fetch: roomFetch })),
      },
    };
    const valid = await developerApiFacadeWorker.fetch(
      facadeRequest('/internal/v1/read', {
        roomCode: ROOM_CODE,
        roomGeneration: 0,
        developerAuthorityEpoch: 9,
        keyId: KEY_ID,
        projection: 'room',
      }),
      env,
    );

    expect(valid.status).toBe(200);
    expect(roomFetch).toHaveBeenCalledOnce();
    expect(forwarded[0]).toEqual({
      developerAuthorityEpoch: 9,
      keyId: KEY_ID,
      projection: 'room',
    });

    const omitted = await developerApiFacadeWorker.fetch(
      facadeRequest('/internal/v1/read', {
        roomCode: ROOM_CODE,
        roomGeneration: 0,
        keyId: KEY_ID,
        projection: 'room',
      }),
      env,
    );

    expect(omitted.status).toBe(200);
    expect(forwarded[1]).toEqual({ keyId: KEY_ID, projection: 'room' });

    roomFetch.mockClear();

    for (const developerAuthorityEpoch of [null, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      const body: Record<string, unknown> = {
        roomCode: ROOM_CODE,
        roomGeneration: 0,
        developerAuthorityEpoch,
        keyId: KEY_ID,
        projection: 'room',
      };
      const invalid = await developerApiFacadeWorker.fetch(
        facadeRequest('/internal/v1/read', body),
        env,
      );
      expect(invalid.status).toBe(400);
      await expect(invalid.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
      expect(roomFetch).not.toHaveBeenCalled();
    }

    const unknown = await developerApiFacadeWorker.fetch(
      facadeRequest('/internal/v1/read', {
        roomCode: ROOM_CODE,
        roomGeneration: 0,
        developerAuthorityEpoch: 9,
        keyId: KEY_ID,
        projection: 'room',
        authorityEpoch: 9,
      }),
      env,
    );
    expect(unknown.status).toBe(400);
    expect(roomFetch).not.toHaveBeenCalled();
  });

  it('maps a stale DO authority epoch without exposing another backend response', async () => {
    const roomFetch = vi.fn(async () =>
      jsonResponse({ error: 'DEVELOPER_API_AUTHORITY_STALE' }, 409),
    );
    const response = await developerApiFacadeWorker.fetch(
      facadeRequest('/internal/v1/read', {
        roomCode: ROOM_CODE,
        roomGeneration: 0,
        developerAuthorityEpoch: 3,
        keyId: KEY_ID,
        projection: 'room',
      }),
      {
        PRO_ROOM_DEVELOPER_ROOMS: {
          idFromName: vi.fn((name: string) => name),
          get: vi.fn(() => ({ fetch: roomFetch })),
        },
      },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'DEVELOPER_API_AUTHORITY_STALE' });

    const command = await developerApiFacadeWorker.fetch(
      facadeRequest('/internal/v1/commands/create', {
        roomCode: ROOM_CODE,
        roomGeneration: 0,
        developerAuthorityEpoch: 3,
        keyId: KEY_ID,
        idempotencyKey: 'request.authority-stale-0002',
        command: { type: 'play' },
      }),
      {
        PRO_ROOM_DEVELOPER_ROOMS: {
          idFromName: vi.fn((name: string) => name),
          get: vi.fn(() => ({ fetch: roomFetch })),
        },
      },
    );

    expect(command.status).toBe(409);
    await expect(command.json()).resolves.toEqual({ error: 'DEVELOPER_API_AUTHORITY_STALE' });
  });
});

class FakeStorage {
  readonly values = new Map<string, unknown>();
  alarmAt: number | null = null;
  /** Whether the object still has a store: any write makes one, also deleteAlarm. */
  exists = false;
  deleteAllCalls = 0;

  async get(key: string): Promise<unknown> {
    return structuredClone(this.values.get(key));
  }

  async put(key: string, value: unknown): Promise<void> {
    this.values.set(key, structuredClone(value));
    this.exists = true;
  }

  async setAlarm(timestamp: number): Promise<void> {
    this.alarmAt = timestamp;
    this.exists = true;
  }

  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
    this.exists = true;
  }

  async deleteAll(): Promise<void> {
    this.deleteAllCalls += 1;
    this.values.clear();
    this.alarmAt = null;
    this.exists = false;
  }

  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
}

describe('Developer API atomic room limiter', () => {
  it('bounds and cancels a stalled private rate body before releasing the mutation queue', async () => {
    vi.useFakeTimers();
    const limiter = new DeveloperApiRateLimiter({ storage: new FakeStorage() } as never);
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"operation":"ingress-read"'));
      },
      cancel,
    });
    const stalled = limiter.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
    );
    const following = limiter.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation: 'ingress-read' }),
      }),
    );
    await vi.advanceTimersByTimeAsync(5_001);

    expect((await stalled).status).toBe(400);
    expect(cancel).toHaveBeenCalledOnce();
    const next = await following;
    expect(next.status).toBe(200);
    await expect(next.json()).resolves.toMatchObject({ allowed: true });
  });

  it('reports the own limit of the key until the room limit is the one that is reached', async () => {
    const limiter = new DeveloperApiRateLimiter({ storage: new FakeStorage() } as never);
    const read = async (index: number) => {
      const response = await limiter.fetch(
        new Request('https://developer-api-rate.internal/check', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            operation: 'authenticated-read',
            keyId: String(index).padStart(16, '0'),
            roomGeneration: 0,
          }),
        }),
      );
      return response.json();
    };
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-17T00:00:00.000Z'));
    for (let index = 0; index < 179; index += 1) await read(index);
    expect(await read(179)).toMatchObject({ allowed: true, limit: 60, remaining: 59 });
    expect(await read(180)).toMatchObject({ allowed: false, limit: 180, remaining: 0 });
  });

  it('does not partially charge the room bucket when the key bucket is blocked', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-17T00:00:00.000Z'));
    const storage = new FakeStorage();
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    const body = { operation: 'authenticated-read', keyId: KEY_ID, roomGeneration: 0 };
    const request = () =>
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    for (let index = 0; index < 60; index += 1) {
      const allowed = await limiter.fetch(request());
      expect(allowed.status).toBe(200);
      expect(await allowed.json()).toMatchObject({ allowed: true });
    }
    const blocked = await limiter.fetch(request());
    expect(await blocked.json()).toMatchObject({ allowed: false, retryAfterSeconds: 60 });
    const stored = storage.values.get('buckets') as Record<string, { count: number }>;
    expect(stored[`key:${KEY_ID}:read`]?.count).toBe(60);
    expect(stored['room:read']?.count).toBe(60);

    vi.advanceTimersByTime(60_000);
    const reset = await limiter.fetch(request());
    expect(await reset.json()).toMatchObject({ allowed: true, remaining: 59 });
  });

  it('rejects caller-selected bucket policies', async () => {
    const limiter = new DeveloperApiRateLimiter({ storage: new FakeStorage() } as never);
    const response = await limiter.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'authenticated-read',
          keyId: KEY_ID,
          buckets: [{ id: 'bypass', limit: 1_000_000, windowMs: 1_000, cost: 1 }],
        }),
      }),
    );
    expect(response.status).toBe(400);
  });

  it('applies atomic playback-control limits per key and room', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-17T00:00:00.000Z'));
    const storage = new FakeStorage();
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    const request = () =>
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'authenticated-command',
          keyId: KEY_ID,
          roomGeneration: 0,
        }),
      });

    for (let index = 0; index < 30; index += 1) {
      const allowed = await limiter.fetch(request());
      expect(await allowed.json()).toMatchObject({ allowed: true });
    }
    const blocked = await limiter.fetch(request());
    expect(await blocked.json()).toMatchObject({
      allowed: false,
      limit: 30,
      retryAfterSeconds: 60,
    });
    const stored = storage.values.get('buckets') as Record<string, { count: number }>;
    expect(stored[`key:${KEY_ID}:playback-control`]?.count).toBe(30);
    expect(stored['room:playback-control']?.count).toBe(30);
  });

  it('applies independent atomic limits to queue writes and media uploads', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-17T00:00:00.000Z'));
    for (const policy of [
      {
        operation: 'authenticated-queue-write',
        keyBucket: `key:${KEY_ID}:queue-write`,
        roomBucket: 'room:queue-write',
        keyLimit: 10,
        roomLimit: 30,
        retryAfterSeconds: 60,
      },
      {
        operation: 'authenticated-media-upload-create',
        keyBucket: `key:${KEY_ID}:media-upload`,
        roomBucket: 'room:media-upload',
        keyLimit: 10,
        roomLimit: 30,
        retryAfterSeconds: 3_600,
      },
      {
        operation: 'authenticated-media-upload-complete',
        keyBucket: `key:${KEY_ID}:media-upload-complete`,
        roomBucket: 'room:media-upload-complete',
        keyLimit: 30,
        roomLimit: 90,
        retryAfterSeconds: 3_600,
      },
    ]) {
      const storage = new FakeStorage();
      const limiter = new DeveloperApiRateLimiter({ storage } as never);
      const request = () =>
        new Request('https://developer-api-rate.internal/check', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ operation: policy.operation, keyId: KEY_ID, roomGeneration: 0 }),
        });

      for (let index = 0; index < policy.keyLimit; index += 1) {
        const allowed = await limiter.fetch(request());
        expect(allowed.status).toBe(200);
        expect(await allowed.json()).toMatchObject({
          allowed: true,
          limit: policy.keyLimit,
        });
      }
      const blocked = await limiter.fetch(request());
      expect(await blocked.json()).toMatchObject({
        allowed: false,
        limit: policy.keyLimit,
        retryAfterSeconds: policy.retryAfterSeconds,
      });
      const stored = storage.values.get('buckets') as Record<
        string,
        { count: number; limit: number }
      >;
      expect(stored[policy.keyBucket]).toMatchObject({
        count: policy.keyLimit,
        limit: policy.keyLimit,
      });
      expect(stored[policy.roomBucket]).toMatchObject({
        count: policy.keyLimit,
        limit: policy.roomLimit,
      });
    }
  });

  it.each([
    ['authenticated-read', 3, 60, 180, 60_000],
    ['authenticated-command', 3, 30, 90, 60_000],
    ['authenticated-queue-write', 3, 10, 30, 60_000],
    ['authenticated-media-upload-create', 3, 10, 30, 3_600_000],
    ['authenticated-media-upload-complete', 3, 30, 90, 3_600_000],
  ])(
    'counts %s of all keys of a room together',
    async (operation, keys, keyLimit, roomLimit, windowMs) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-07-17T00:00:00.000Z'));
      const limiter = new DeveloperApiRateLimiter({ storage: new FakeStorage() } as never);
      const check = async (keyId: string) =>
        (
          await limiter.fetch(
            new Request('https://developer-api-rate.internal/check', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ operation, keyId, roomGeneration: 0 }),
            }),
          )
        ).json();
      // No key reaches more than its own limit, but together they reach that of the room.
      expect(keys * keyLimit).toBe(roomLimit);
      for (let key = 0; key < keys; key += 1) {
        for (let index = 0; index < keyLimit; index += 1) {
          expect(await check(String(key).repeat(16))).toMatchObject({ allowed: true });
        }
      }
      const refused = {
        allowed: false,
        limit: roomLimit,
        remaining: 0,
        retryAfterSeconds: windowMs / 1_000,
      };
      expect(await check('9'.repeat(16))).toMatchObject(refused);
      vi.advanceTimersByTime(windowMs - 1);
      expect(await check('9'.repeat(16))).toMatchObject({ ...refused, retryAfterSeconds: 1 });
      vi.advanceTimersByTime(1);
      expect(await check('9'.repeat(16))).toMatchObject({ allowed: true });
    },
  );

  it('counts up to 256 callers at once and refuses the next one without a charge', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-17T00:00:00.000Z'));
    const check = async (callers: number) => {
      const storage = new FakeStorage();
      const windowStartMs = Date.now();
      const bucket = { limit: 60, count: 1, windowStartMs, resetAtMs: windowStartMs + 60_000 };
      storage.values.set(
        'buckets',
        Object.fromEntries(Array.from({ length: callers }, (_, i) => [`key:${i}:read`, bucket])),
      );
      const response = await new DeveloperApiRateLimiter({ storage } as never).fetch(
        new Request('https://developer-api-rate.internal/check', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            operation: 'authenticated-read',
            keyId: KEY_ID,
            roomGeneration: 0,
          }),
        }),
      );
      const stored = Object.keys(storage.values.get('buckets') as object).length;
      return { status: response.status, stored, body: await response.json() };
    };
    // One request adds the count of its key and the count of its room.
    expect(await check(254)).toMatchObject({ status: 200, stored: 256, body: { allowed: true } });
    expect(await check(255)).toEqual({
      status: 503,
      stored: 255,
      body: { error: 'RATE_STATE_CAPACITY_EXCEEDED' },
    });
  });

  it('stores one alarm for many requests of a minute and a new one after it ran', async () => {
    vi.useFakeTimers();
    const startMs = new Date('2026-07-17T00:00:00.000Z').getTime();
    vi.setSystemTime(startMs);
    const storage = new FakeStorage();
    const setAlarm = vi.spyOn(storage, 'setAlarm');
    const read = async (limiter: DeveloperApiRateLimiter) =>
      (
        await limiter.fetch(
          new Request('https://developer-api-rate.internal/check', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ operation: 'ingress-read' }),
          }),
        )
      ).status;
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    for (let index = 0; index < 5; index += 1) expect(await read(limiter)).toBe(200);
    expect(setAlarm.mock.calls).toEqual([[startMs + 60_000]]);

    // An alarm that comes a moment early keeps the count and asks for the same time again.
    storage.alarmAt = null;
    vi.setSystemTime(startMs + 59_999);
    await limiter.alarm();
    expect(storage.alarmAt).toBe(startMs + 60_000);

    storage.alarmAt = null;
    vi.setSystemTime(startMs + 60_000);
    await limiter.alarm();
    expect(await read(limiter)).toBe(200);
    expect(storage.alarmAt).toBe(startMs + 120_000);

    // A restarted limiter knows no alarm and stores it once more.
    setAlarm.mockClear();
    const restarted = new DeveloperApiRateLimiter({ storage } as never);
    expect(await read(restarted)).toBe(200);
    expect(setAlarm).toHaveBeenCalledTimes(1);
  });

  it('deletes expired per-IP limiter storage on its alarm', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-17T00:00:00.000Z'));
    const storage = new FakeStorage();
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    const response = await limiter.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation: 'ingress-read' }),
      }),
    );
    expect(response.status).toBe(200);
    expect(storage.alarmAt).toBe(Date.now() + 60_000);
    vi.advanceTimersByTime(60_000);
    await limiter.alarm();
    expect(storage.values.size).toBe(0);
    expect(storage.deleteAllCalls).toBe(1);
    expect(storage.alarmAt).toBeNull();
    expect(storage.exists).toBe(false);
  });

  it('removes all rate buckets and the pending alarm when a PRO room is decommissioned', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-18T00:00:00.000Z'));
    const storage = new FakeStorage();
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    const charged = await limiter.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation: 'authenticated-read', keyId: KEY_ID, roomGeneration: 0 }),
      }),
    );
    expect(charged.status).toBe(200);
    expect(storage.values.get('roomIdentity')).toEqual({ v: 1, roomGeneration: 0 });
    expect(storage.values.has('buckets')).toBe(true);
    expect(storage.alarmAt).not.toBeNull();

    const response = await limiter.fetch(
      new Request('https://developer-api-rate.internal/internal/admin/v1/decommission', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          roomGeneration: 0,
          requestId: '12345678-1234-4123-8123-123456789abc',
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      roomCode: '000001',
      roomGeneration: 0,
      status: 'decommissioned',
    });
    expect([...storage.values.keys()]).toEqual(['decommissioned']);
    expect(storage.values.get('decommissioned')).toMatchObject({
      roomCode: '000001',
      requestId: '12345678-1234-4123-8123-123456789abc',
    });
    expect(storage.deleteAllCalls).toBe(0);
    expect(storage.alarmAt).toBeNull();

    const rejected = await limiter.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation: 'authenticated-read', keyId: KEY_ID, roomGeneration: 0 }),
      }),
    );
    expect(rejected.status).toBe(410);
    expect(await rejected.json()).toEqual({ error: 'PRO_ROOM_DECOMMISSIONED' });

    await storage.put('buckets', { late: { count: 1, resetAtMs: Date.now() + 60_000 } });
    await storage.setAlarm(Date.now() + 60_000);
    await limiter.alarm();
    expect([...storage.values.keys()]).toEqual(['decommissioned']);
    expect(storage.alarmAt).toBeNull();
  });

  it('serves one incarnation of a room and leaves its counts alone for every other', async () => {
    const storage = new FakeStorage();
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    const read = async (roomGeneration: number) => {
      const response = await limiter.fetch(
        new Request('https://developer-api-rate.internal/check', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ operation: 'authenticated-read', keyId: KEY_ID, roomGeneration }),
        }),
      );
      return { status: response.status, body: await response.json() };
    };
    const decommission = async (roomGeneration: number) => {
      const response = await limiter.fetch(
        new Request('https://developer-api-rate.internal/internal/admin/v1/decommission', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': ROOM_CODE,
            'x-mxqr-pro-room-generation': String(roomGeneration),
          },
          body: JSON.stringify({
            roomCode: ROOM_CODE,
            roomGeneration,
            requestId: '12345678-1234-4123-8123-123456789abc',
          }),
        }),
      );
      return { status: response.status, body: await response.json() };
    };
    expect(await read(7)).toMatchObject({ status: 200, body: { allowed: true } });
    const stored = structuredClone([...storage.values]);
    const mismatch = { status: 410, body: { error: 'PRO_ROOM_GENERATION_MISMATCH' } };
    for (const other of [6, 8]) {
      expect(await read(other)).toEqual(mismatch);
      expect(await decommission(other)).toEqual(mismatch);
    }
    expect([...storage.values]).toEqual(stored);
    expect(storage.alarmAt).not.toBeNull();
    expect(await read(7)).toMatchObject({ status: 200, body: { allowed: true } });
    expect((await decommission(7)).status).toBe(200);
  });

  it('preserves a committed deletion fence when a repeated decommission write fails', async () => {
    const storage = new FakeStorage();
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    const decommissionRequest = () =>
      new Request('https://developer-api-rate.internal/internal/admin/v1/decommission', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': ROOM_CODE,
          'x-mxqr-pro-room-generation': '7',
        },
        body: JSON.stringify({
          roomCode: ROOM_CODE,
          roomGeneration: 7,
          requestId: '12345678-1234-4123-8123-123456789abc',
        }),
      });
    expect((await limiter.fetch(decommissionRequest())).status).toBe(200);
    const committed = await storage.get('decommissioned');
    const failedPut = vi
      .spyOn(storage, 'put')
      .mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(limiter.fetch(decommissionRequest())).rejects.toThrow('storage unavailable');
    failedPut.mockRestore();

    // A request authenticated at the public edge before deletion may reach
    // this limiter later, including after its isolate has restarted.
    const restarted = new DeveloperApiRateLimiter({ storage } as never);
    const late = await restarted.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation: 'authenticated-read', keyId: KEY_ID, roomGeneration: 7 }),
      }),
    );
    expect(late.status).toBe(410);
    expect(await storage.get('decommissioned')).toEqual(committed);
    expect([...storage.values.keys()]).toEqual(['decommissioned']);
  });

  it('requires an exact generation body/header pair before tombstoning a later limiter', async () => {
    const storage = new FakeStorage();
    const limiter = new DeveloperApiRateLimiter({ storage } as never);
    const decommissionRequest = (headerGeneration: string) =>
      new Request('https://developer-api-rate.internal/internal/admin/v1/decommission', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': ROOM_CODE,
          'x-mxqr-pro-room-generation': headerGeneration,
        },
        body: JSON.stringify({
          roomCode: ROOM_CODE,
          roomGeneration: 7,
          requestId: '12345678-1234-4123-8123-123456789abc',
        }),
      });

    const mismatched = await limiter.fetch(decommissionRequest('8'));
    expect(mismatched.status).toBe(400);
    expect(storage.deleteAllCalls).toBe(0);

    const accepted = await limiter.fetch(decommissionRequest('7'));
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({
      ok: true,
      roomCode: ROOM_CODE,
      roomGeneration: 7,
      status: 'decommissioned',
    });
    expect(storage.values.get('decommissioned')).toMatchObject({
      roomCode: ROOM_CODE,
      roomGeneration: 7,
    });
  });
});

describe('Developer API room playlists', () => {
  function playlistsPayload() {
    return {
      schemaVersion: 1,
      view: 'playlists',
      roomCode: ROOM_CODE,
      playlistRevision: 4,
      activePlaylist: 2,
      playlists: [
        { playlist: 1, active: false, itemCount: 3, byteLength: 8_192 },
        { playlist: 2, active: true, itemCount: 1, byteLength: null },
        { playlist: 3, active: false, itemCount: 0, byteLength: null },
      ],
    };
  }

  function playlistQueuePayload(playlist = 3, active = false) {
    return {
      schemaVersion: 1,
      view: 'playlist-queue',
      roomCode: ROOM_CODE,
      playlist,
      active,
      playlistRevision: 4,
      currentQueueItemId: active ? QUEUE_ITEM_ID : null,
      items: [playbackPayload().item],
    };
  }

  function forwardedCalls(facadeFetch: { mock: { calls: unknown[][] } }) {
    return facadeFetch.mock.calls.map(([input, init]) => ({
      path: new URL(String(input)).pathname,
      body: JSON.parse(String((init as RequestInit | undefined)?.body)) as Record<string, unknown>,
    }));
  }

  it('reads playlist summaries through queue:read with a playlists ETag', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['queue:read'],
      facadePayload: playlistsPayload(),
    });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/playlists`),
      setup.env,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toMatch(/^"mxqr-playlists-[A-Za-z0-9_-]{43}"$/);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'playlists.get',
      data: publicFields(playlistsPayload()),
    });
    expect(forwardedCalls(setup.facadeFetch)).toEqual([
      {
        path: '/internal/v1/read',
        body: {
          roomCode: ROOM_CODE,
          roomGeneration: 0,
          developerAuthorityEpoch: 0,
          keyId: KEY_ID,
          projection: 'playlists',
        },
      },
    ]);

    const unscoped = await createEnvironment({
      scopeMask: developerApiScopes['playback:read'],
      facadePayload: playlistsPayload(),
    });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/playlists`),
      unscoped.env,
    );
    expect(forbidden.status).toBe(403);
    expect(unscoped.facadeFetch).not.toHaveBeenCalled();
  });

  it('reads one playlist queue by its one-based number', async () => {
    const setup = await createEnvironment({ facadePayload: playlistQueuePayload(3) });
    const response = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/playlists/3/queue`),
      setup.env,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toMatch(/^"mxqr-playlist-queue-[A-Za-z0-9_-]{43}"$/);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      command: 'playlists.getQueue',
      data: publicFields(playlistQueuePayload(3)),
    });
    expect(forwardedCalls(setup.facadeFetch)[0]?.body).toEqual({
      roomCode: ROOM_CODE,
      roomGeneration: 0,
      developerAuthorityEpoch: 0,
      keyId: KEY_ID,
      projection: 'playlist-queue',
      playlist: 3,
    });

    for (const path of ['playlists/0/queue', 'playlists/4/queue', 'playlists/01/queue']) {
      const missing = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/${path}`),
        setup.env,
      );
      expect(missing.status).toBe(404);
    }
    expect(setup.facadeFetch).toHaveBeenCalledOnce();
  });

  it('fails closed on malformed playlist projections', async () => {
    const summaries = playlistsPayload();
    const queue = playlistQueuePayload(3);
    const invalidPayloads: Array<{ path: string; payload: unknown }> = [
      { path: 'playlists', payload: { ...summaries, extra: true } },
      { path: 'playlists', payload: { ...summaries, playlists: summaries.playlists.slice(0, 2) } },
      { path: 'playlists', payload: { ...summaries, activePlaylist: 1 } },
      {
        path: 'playlists',
        payload: {
          ...summaries,
          playlists: [summaries.playlists[1], summaries.playlists[0], summaries.playlists[2]],
        },
      },
      {
        path: 'playlists',
        payload: {
          ...summaries,
          playlists: [
            { ...summaries.playlists[0], byteLength: 0 },
            ...summaries.playlists.slice(1),
          ],
        },
      },
      { path: 'playlists/3/queue', payload: { ...queue, playlist: 2 } },
      { path: 'playlists/3/queue', payload: { ...queue, currentQueueItemId: QUEUE_ITEM_ID } },
      { path: 'playlists/3/queue', payload: { ...queue, view: 'queue' } },
      { path: 'playlists/3/queue', payload: queuePayload() },
    ];
    for (const { path, payload } of invalidPayloads) {
      const setup = await createEnvironment({ facadePayload: payload });
      const response = await developerApiWorker.fetch(
        apiRequest(`/rooms/${ROOM_CODE}/${path}`),
        setup.env,
      );
      expect(response.status).toBe(503);
      expect(await errorCode(response)).toBe('INTERNAL_RESPONSE_INVALID');
    }
  });

  it('removes an item from a named playlist and preserves the playlist number', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      facadePayload: playlistQueuePayload(2),
    });
    const removed = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.remove`, {
        method: 'POST',
        body: JSON.stringify({ queueItemId: QUEUE_ITEM_ID, playlist: 2 }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playlist-remove-0001',
        },
      }),
      setup.env,
    );
    expect(removed.status).toBe(200);
    await expect(removed.json()).resolves.toEqual({
      ok: true,
      command: 'queue.remove',
      data: publicFields(playlistQueuePayload(2)),
    });
    expect(setup.limiter.calls.map((call) => call.body.operation)).toEqual([
      'ingress-read',
      'authenticated-queue-write',
    ]);
    expect(forwardedCalls(setup.facadeFetch)).toEqual([
      {
        path: '/internal/v1/queue/mutate',
        body: {
          keyId: KEY_ID,
          roomCode: ROOM_CODE,
          roomGeneration: 0,
          developerAuthorityEpoch: 0,
          idempotencyKey: 'request.playlist-remove-0001',
          mutation: { type: 'remove', queueItemId: QUEUE_ITEM_ID, playlist: 2 },
        },
      },
    ]);

    // The playlist route never accepts the active-queue view as its answer.
    const mismatched = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      facadePayload: queuePayload(),
    });
    const invalid = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.remove`, {
        method: 'POST',
        body: JSON.stringify({ queueItemId: QUEUE_ITEM_ID, playlist: 2 }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playlist-remove-0002',
        },
      }),
      mismatched.env,
    );
    expect(invalid.status).toBe(503);
    expect(await errorCode(invalid)).toBe('INTERNAL_RESPONSE_INVALID');

    const withBody = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.remove`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playlist-remove-0003',
        },
        body: JSON.stringify({ playlist: 2 }),
      }),
      setup.env,
    );
    expect(withBody.status).toBe(400);

    const noKey = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.remove`, {
        method: 'POST',
        body: JSON.stringify({ queueItemId: QUEUE_ITEM_ID, playlist: 2 }),
      }),
      setup.env,
    );
    expect(noKey.status).toBe(400);
    expect(await errorCode(noKey)).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const outOfRange = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/queue.remove`, {
        method: 'POST',
        body: JSON.stringify({ queueItemId: QUEUE_ITEM_ID, playlist: 4 }),
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playlist-remove-0004',
        },
      }),
      setup.env,
    );
    expect(outOfRange.status).toBe(400);
    expect(setup.facadeFetch).toHaveBeenCalledOnce();
  });

  it('forwards play_item with a playlist and the switch_playlist command', async () => {
    const setup = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['playback:control'],
    });
    const commands = [
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, playlist: 2 },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, youtubeSubIndex: 1, playlist: 1 },
      { type: 'switch_playlist', playlist: 3 },
    ];
    for (const [index, command] of commands.entries()) {
      const response = await developerApiWorker.fetch(
        apiRequest(
          `/rooms/${ROOM_CODE}/commands/${command.type === 'play_item' ? 'playback.playItem' : 'playlists.select'}`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'idempotency-key': `request.playlist-command-000${index}`,
            },
            body: JSON.stringify({ ...command, type: undefined }),
          },
        ),
        setup.env,
      );
      expect(response.status).toBe(202);
    }
    expect(forwardedCalls(setup.facadeFetch).map((call) => call.body.command)).toEqual(commands);

    for (const command of [
      { type: 'switch_playlist' },
      { type: 'switch_playlist', playlist: 0 },
      { type: 'switch_playlist', playlist: 4 },
      { type: 'switch_playlist', playlist: '2' },
      { type: 'switch_playlist', playlist: 2, queueItemId: QUEUE_ITEM_ID },
      { type: 'play_item', queueItemId: QUEUE_ITEM_ID, playlist: 1.5 },
    ]) {
      const rejected = await developerApiWorker.fetch(
        apiRequest(
          `/rooms/${ROOM_CODE}/commands/${command.type === 'play_item' ? 'playback.playItem' : 'playlists.select'}`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'idempotency-key': 'request.playlist-command-bad1',
            },
            body: JSON.stringify({ ...command, type: undefined }),
          },
        ),
        setup.env,
      );
      expect(rejected.status).toBe(400);
    }
    expect(setup.facadeFetch).toHaveBeenCalledTimes(commands.length);

    const effectsOnly = await createEnvironment({
      mode: 'enabled',
      scopeMask: developerApiScopes['effects:control'],
    });
    const forbidden = await developerApiWorker.fetch(
      apiRequest(`/rooms/${ROOM_CODE}/commands/playlists.select`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'request.playlist-command-0009',
        },
        body: JSON.stringify({ playlist: 2 }),
      }),
      effectsOnly.env,
    );
    expect(forbidden.status).toBe(403);
    expect(effectsOnly.facadeFetch).not.toHaveBeenCalled();
  });
});

describe('V2 public control contract', () => {
  it('serves the same room when the version is pinned or omitted', async () => {
    const { env } = await createEnvironment();
    const implicit = await developerApiWorker.fetch(apiRequest(), env);
    const explicit = await developerApiWorker.fetch(
      apiRequest(undefined, { headers: { 'MUSIXQUARE-version': '2' } }),
      env,
    );
    expect(implicit.status).toBe(200);
    expect(explicit.status).toBe(200);
    expect(explicit.headers.get('Musixquare-Version')).toBe('2');
    expect(explicit.headers.get('etag')).toBe(implicit.headers.get('etag'));
    expect(await explicit.json()).toEqual(await implicit.json());
  });

  it.each(['', '1', '3', '02', '2.0', 'v2', '2, 3', 'latest'])(
    'rejects version %j on reads and writes before authorization or dispatch',
    async (version) => {
      const { env, database, facadeFetch } = await createEnvironment({
        scopeMask: developerApiScopes['room:read'] | developerApiScopes['playback:control'],
      });
      const headers = { 'Musixquare-Version': version };
      for (const request of [
        apiRequest(undefined, { headers }),
        apiRequest('/rooms/' + ROOM_CODE + '/commands/playback.next', {
          method: 'POST',
          headers: {
            ...headers,
            'Content-Type': 'application/json',
            'Idempotency-Key': IDEMPOTENCY_KEY,
          },
          body: '{}',
        }),
      ]) {
        const response = await developerApiWorker.fetch(request, env);
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          ok: false,
          error: { code: 'UNSUPPORTED_API_VERSION', retryable: false },
        });
      }
      expect(database.first).not.toHaveBeenCalled();
      expect(facadeFetch).not.toHaveBeenCalled();
    },
  );

  it('does not accept duplicate version headers or a version query parameter', async () => {
    const { env, facadeFetch } = await createEnvironment();
    const headers = new Headers({ 'Musixquare-Version': '2' });
    headers.append('musixquare-version', '2');
    const response = await developerApiWorker.fetch(apiRequest(undefined, { headers }), env);
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('UNSUPPORTED_API_VERSION');
    const query = await developerApiWorker.fetch(
      apiRequest('/rooms/' + ROOM_CODE + '?version=2'),
      env,
    );
    expect(query.status).toBe(404);
    expect(facadeFetch).not.toHaveBeenCalled();
  });

  it.each(['/v1', '/v2'])('retires the %s prefix even with a valid header', async (prefix) => {
    const { env, database, facadeFetch } = await createEnvironment();
    const headers = { 'Musixquare-Version': '2' };
    const path = prefix + '/rooms/' + ROOM_CODE;
    for (const request of [
      apiRequest(path, { headers }),
      apiRequest(path + '/commands/playback.next', { method: 'POST', headers }),
    ]) {
      const response = await developerApiWorker.fetch(request, env);
      expect(response.status).toBe(404);
      const { error } = await response.json();
      expect(error).toMatchObject({ code: 'NOT_FOUND', retryable: false });
      expect(error.message).not.toContain(ROOM_CODE);
      if (prefix === '/v1') expect(error.message).toContain('/rooms/{roomCode}');
      else expect(error.message).toBe('The requested resource was not found.');
    }
    expect(database.first).not.toHaveBeenCalled();
    expect(facadeFetch).not.toHaveBeenCalled();
  });

  it.each([playbackPayload().item, youtubePlaybackPayload().item])(
    'reads $kind thumbnails up to 2048 characters without truncating them',
    async (item) => {
      for (const length of [2048, 2049]) {
        const thumbnail = 'x'.repeat(length);
        const { env } = await createEnvironment({
          facadePayload: { ...queuePayload(), items: [{ ...item, thumbnail }] },
        });
        const response = await developerApiWorker.fetch(
          apiRequest('/rooms/' + ROOM_CODE + '/queue'),
          env,
        );
        if (length === 2048) {
          expect(response.status).toBe(200);
          expect(await response.json()).toMatchObject({ data: { items: [{ thumbnail }] } });
        } else {
          expect(response.status).toBe(503);
          expect(await errorCode(response)).toBe('INTERNAL_RESPONSE_INVALID');
        }
      }
    },
  );

  it('rejects queue IDs in read results that V2 play and remove cannot address', async () => {
    const id = 'queue_item_000001';
    const item = { ...playbackPayload().item, queueItemId: id };
    const invalid = [
      { path: 'playback', payload: { ...playbackPayload(), queueItemId: id, item } },
      { path: 'queue', payload: { ...queuePayload(), currentQueueItemId: null, items: [item] } },
      {
        path: 'playlists/3/queue',
        payload: {
          ...queuePayload(),
          view: 'playlist-queue',
          playlist: 3,
          active: true,
          currentQueueItemId: id,
          items: [item],
        },
      },
    ];
    for (const { path, payload } of invalid) {
      const { env } = await createEnvironment({ facadePayload: payload });
      const response = await developerApiWorker.fetch(
        apiRequest('/rooms/' + ROOM_CODE + '/' + path),
        env,
      );
      expect(response.status, path).toBe(503);
      expect(await errorCode(response)).toBe('INTERNAL_RESPONSE_INVALID');
    }
  });

  it('keeps the existing key verifier and exposes only permitted commands, never the old API', async () => {
    const { env, facadeFetch } = await createEnvironment({
      scopeMask: developerApiScopes['effects:control'],
    });
    for (const path of [
      '/rooms/' + ROOM_CODE + '/commands',
      '/rooms/' + ROOM_CODE + '/commands/constructor',
    ]) {
      const response = await developerApiWorker.fetch(apiRequest(path, { method: 'POST' }), env);
      expect(response.status).toBe(404);
    }
    const caps = await developerApiWorker.fetch(
      apiRequest('/rooms/' + ROOM_CODE + '/capabilities'),
      env,
    );
    expect(caps.headers.get('Musixquare-Version')).toBe('2');
    expect(await caps.json()).toEqual({
      ok: true,
      command: 'getCapabilities',
      data: { apiVersion: 2, commands: ['getCapabilities', 'commands.get', 'audio.setEffects'] },
    });
    expect(facadeFetch).not.toHaveBeenCalled();
    expect(
      (await developerApiWorker.fetch(apiRequest('/rooms/000000/capabilities'), env)).status,
    ).toBe(404);
  });
  it('asks every command for the scopes that the reference names and refuses a key that lacks one', async () => {
    const required: Record<string, (keyof typeof developerApiScopes)[]> = {
      getCapabilities: [],
      'commands.get': [],
      'room.get': ['room:read'],
      'playback.get': ['playback:read'],
      'audio.getEffects': ['effects:read'],
      'queue.getMode': ['playback:read'],
      'queue.get': ['queue:read'],
      'playlists.get': ['queue:read'],
      'playlists.getQueue': ['queue:read'],
      'playback.play': ['playback:control'],
      'playback.pause': ['playback:control'],
      'playback.next': ['playback:control'],
      'playback.seek': ['playback:control'],
      'playback.playItem': ['playback:control'],
      'playlists.select': ['playback:control'],
      'audio.setEffects': ['effects:control'],
      'queue.setMode': ['playback:control'],
      'queue.add': ['queue:write'],
      'queue.addBatch': ['queue:write'],
      'queue.remove': ['queue:write'],
      'queue.reorder': ['queue:write'],
      'queue.clearOwned': ['queue:write'],
      'queue.clear': ['queue:write'],
      'media.beginUpload': ['media:upload', 'queue:write'],
      'media.completeUpload': ['media:upload', 'queue:write'],
    };
    const paths = Object.fromEntries(
      Object.entries(reads).map(([command, { path }]) => [
        command,
        path.replace('{playlist}', '1').replace('{commandId}', COMMAND_ID),
      ]),
    );
    expect({
      ...Object.fromEntries(
        Object.entries(reads).map(([command, { scopes }]) => [command, scopes]),
      ),
      ...actions,
    }).toEqual(required);

    const everyScope = Object.values(developerApiScopes).reduce((mask, scope) => mask | scope, 0);
    for (const [command, scopes] of Object.entries(required)) {
      for (const scope of scopes) {
        const { env, facadeFetch } = await createEnvironment({
          scopeMask: everyScope & ~developerApiScopes[scope],
        });
        const response = await developerApiWorker.fetch(
          command in paths
            ? apiRequest('/rooms/' + ROOM_CODE + paths[command])
            : apiRequest('/rooms/' + ROOM_CODE + '/commands/' + command, { method: 'POST' }),
          env,
        );
        expect(response.status, command + ' without ' + scope).toBe(403);
        expect(await errorCode(response)).toBe('FORBIDDEN');
        expect(facadeFetch).not.toHaveBeenCalled();
      }
    }
  });
  it('answers every read and command of another room with NOT_FOUND, whatever the key may do', async () => {
    const otherRoom = '000002';
    const everyScope = Object.values(developerApiScopes).reduce((mask, scope) => mask | scope, 0);
    for (const mode of ['enabled', 'canary']) {
      for (const command of [...Object.keys(reads), ...Object.keys(actions)]) {
        const { env, facadeFetch } = await createEnvironment({ mode, scopeMask: everyScope });
        env.DEVELOPER_API_CANARY_ROOMS = ROOM_CODE + ',' + otherRoom;
        const requestIn = (room: string) =>
          command in reads
            ? apiRequest(
                '/rooms/' +
                  room +
                  reads[command as keyof typeof reads].path
                    .replace('{playlist}', '1')
                    .replace('{commandId}', COMMAND_ID),
              )
            : apiRequest('/rooms/' + room + '/commands/' + command, { method: 'POST' });
        const response = await developerApiWorker.fetch(requestIn(otherRoom), env);
        expect(response.status, command + ' of another room in mode ' + mode).toBe(404);
        expect(await errorCode(response)).toBe('NOT_FOUND');
        expect(facadeFetch).not.toHaveBeenCalled();
        // The same request is not refused this way in the room of the key.
        expect((await developerApiWorker.fetch(requestIn(ROOM_CODE), env)).status).not.toBe(404);
      }
    }
  });

  it('does not advertise writes in read-only mode or uploads with only one of the two scopes', async () => {
    for (const mode of ['read-only', 'enabled']) {
      const { env } = await createEnvironment({
        scopeMask: developerApiScopes['queue:write'],
        mode,
      });
      const response = await developerApiWorker.fetch(
        apiRequest('/rooms/' + ROOM_CODE + '/capabilities'),
        env,
      );
      const { data } = await response.json();
      expect(data.commands.includes('queue.add')).toBe(mode === 'enabled');
      expect(data.commands).not.toContain('media.beginUpload');
    }
  });
  it('rejects intent substitution, unknown URLs and implicit confirmations at the edge', async () => {
    const setup = await createEnvironment({ scopeMask: 255 });
    for (const [command, args] of [
      ['playback.play', { type: 'next' }],
      ['playback.seek', { type: 'play', positionSeconds: 0 }],
      ['queue.add', { url: 'https://youtube.com.example.org/watch?v=dEmO12aBc34' }],
      ['queue.clear', { confirm: false }],
      ['queue.clearOwned', { confirm: true, all: true }],
      ['media.completeUpload', { assetId: 'no' }],
      ['queue.remove', { queueItemId: 'no' }],
    ]) {
      const response = await developerApiWorker.fetch(
        apiRequest('/rooms/' + ROOM_CODE + '/commands/' + command, {
          method: 'POST',
          body: JSON.stringify(args),
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': 'invalid-write-test-001',
          },
        }),
        setup.env,
      );
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: 'INVALID_REQUEST' },
      });
    }
    expect(setup.facadeFetch).not.toHaveBeenCalled();
  });
  it('normalizes single video URLs to the validated private queue format', async () => {
    const setup = await createEnvironment({
      scopeMask: developerApiScopes['queue:write'],
      facadePayload: queuePayload(),
      facadeStatus: 201,
    });
    const response = await developerApiWorker.fetch(
      apiRequest('/rooms/' + ROOM_CODE + '/commands/queue.add', {
        method: 'POST',
        body: JSON.stringify({ url: 'https://youtu.be/dEmO12aBc34?t=8' }),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'add-by-link-test-001' },
      }),
      setup.env,
    );
    expect(response.status).toBe(201);
    expect(JSON.parse(String(setup.facadeFetch.mock.calls[0]?.[1]?.body)).mutation).toEqual({
      type: 'add_youtube',
      name: 'dEmO12aBc34',
      videoId: 'dEmO12aBc34',
    });
  });
});

describe('PRO SDK through the public Worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('keeps the existing credential out of URLs and uses the correct command, key and route for each transport', async () => {
    const setup = await createEnvironment({ scopeMask: 255 });
    const writes: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const request = new Request(url, init);
      expect(request.url).not.toContain(API_KEY);
      expect(request.url).toMatch(/^https:\/\/api\.musixquare\.com\/rooms\/0\d{5}(?:\/|$)/);
      expect(request.headers.get('Musixquare-Version')).toBe('2');
      expect(request.redirect).toBe('error');
      expect(request.headers.get('authorization')).toBe('Bearer ' + API_KEY);
      if (request.method === 'POST') writes.push(request.headers.get('idempotency-key') ?? '');
      const response = await developerApiWorker.fetch(request, setup.env);
      expect(response.headers.get('Musixquare-Version')).toBe('2');
      return response;
    });
    const pro = createProClient({ apiKey: API_KEY, roomCode: ROOM_CODE });
    await expect(pro.room.get()).resolves.toMatchObject({
      ok: true,
      command: 'room.get',
      data: publicFields(roomPayload()),
    });
    await expect(pro.playback.seek(16)).resolves.toMatchObject({
      ok: true,
      command: 'playback.seek',
      data: publicFields(commandPayload()),
    });
    await expect(pro.commands.get(COMMAND_ID)).resolves.toMatchObject({
      ok: true,
      command: 'commands.get',
      data: publicFields(commandPayload('applied')),
    });
    await expect(
      pro.invoke('playback.next', {}, { idempotencyKey: IDEMPOTENCY_KEY }),
    ).resolves.toMatchObject({ ok: true, idempotencyKey: IDEMPOTENCY_KEY });
    await expect(runLine('playback pause', 'pro', pro.invoke)).resolves.toMatchObject({
      ok: true,
      command: 'playback.pause',
    });
    const mcp = createMcpHandler('pro', pro.invoke, ['playback.play']);
    const response = await mcp({
      id: 1,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
        name: 'playback.play',
        arguments: {},
      },
    });
    expect(response).toMatchObject({
      id: 1,
      result: { isError: false, structuredContent: { ok: true, command: 'playback.play' } },
    });
    // A delivered success carries no key to send again, also when the client made the key.
    expect(JSON.stringify(response)).not.toContain(writes[3]);
    expect(JSON.stringify(response)).not.toContain(API_KEY);
    expect(writes).toHaveLength(4);
    expect(new Set(writes).size).toBe(4);
    expect(writes[1]).toBe(IDEMPOTENCY_KEY);
    expect(
      setup.facadeFetch.mock.calls
        .map((call) => JSON.parse(String(call[1]?.body)).command)
        .filter(Boolean),
    ).toEqual([
      { type: 'seek', positionSeconds: 16 },
      { type: 'next' },
      { type: 'pause' },
      { type: 'play' },
    ]);
  });
});
