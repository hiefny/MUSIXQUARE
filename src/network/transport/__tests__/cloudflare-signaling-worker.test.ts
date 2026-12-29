import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createStandardRoomAccountAssertion,
  createStandardRoomAccountDeletionAssertion,
} from '../../../../cloudflare/standard-room-account-assertion.ts';
import {
  REMOTE_SHARE_UPLOAD_ASSERTION_KEYRING_PREFIX,
  verifyRemoteShareUploadAssertion,
} from '../../../../cloudflare/remote-share-upload-assertion.ts';
import {
  APP_BUILD_MAX,
  APP_UPDATE_REQUIRED_CODE,
  APP_UPDATE_REQUIRED_ERROR_TYPE,
} from '../../../../cloudflare/app-build-floor-contract.ts';
import {
  ABUSE_RATE_CONSUME_PATH,
  APP_BUILD_FLOOR_STATUS_HEADERS,
  APP_BUILD_FLOOR_STATUS_PATH,
  clearServiceMaintenanceCacheForTests,
  readAppBuildFloor,
  readFailStaticServiceMaintenance,
  SERVICE_CONTROL_READ_TIMEOUT_MS,
  SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_ENABLED_HEADER,
  SERVICE_CONTROL_STATUS_PATH,
  SERVICE_CONTROL_STATUS_REVISION_HEADER,
  SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_VERSION_HEADER,
} from '../../../../cloudflare/service-maintenance.ts';

type WorkerModule = {
  MusixquareRoom: new (
    state: FakeDurableObjectState,
    env?: Record<string, unknown>,
  ) => {
    fetch(request: Request): Promise<Response>;
    webSocketMessage(ws: FakeSocket, raw: unknown): Promise<void>;
    webSocketClose(ws: FakeSocket): Promise<void>;
    webSocketError(ws: FakeSocket): Promise<void>;
    alarm(): Promise<void>;
  };
  default: {
    fetch(
      request: Request,
      env: Record<string, unknown>,
      context?: { waitUntil(task: Promise<unknown>): void },
    ): Promise<Response>;
  };
};

type SignalingProtocolModule = {
  WS_MESSAGE_MAX_BYTES: number;
  hasExactKeys(value: unknown, required: string[], optional?: string[]): boolean;
  isRecord(value: unknown): boolean;
  isStandardRoomIdentityMutation(message: unknown): boolean;
  isValidPeerId(peerId: unknown): boolean;
  normalizeProBroadcastTargets(value: unknown): string[] | null;
  normalizeProRealtimeFrame(value: unknown): unknown;
  normalizeProServerEvent(value: unknown): unknown;
  rawMessageByteLength(raw: unknown): number | null;
  validateIncomingMessage(message: unknown, role: string): 'valid' | 'ignore' | 'oversized';
};

type LegacyRoomMeta = {
  v: 1;
  roomSecret: string | null;
  roomPassword: string;
  hostPeerId: string | null;
  hostReleaseAt: number;
};

type CurrentRoomMeta = {
  v: 2;
  roomSecret: string | null;
  roomPassword: string;
  roomPasswordVerifier: {
    v: number;
    algorithm: string;
    digest: string;
  } | null;
  hostPeerId: string | null;
  hostReleaseAt: number;
};

type RoomMeta = LegacyRoomMeta | CurrentRoomMeta;

type ProTicketPayload = {
  v: 1;
  kind: 'pro-signaling';
  roomCode: string;
  roomGeneration: number;
  participantId: string;
  memberId?: string;
  displayName: string;
  role?: 'member';
  coordinatorEpoch: number;
  presenceRevision: number;
  presenceIncarnationId: string;
  ticketSequence: number;
  jti: string;
  iat: number;
  exp: number;
};

const originalResponse = globalThis.Response;
const NEGOTIATION_ID = 'negotiation_test_000001';
const PRO_SIGNALING_WEBSOCKET_PROTOCOL = 'mxqr.pro-signaling.v1';
const PRO_SIGNALING_TICKET_PROTOCOL_PREFIX = 'mxqr.ticket.';
const REMOTE_SHARE_UPLOAD_ASSERTION_SECRET =
  'remote-share-upload-assertion-secret-for-signaling-tests';
const REMOTE_SHARE_UPLOAD_ASSERTION_CURRENT_SECRET =
  'next-remote-share-upload-assertion-secret-for-signaling-tests';
const REMOTE_SHARE_UPLOAD_ASSERTION_KEYRING = `${REMOTE_SHARE_UPLOAD_ASSERTION_KEYRING_PREFIX}${JSON.stringify(
  {
    v: 1,
    current: {
      kid: '2026-09-current',
      secret: REMOTE_SHARE_UPLOAD_ASSERTION_CURRENT_SECRET,
    },
    previous: { kid: '2026-08-old', secret: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET },
  },
)}`;
const REMOTE_SHARE_UPLOAD_ASSERTION_DUPLICATE_SECRET_KEYRING = `${REMOTE_SHARE_UPLOAD_ASSERTION_KEYRING_PREFIX}${JSON.stringify(
  {
    v: 1,
    current: { kid: 'current', secret: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET },
    previous: { kid: 'previous', secret: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET },
  },
)}`;
const REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST = Object.freeze({
  type: 'remote-share-upload-assertion-request',
  correlationId: `rsaq_${'c'.repeat(32)}`,
  actorId: `rsa_${'a'.repeat(43)}`,
  requestId: `rs3_${'r'.repeat(43)}`,
  sessionId: 1_800_000_000_000,
  queueItemId: '10000000-0000-4000-8000-000000000001',
  size: 4,
  bodySha256: 'A'.repeat(43),
});
const originalWebSocketPair = (globalThis as typeof globalThis & { WebSocketPair?: unknown })
  .WebSocketPair;
let workerModule: WorkerModule;
let signalingProtocol: SignalingProtocolModule;

class FakeResponse {
  body: unknown;
  status: number;
  headers: unknown;
  webSocket?: FakeSocket;

  constructor(
    body: unknown,
    init: { status?: number; headers?: unknown; webSocket?: FakeSocket } = {},
  ) {
    this.body = body;
    this.status = init.status ?? 200;
    this.headers = init.headers;
    this.webSocket = init.webSocket;
  }
}

class FakeSocket {
  accepted = false;
  closed = false;
  readyState = 1;
  closeEvents: { code?: number; reason?: string }[] = [];
  sent: string[] = [];
  tags: string[] = [];
  private attachment: unknown = null;

  constructor(readonly side: 'client' | 'server' = 'server') {}

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.readyState = 3;
    this.closeEvents.push({ code, reason });
  }

  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment(): unknown {
    return structuredClone(this.attachment);
  }
}

class FakeWebSocketPair {
  static pairs: FakeWebSocketPair[] = [];

  client: FakeSocket;
  server: FakeSocket;

  constructor() {
    this.client = new FakeSocket('client');
    this.server = new FakeSocket('server');
    FakeWebSocketPair.pairs.push(this);
  }
}

class FakeStorage {
  data = new Map<string, unknown>();
  alarmTime: number | null = null;
  /** Whether the object still has a store: any write makes one, also deleteAlarm. */
  exists = false;
  deleteAllCalls = 0;
  transactionCalls = 0;

  async get(key: string): Promise<unknown> {
    return structuredClone(this.data.get(key));
  }

  async put(key: string, value: unknown): Promise<void> {
    this.data.set(key, structuredClone(value));
    this.exists = true;
  }

  async transaction(
    callback: (transaction: {
      put(key: string, value: unknown): Promise<void>;
      delete(key: string): Promise<void>;
    }) => Promise<void>,
  ): Promise<void> {
    this.transactionCalls += 1;
    const staged = new Map(this.data);
    await callback({
      put: async (key: string, value: unknown): Promise<void> => {
        staged.set(key, structuredClone(value));
      },
      delete: async (key: string): Promise<void> => {
        staged.delete(key);
      },
    });
    this.data = staged;
  }

  async list(): Promise<Map<string, unknown>> {
    return new Map([...this.data.entries()].map(([key, value]) => [key, structuredClone(value)]));
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }

  async deleteAll(): Promise<void> {
    this.deleteAllCalls += 1;
    this.data.clear();
    this.alarmTime = null;
    this.exists = false;
  }

  async setAlarm(time: number): Promise<void> {
    this.alarmTime = time;
    this.exists = true;
  }

  async getAlarm(): Promise<number | null> {
    return this.alarmTime;
  }

  async deleteAlarm(): Promise<void> {
    this.alarmTime = null;
    this.exists = true;
  }
}

class FakeDurableObjectState {
  id: { name?: string };
  storage = new FakeStorage();
  sockets: FakeSocket[] = [];
  waitUntilTasks: Promise<unknown>[] = [];

  constructor(name?: string) {
    this.id = name ? { name } : {};
  }

  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T> {
    return callback();
  }

  acceptWebSocket(ws: FakeSocket, tags: string[] = []): void {
    ws.accepted = true;
    ws.tags = tags;
    this.sockets.push(ws);
  }

  getWebSockets(): FakeSocket[] {
    return this.sockets.filter((ws) => !ws.closed);
  }

  waitUntil(task: Promise<unknown>): void {
    this.waitUntilTasks.push(Promise.resolve(task));
  }

  async flushWaitUntil(): Promise<void> {
    while (this.waitUntilTasks.length > 0) {
      const tasks = this.waitUntilTasks.splice(0);
      await Promise.all(tasks);
    }
  }
}

function installWorkerGlobals(): void {
  FakeWebSocketPair.pairs = [];
  Object.defineProperty(globalThis, 'Response', {
    configurable: true,
    value: FakeResponse,
  });
  Object.defineProperty(globalThis, 'WebSocketPair', {
    configurable: true,
    value: FakeWebSocketPair,
  });
}

function restoreWorkerGlobals(): void {
  Object.defineProperty(globalThis, 'Response', {
    configurable: true,
    value: originalResponse,
  });
  if (originalWebSocketPair === undefined) {
    delete (globalThis as typeof globalThis & { WebSocketPair?: unknown }).WebSocketPair;
  } else {
    Object.defineProperty(globalThis, 'WebSocketPair', {
      configurable: true,
      value: originalWebSocketPair,
    });
  }
}

function wsRequest(roomId: string, role: 'host' | 'guest', peerId: string): Request {
  const url = new URL(`https://signal.example.test/api/rooms/${roomId}/ws`);
  url.searchParams.set('role', role);
  url.searchParams.set('peerId', peerId);

  return {
    url: url.toString(),
    headers: {
      get(name: string): string | null {
        return name.toLowerCase() === 'upgrade' ? 'websocket' : null;
      },
    },
  } as Request;
}

function wsRequestWithLegacyHostSecret(roomId: string, peerId: string, secret: string): Request {
  const request = wsRequest(roomId, 'host', peerId);
  const url = new URL(request.url);
  url.searchParams.set('secret', secret);
  return { ...request, url: url.toString() } as Request;
}

const PRO_SIGNALING_SECRET = 'pro-signaling-test-secret-with-at-least-32-bytes';
const STANDARD_WS_RATE_OBJECT_PREFIX = 'musixquare-standard-ws-open-rate-v1:';
const STANDARD_WS_RATE_STATE_KEY = 'standard-ws-open-rate-state-v1';
const STANDARD_WS_RATE_CONSUME_PATH = '/internal/standard-ws-open-rate/v1/consume';
const STANDARD_ACCOUNT_ASSERTION_SECRET =
  'standard-room-account-assertion-test-secret-at-least-32-bytes';
const STANDARD_ROOM_PIN_PEPPER = 'standard-room-pin-pepper-test-secret-at-least-32-bytes';
const STANDARD_ROOM_PIN_NEXT_PEPPER = 'standard-room-pin-next-pepper-test-secret-at-least-32-bytes';
const STANDARD_ROOM_PIN_PEPPER_KEYRING = `mxqr-keyring-v1:${JSON.stringify({
  v: 1,
  current: { kid: 'pin-2026-b', secret: STANDARD_ROOM_PIN_NEXT_PEPPER },
  previous: { kid: 'pin-2026-a', secret: STANDARD_ROOM_PIN_PEPPER },
})}`;
const TEST_PIN_MUTATION_ID = 'test-pin-mutation-0000000000000001';
const STANDARD_ACCOUNT_ID = 'acct_0123456789abcdefghijkl';

function base64Url(bytes: Uint8Array): string {
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function proTicket(
  overrides: Partial<ProTicketPayload> = {},
  secret = PRO_SIGNALING_SECRET,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: ProTicketPayload = {
    v: 1,
    kind: 'pro-signaling',
    roomCode: '000001',
    roomGeneration: 0,
    participantId: 'pro-member-1',
    displayName: 'Peer 1',
    role: 'member',
    coordinatorEpoch: 1,
    presenceRevision: 1,
    presenceIncarnationId: 'presence-incarnation-0001',
    ticketSequence: 1,
    jti: 'ticket-identifier-0001',
    iat: now - 1,
    exp: now + 60,
    ...overrides,
  };
  const encodedPayload = base64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encodedPayload)),
  );
  return `${encodedPayload}.${base64Url(signature)}`;
}

async function proWsRequest(
  overrides: Partial<ProTicketPayload> = {},
  query: Record<string, string> = {},
): Promise<Request> {
  const ticket = await proTicket(overrides);
  const roomCode = overrides.roomCode ?? '000001';
  const url = new URL(`https://signal.example.test/api/pro-rooms/${roomCode}/ws`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return requestLike(url.toString(), {
    Upgrade: 'websocket',
    'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
  });
}

function proProtocolHeader(ticket: string): string {
  return `${PRO_SIGNALING_WEBSOCKET_PROTOCOL}, ${PRO_SIGNALING_TICKET_PROTOCOL_PREFIX}${ticket}`;
}

async function joinProMember(
  room: InstanceType<WorkerModule['MusixquareRoom']>,
  overrides: Partial<ProTicketPayload>,
): Promise<FakeSocket> {
  await room.fetch(await proWsRequest(overrides));
  return lastServer();
}

function broadcastProPresence(
  room: InstanceType<WorkerModule['MusixquareRoom']>,
  presenceRevision: number,
  targets: string[],
  coordinatorEpoch = 1,
): Promise<Response> {
  return room.fetch(
    new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-mxqr-pro-room-code': '000001',
        'x-mxqr-pro-room-generation': '0',
      },
      body: JSON.stringify({
        roomCode: '000001',
        coordinatorEpoch,
        targets,
        event: { type: 'pro-presence-snapshot', presenceRevision },
      }),
    }),
  );
}

function requestLike(url: string, headers: Record<string, string> = {}): Request {
  const normalizedHeaders = new Map(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
  return {
    url,
    headers: {
      get(name: string): string | null {
        return normalizedHeaders.get(name.toLowerCase()) ?? null;
      },
    },
  } as Request;
}

function workerEnv(options: { rateStateSeed?: unknown; rateFetchError?: Error } = {}): {
  env: Record<string, unknown>;
  idFromName: ReturnType<typeof vi.fn>;
  roomGet: ReturnType<typeof vi.fn>;
  roomFetch: ReturnType<typeof vi.fn>;
  rateObjectStates: Map<string, FakeDurableObjectState>;
} {
  const roomFetch = vi.fn(async () => new Response(null, { status: 101 }));
  const room = { fetch: roomFetch };
  const rateObjectStates = new Map<string, FakeDurableObjectState>();
  const rateObjects = new Map<string, InstanceType<WorkerModule['MusixquareRoom']>>();
  const idFromName = vi.fn((name: string) => name);
  const roomGet = vi.fn((id: string) => {
    const name = String(id);
    if (!name.startsWith(STANDARD_WS_RATE_OBJECT_PREFIX)) return room;
    if (options.rateFetchError) {
      return {
        fetch: vi.fn(async () => {
          throw options.rateFetchError;
        }),
      };
    }
    let rateObject = rateObjects.get(name);
    if (!rateObject) {
      const state = new FakeDurableObjectState(name);
      if (Object.prototype.hasOwnProperty.call(options, 'rateStateSeed')) {
        state.storage.data.set(STANDARD_WS_RATE_STATE_KEY, structuredClone(options.rateStateSeed));
      }
      rateObject = new workerModule.MusixquareRoom(state);
      rateObjects.set(name, rateObject);
      rateObjectStates.set(name, state);
    }
    return rateObject;
  });
  return {
    env: {
      MUSIXQUARE_ROOMS: {
        idFromName,
        get: roomGet,
      },
    },
    idFromName,
    roomGet,
    roomFetch,
    rateObjectStates,
  };
}

function maintenanceBinding(enabled = true): Record<string, unknown> {
  const serviceStatus = {
    enabled,
    revision: enabled ? 1 : 0,
    updatedAt: enabled ? Date.now() : null,
    activatedAt: enabled ? Date.now() : null,
  };
  return {
    getByName: vi.fn(() => ({
      fetch: vi.fn(async (request: Request) =>
        request.method === 'HEAD'
          ? new originalResponse(null, { status: 404 })
          : originalResponse.json({ serviceStatus }),
      ),
    })),
  };
}

function atomicRateBinding(
  barrierCalls: number,
  initialCount = 0,
): {
  binding: Record<string, unknown>;
  rateFetchCount(): number;
} {
  const counts = new Map<string, number>();
  const tails = new Map<string, Promise<void>>();
  let rateFetches = 0;
  let releaseBarrier: (() => void) | null = null;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });
  return {
    binding: {
      getByName: vi.fn((name: string) => ({
        fetch: async (request: Request): Promise<Response> => {
          const path = new URL(request.url).pathname;
          if (path === SERVICE_CONTROL_STATUS_PATH) {
            if (request.method === 'HEAD') return new originalResponse(null, { status: 404 });
            return originalResponse.json({
              serviceStatus: {
                enabled: false,
                revision: 0,
                updatedAt: null,
                activatedAt: null,
              },
            });
          }
          expect(path).toBe(ABUSE_RATE_CONSUME_PATH);
          rateFetches += 1;
          if (rateFetches === barrierCalls) releaseBarrier?.();
          await barrier;
          const body = (await request.json()) as { limit: number; windowMs: number; cost: number };
          const previous = tails.get(name) || Promise.resolve();
          let release!: () => void;
          const next = new Promise<void>((resolve) => {
            release = resolve;
          });
          tails.set(
            name,
            previous.then(() => next),
          );
          await previous;
          try {
            const count = counts.get(name) ?? initialCount;
            const allowed = count + body.cost <= body.limit;
            const nextCount = allowed ? count + body.cost : count;
            counts.set(name, nextCount);
            return originalResponse.json({
              allowed,
              limit: body.limit,
              remaining: body.limit - nextCount,
              resetAtMs: Date.now() + body.windowMs,
              retryAfterSeconds: allowed ? 0 : Math.ceil(body.windowMs / 1_000),
            });
          } finally {
            release();
          }
        },
      })),
    },
    rateFetchCount: () => rateFetches,
  };
}

function hangingMaintenanceBinding(): {
  binding: Record<string, unknown>;
  fetch: ReturnType<typeof vi.fn>;
} {
  const fetch = vi.fn(() => new Promise<Response>(() => {}));
  return {
    binding: {
      getByName: vi.fn(() => ({ fetch })),
    },
    fetch,
  };
}

function gatedInactiveMaintenanceBinding(): {
  binding: Record<string, unknown>;
  entered: Promise<void>;
  release(): void;
} {
  let markEntered!: () => void;
  let releaseGate!: () => void;
  const entered = new Promise<void>((resolve) => {
    markEntered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  return {
    binding: {
      getByName: vi.fn(() => ({
        fetch: vi.fn(async (request: Request) => {
          if (request.method === 'HEAD') return new originalResponse(null, { status: 404 });
          markEntered();
          await gate;
          return originalResponse.json({
            serviceStatus: {
              enabled: false,
              revision: 0,
              updatedAt: null,
              activatedAt: null,
            },
          });
        }),
      })),
    },
    entered,
    release: releaseGate,
  };
}

function proAuthorityNamespace(
  handler: (request: Request) => Promise<Response> = async () =>
    new originalResponse(
      JSON.stringify({
        allowed: true,
        roomCode: '000001',
        roomGeneration: 0,
        memberId: 'member_authorized000000001',
        role: 'controller',
        permission: 'chat.notice',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ),
): {
  binding: {
    idFromName: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
  };
  roomFetch: ReturnType<typeof vi.fn>;
} {
  const roomFetch = vi.fn(handler);
  return {
    binding: {
      idFromName: vi.fn((roomCode: string) => `pro-room:${roomCode}`),
      get: vi.fn(() => ({ fetch: roomFetch })),
    },
    roomFetch,
  };
}

function lastServer(): FakeSocket {
  const pair = FakeWebSocketPair.pairs.at(-1);
  if (!pair) throw new Error('missing fake WebSocketPair');
  return pair.server;
}

function sent(ws: FakeSocket): Array<Record<string, unknown>> {
  return ws.sent.map((item) => {
    const parsed: unknown = JSON.parse(item);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Expected a JSON object frame');
    }
    return parsed as Record<string, unknown>;
  });
}

const DEFAULT_RECONNECT_SECRET = 's'.repeat(43);
const OTHER_RECONNECT_SECRET = 'x'.repeat(43);
const RECENT_RECONNECT_SECRET = 'r'.repeat(43);

function createMetricsEnv() {
  const events: Array<{ bucketMinute: number; event: string }> = [];
  return {
    events,
    env: {
      MUSIXQUARE_ADMIN_DB: {
        prepare: vi.fn(() => ({
          bind: vi.fn((bucketMinute: number, ...names: string[]) => ({
            run: vi.fn(async () => {
              events.push(...names.map((event) => ({ bucketMinute, event })));
            }),
          })),
        })),
      },
    },
  };
}

const STATUS_PROBE_CLAIM_URL = 'https://signaling.internal/internal/status-probe/v1/claim';

function statusProbeClaimRequest(
  body: unknown = { v: 1, roomId: '123456' },
  options: { method?: string; url?: string; contentType?: string } = {},
): Request {
  const method = options.method ?? 'POST';
  return new Request(options.url ?? STATUS_PROBE_CLAIM_URL, {
    method,
    headers: { 'content-type': options.contentType ?? 'application/json' },
    ...(method === 'GET' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

async function claimStatusProbe(
  room: InstanceType<WorkerModule['MusixquareRoom']>,
  ...request: Parameters<typeof statusProbeClaimRequest>
): Promise<{ status: number; body: unknown }> {
  const response = await room.fetch(statusProbeClaimRequest(...request));
  return { status: response.status, body: JSON.parse(String(response.body)) };
}

async function createHostRoom(): Promise<{
  room: InstanceType<WorkerModule['MusixquareRoom']>;
  state: FakeDurableObjectState;
  host: FakeSocket;
}> {
  const state = new FakeDurableObjectState();
  const room = new workerModule.MusixquareRoom(state, {
    MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
  });
  const host = await authenticateHost(room, 'host-1', 'secret-a');
  return { room, state, host };
}

async function authenticateHost(
  room: InstanceType<WorkerModule['MusixquareRoom']>,
  peerId: string,
  secret: string,
  accountAssertion?: string,
  desiredRoomPassword = '',
): Promise<FakeSocket> {
  await room.fetch(wsRequest('123456', 'host', peerId));
  const host = lastServer();
  await room.webSocketMessage(
    host,
    JSON.stringify({
      type: 'host-auth',
      secret,
      desiredRoomPassword,
      pinMutationId: TEST_PIN_MUTATION_ID,
      ...(accountAssertion === undefined ? {} : { accountAssertion }),
    }),
  );
  if (sent(host).some((message) => message.type === 'peer-open')) {
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: desiredRoomPassword,
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
  }
  return host;
}

async function createPasswordRoom(): Promise<{
  room: InstanceType<WorkerModule['MusixquareRoom']>;
  state: FakeDurableObjectState;
  host: FakeSocket;
}> {
  const setup = await createHostRoom();
  await setup.room.webSocketMessage(
    setup.host,
    JSON.stringify({
      type: 'room-password-set',
      password: '12345678',
      pinMutationId: TEST_PIN_MUTATION_ID,
    }),
  );
  return setup;
}

async function createLegacyPasswordRoom(
  env: Record<string, unknown> = {
    MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
  },
): Promise<{
  room: InstanceType<WorkerModule['MusixquareRoom']>;
  state: FakeDurableObjectState;
  host: FakeSocket;
}> {
  const state = new FakeDurableObjectState();
  await state.storage.put('roomMeta', {
    v: 1,
    roomSecret: 'secret-a',
    roomPassword: '12345678',
    hostPeerId: null,
    hostReleaseAt: 0,
  } satisfies LegacyRoomMeta);
  const room = new workerModule.MusixquareRoom(state, env);
  const host = await authenticateHost(room, 'host-1', 'secret-a', undefined, '12345678');
  return { room, state, host };
}

async function joinGuest(
  room: InstanceType<WorkerModule['MusixquareRoom']>,
  peerId: string,
  options: {
    password?: string;
    reconnectSecret?: string | null;
    accountAssertion?: string;
  } = {},
): Promise<FakeSocket> {
  await room.fetch(wsRequest('123456', 'guest', peerId));
  const guest = lastServer();
  const reconnectSecret =
    options.reconnectSecret === undefined ? DEFAULT_RECONNECT_SECRET : options.reconnectSecret;
  await room.webSocketMessage(
    guest,
    JSON.stringify({
      type: 'guest-auth',
      password: options.password ?? '',
      ...(reconnectSecret ? { reconnectSecret } : {}),
      ...(options.accountAssertion ? { accountAssertion: options.accountAssertion } : {}),
    }),
  );
  return guest;
}

async function standardAccountAssertion(input: {
  peerId: string;
  role: 'host' | 'guest';
  nickname?: string;
  accountId?: string;
  roomCode?: string;
}): Promise<string> {
  const assertion = await createStandardRoomAccountAssertion(
    {
      accountId: input.accountId ?? STANDARD_ACCOUNT_ID,
      nickname: input.nickname ?? 'Minsu',
      roomCode: input.roomCode ?? '123456',
      peerId: input.peerId,
      role: input.role,
    },
    STANDARD_ACCOUNT_ASSERTION_SECRET,
  );
  if (!assertion) throw new Error('failed to create standard-room assertion');
  return assertion;
}

async function standardAccountDeletionAssertion(input: {
  peerId: string;
  role: 'host' | 'guest';
  accountId?: string;
  roomCode?: string;
}): Promise<string> {
  const assertion = await createStandardRoomAccountDeletionAssertion(
    {
      accountId: input.accountId ?? STANDARD_ACCOUNT_ID,
      roomCode: input.roomCode ?? '123456',
      peerId: input.peerId,
      role: input.role,
    },
    STANDARD_ACCOUNT_ASSERTION_SECRET,
  );
  if (!assertion) throw new Error('failed to create standard-room deletion assertion');
  return assertion;
}

beforeAll(async () => {
  const signalingWorkerModulePath = '../../../../cloudflare/signaling-worker.ts';
  workerModule = (await import(signalingWorkerModulePath)) as WorkerModule;
  signalingProtocol = await vi.importActual<SignalingProtocolModule>(
    '../../../../cloudflare/signaling-protocol.ts',
  );
});

beforeEach(() => {
  installWorkerGlobals();
});

afterEach(() => {
  vi.useRealTimers();
  restoreWorkerGlobals();
});

afterAll(() => {
  restoreWorkerGlobals();
});

describe('Cloudflare signaling failure boundary diagnostics', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves a rejected public Worker dispatch and emits only safe context', async () => {
    const routed = workerEnv();
    const error = Object.assign(new Error('private-room=123456 token=private-token'), {
      retryable: true,
      remote: true,
    });
    routed.roomFetch.mockRejectedValueOnce(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const request = requestLike(
      'https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=private-peer',
      { Origin: 'https://musixquare.com', Upgrade: 'websocket', Authorization: 'private-token' },
    );

    await expect(workerModule.default.fetch(request, routed.env)).rejects.toBe(error);

    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[SignalingDiagnostic]',
      expect.objectContaining({
        objectKind: 'worker',
        operation: 'fetch',
        disposition: 'propagated',
        retryable: true,
        remote: true,
        errorCode: 'unknown',
      }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|123456|signal\.example/);
  });

  it.each(['fetch', 'alarm'] as const)(
    'preserves room runtime failure in %s',
    async (operation) => {
      const state = new FakeDurableObjectState();
      const room = new workerModule.MusixquareRoom(state);
      const error = new Error('private-storage-failure');
      if (operation === 'fetch') {
        vi.spyOn(state, 'acceptWebSocket').mockImplementation(() => {
          throw error;
        });
      } else {
        vi.spyOn(state.storage, 'get').mockRejectedValue(error);
      }
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});

      const pending =
        operation === 'fetch'
          ? room.fetch(wsRequest('123456', 'host', 'private-peer'))
          : room.alarm();
      await expect(pending).rejects.toBe(error);
      expect(log).toHaveBeenCalledExactlyOnceWith(
        '[SignalingDiagnostic]',
        expect.objectContaining({
          objectKind: 'room',
          operation,
          disposition: 'propagated',
        }),
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain('private');
    },
  );

  it('keeps host authentication receive-order claims synchronous and reports failed persistence', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);
    await room.fetch(wsRequest('123456', 'host', 'private-peer'));
    await state.flushWaitUntil();
    const host = lastServer();
    const error = new Error('private-host-persistence');
    vi.spyOn(state.storage, 'put').mockRejectedValueOnce(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const message = room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'host-auth',
        secret: 'private-secret',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
    expect(host.deserializeAttachment()).toMatchObject({ authStarted: true });
    await expect(message).rejects.toBe(error);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[SignalingDiagnostic]',
      expect.objectContaining({
        objectKind: 'room',
        operation: 'webSocketMessage',
        disposition: 'propagated',
      }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('private');
  });

  it('labels a socket-error cleanup failure once and leaves its retry convergent', async () => {
    const { room, state, host } = await createHostRoom();
    const error = new Error('private-close-persistence');
    vi.spyOn(state.storage, 'put').mockRejectedValueOnce(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    host.close();

    await expect(room.webSocketError(host)).rejects.toBe(error);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[SignalingDiagnostic]',
      expect.objectContaining({
        objectKind: 'room',
        operation: 'webSocketError',
        disposition: 'propagated',
      }),
    );
    await expect(room.webSocketError(host)).resolves.toBeUndefined();
    expect(await state.storage.get('roomMeta')).toMatchObject({ hostPeerId: null });
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('does not diagnose ordinary close/error cleanup or admission denials as exceptions', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { room, state, host } = await createHostRoom();
    const guest = await joinGuest(room, 'normal-guest');
    guest.close();
    await room.webSocketError(guest);
    await room.webSocketClose(guest);
    host.close();
    await room.webSocketClose(host);
    await room.webSocketError(host);
    await state.flushWaitUntil();
    const rejected = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/123456/ws', {
        Origin: 'https://untrusted.example',
        Upgrade: 'websocket',
      }),
      workerEnv().env,
    );
    expect(rejected.status).toBe(403);
    expect(log).not.toHaveBeenCalled();
  });

  it('reports synchronous room rehydration failure without replacing the thrown object', () => {
    const state = new FakeDurableObjectState();
    const original = new Error('private-rehydration');
    vi.spyOn(state, 'getWebSockets').mockImplementation(() => {
      throw original;
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      new workerModule.MusixquareRoom(state);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(original);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[SignalingDiagnostic]',
      expect.objectContaining({
        objectKind: 'room',
        operation: 'initialize',
        disposition: 'propagated',
      }),
    );
  });

  it('identifies rate-object initialization and propagation without leaking its HMAC identity', async () => {
    const state = new FakeDurableObjectState(`${STANDARD_WS_RATE_OBJECT_PREFIX}${'P'.repeat(43)}`);
    const original = new Error('private-rate-storage');
    vi.spyOn(state.storage, 'get').mockRejectedValue(original);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = new workerModule.MusixquareRoom(state);
    await expect(
      room.fetch(
        new Request(`https://signaling-rate.internal${STANDARD_WS_RATE_CONSUME_PATH}`, {
          method: 'POST',
        }),
      ),
    ).rejects.toBe(original);
    expect(
      log.mock.calls.map(([, record]) => ({
        objectKind: record.objectKind,
        operation: record.operation,
      })),
    ).toEqual([
      { objectKind: 'rate_limit', operation: 'initialize' },
      { objectKind: 'rate_limit', operation: 'fetch' },
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|PPPP|signaling-rate\.internal/);
  });
});

describe('Cloudflare signaling protocol validation boundaries', () => {
  it('measures every supported WebSocket frame representation without coercion', () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);

    expect(signalingProtocol.rawMessageByteLength('한')).toBe(3);
    expect(
      signalingProtocol.rawMessageByteLength(
        'x'.repeat(signalingProtocol.WS_MESSAGE_MAX_BYTES + 1),
      ),
    ).toBe(signalingProtocol.WS_MESSAGE_MAX_BYTES + 1);
    expect(signalingProtocol.rawMessageByteLength(bytes.buffer)).toBe(4);
    expect(signalingProtocol.rawMessageByteLength(bytes.subarray(1, 3))).toBe(2);
    expect(signalingProtocol.rawMessageByteLength({ byteLength: 4 })).toBeNull();
  });

  it('keeps record, exact-key, peer-id, and identity-mutation checks fail closed', () => {
    expect(signalingProtocol.isRecord({})).toBe(true);
    expect(signalingProtocol.isRecord(null)).toBe(false);
    expect(signalingProtocol.isRecord([])).toBe(false);
    expect(signalingProtocol.hasExactKeys({ required: 1 }, ['required'])).toBe(true);
    expect(
      signalingProtocol.hasExactKeys({ required: 1, optional: 2 }, ['required'], ['optional']),
    ).toBe(true);
    expect(signalingProtocol.hasExactKeys({ required: 1, extra: 2 }, ['required'])).toBe(false);
    expect(signalingProtocol.hasExactKeys({}, ['required'])).toBe(false);
    expect(signalingProtocol.isValidPeerId('peer_01-valid')).toBe(true);
    expect(signalingProtocol.isValidPeerId('bad.peer')).toBe(false);
    expect(signalingProtocol.isValidPeerId(42)).toBe(false);

    for (const type of [
      'account-identity-refresh',
      'account-identity-clear',
      'account-identity-delete',
    ]) {
      expect(signalingProtocol.isStandardRoomIdentityMutation({ type })).toBe(true);
    }
    expect(signalingProtocol.isStandardRoomIdentityMutation({ type: 'signal-offer' })).toBe(false);
    expect(signalingProtocol.isStandardRoomIdentityMutation(null)).toBe(false);
  });

  it('normalizes bounded PRO server events and rejects dangerous object keys', () => {
    const event = {
      type: 'pro-playback-commit',
      sequence: 3,
      nested: { enabled: true, value: null },
      items: [1, 'two'],
    };
    expect(signalingProtocol.normalizeProServerEvent(event)).toEqual(event);

    for (const forbiddenKey of ['', '__proto__', 'prototype', 'constructor', 'x'.repeat(65)]) {
      const candidate: Record<string, unknown> = { type: 'pro-playback-commit', safe: true };
      Object.defineProperty(candidate, forbiddenKey, { enumerable: true, value: true });
      expect(signalingProtocol.normalizeProServerEvent(candidate)).toBeNull();
    }
    expect(
      signalingProtocol.normalizeProServerEvent({
        type: 'pro-presence-snapshot',
        presenceRevision: -1,
      }),
    ).toBeNull();
    expect(
      signalingProtocol.normalizeProServerEvent({
        type: 'pro-playback-commit',
        value: Number.POSITIVE_INFINITY,
      }),
    ).toBeNull();
  });

  it('validates PRO broadcast targets and each realtime channel boundary', () => {
    const incarnation = 'presence-boundary-0001';
    const eventId = 'protocol-event-0001';
    const commandId = 'protocol-command-0001';
    const frame = (channel: string, payload: Record<string, unknown>) => ({
      type: 'pro-realtime',
      version: 1,
      eventId,
      channel,
      payload,
    });

    expect(signalingProtocol.normalizeProBroadcastTargets([incarnation])).toEqual([incarnation]);
    expect(signalingProtocol.normalizeProBroadcastTargets('not-an-array')).toBeNull();
    expect(signalingProtocol.normalizeProBroadcastTargets(Array(101).fill(incarnation))).toBeNull();
    expect(signalingProtocol.normalizeProBroadcastTargets([incarnation, incarnation])).toBeNull();
    expect(signalingProtocol.normalizeProBroadcastTargets([42])).toBeNull();

    expect(
      signalingProtocol.normalizeProRealtimeFrame(frame('presence', { state: 'active' })),
    ).toMatchObject({ channel: 'presence', payload: { state: 'active' } });
    expect(
      signalingProtocol.normalizeProRealtimeFrame(
        frame('control-ready', { commandId, sequence: 0, ready: true }),
      ),
    ).toMatchObject({ channel: 'control-ready', payload: { commandId, sequence: 0, ready: true } });
    expect(
      signalingProtocol.normalizeProRealtimeFrame(
        frame('clock', { requestId: 0, clientSentAtMs: 1 }),
      ),
    ).toMatchObject({ channel: 'clock', payload: { requestId: 0, clientSentAtMs: 1 } });

    const invalidFrames = [
      frame('chat', { kind: 'unknown' }),
      frame('chat', {
        kind: 'bot-result',
        requestId: 'protocol-request-0001',
        result: { kind: 'unknown' },
      }),
      frame('presence', { state: 'idle' }),
      frame('presence', { state: 'active', extra: true }),
      frame('control-ready', { commandId: 'short', sequence: 0, ready: true }),
      frame('control-ready', { commandId, sequence: -1, ready: true }),
      frame('control-ready', { commandId, sequence: 0, ready: 'yes' }),
      frame('clock', { requestId: -1, clientSentAtMs: 1 }),
      frame('clock', { requestId: 0, clientSentAtMs: Number.NaN }),
      frame('clock', { requestId: 0, clientSentAtMs: -1 }),
      frame('future-channel', {}),
      { ...frame('presence', { state: 'active' }), extra: true },
      { ...frame('presence', { state: 'active' }), eventId: 'short' },
      { ...frame('presence', { state: 'active' }), payload: [] },
    ];
    for (const invalidFrame of invalidFrames) {
      expect(signalingProtocol.normalizeProRealtimeFrame(invalidFrame)).toBeNull();
    }
  });

  it('normalizes the strict targeted PRO system-audio signaling union', () => {
    const frame = (payload: Record<string, unknown>) => ({
      type: 'pro-realtime',
      version: 1,
      eventId: 'system-audio-event-0001',
      channel: 'system-audio-signal',
      payload,
    });
    const common = {
      targetParticipantId: 'system-audio-target-0001',
      generation: 7,
      publicationId: 'system-audio-publication-0001',
      negotiationId: 'system-audio-negotiation-0001',
    };
    const probeOffer = {
      ...common,
      kind: 'offer',
      direction: 'publisher',
      phase: 'probe',
      description: { type: 'offer', sdp: 'v=0\r\n' },
    };
    const offer = {
      ...probeOffer,
      phase: 'media',
      trackId: 'captured-stereo-track',
    };
    const answer = {
      ...common,
      kind: 'answer',
      direction: 'subscriber',
      phase: 'media',
      description: { type: 'answer', sdp: 'v=0\r\n' },
    };
    const candidate = {
      ...common,
      kind: 'candidate',
      direction: 'publisher',
      candidate: {
        candidate: 'candidate:1 1 UDP 1 123e4567-e89b-42d3-a456-426614174000.local 9 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
        usernameFragment: null,
      },
    };
    const close = {
      ...common,
      kind: 'close',
      direction: 'subscriber',
      reason: 'fallback',
    };

    expect(signalingProtocol.normalizeProRealtimeFrame(frame(probeOffer))).toMatchObject({
      channel: 'system-audio-signal',
      payload: probeOffer,
    });
    expect(signalingProtocol.normalizeProRealtimeFrame(frame(offer))).toMatchObject({
      channel: 'system-audio-signal',
      payload: offer,
    });
    expect(signalingProtocol.normalizeProRealtimeFrame(frame(answer))).toMatchObject({
      channel: 'system-audio-signal',
      payload: answer,
    });
    expect(signalingProtocol.normalizeProRealtimeFrame(frame(candidate))).toMatchObject({
      channel: 'system-audio-signal',
      payload: candidate,
    });
    expect(
      signalingProtocol.normalizeProRealtimeFrame(
        frame({
          ...candidate,
          candidate: {
            ...candidate.candidate,
            candidate: `${candidate.candidate.candidate} generation 0 raddr 192.168.1.20 rport 5000`,
          },
        }),
      ),
    ).toMatchObject({
      channel: 'system-audio-signal',
      payload: candidate,
    });
    expect(signalingProtocol.normalizeProRealtimeFrame(frame(close))).toMatchObject({
      channel: 'system-audio-signal',
      payload: close,
    });

    const invalidPayloads = [
      { ...offer, direction: 'subscriber' },
      { ...answer, direction: 'publisher' },
      { ...probeOffer, trackId: 'stereo-track' },
      { ...offer, phase: 'probe' },
      { ...probeOffer, phase: 'media' },
      { ...offer, phase: 'unknown' },
      { ...answer, phase: 'unknown' },
      (({ phase: _phase, ...withoutPhase }) => withoutPhase)(offer),
      (({ phase: _phase, ...withoutPhase }) => withoutPhase)(answer),
      { ...offer, trackId: '' },
      { ...offer, trackId: 'x'.repeat(161) },
      { ...offer, trackIds: { L: 'left', R: 'right' } },
      { ...answer, trackId: 'stereo-track' },
      {
        ...probeOffer,
        description: {
          type: 'offer',
          sdp: 'v=0\r\na=candidate:1 1 udp 1 192.168.1.20 5000 typ host\r\n',
        },
      },
      {
        ...answer,
        description: {
          type: 'answer',
          sdp: 'v=0\r\na=remote-candidates:1 192.168.1.20 5000\r\n',
        },
      },
      {
        ...answer,
        description: { type: 'answer', sdp: 'v=0\r\na=end-of-candidates\r\n' },
      },
      {
        ...probeOffer,
        description: { type: 'offer', sdp: 'v=0\r\nc=IN IP4 192.168.1.20\r\n' },
      },
      {
        ...answer,
        description: { type: 'answer', sdp: 'v=0\r\nc=IN IP6 fd00::20\r\n' },
      },
      { ...candidate, phase: 'probe' },
      {
        ...candidate,
        candidate: {
          ...candidate.candidate,
          candidate: 'candidate:1 1 TCP 1 192.168.1.20 9 typ host tcptype active',
        },
      },
      {
        ...candidate,
        candidate: {
          ...candidate.candidate,
          candidate: 'candidate:1 2 UDP 1 192.168.1.20 5000 typ host',
        },
      },
      {
        ...candidate,
        candidate: {
          ...candidate.candidate,
          candidate: 'candidate:1 1 UDP 1 192.168.1.20 5000 typ srflx',
        },
      },
      {
        ...candidate,
        candidate: {
          ...candidate.candidate,
          candidate: 'candidate:1 1 UDP 1 192.168.1.20 5000 typ host',
        },
      },
      {
        ...candidate,
        candidate: {
          ...candidate.candidate,
          candidate: 'candidate:1 1 UDP 1 arbitrary.local 5000 typ host',
        },
      },
      { ...close, phase: 'media' },
      { ...candidate, candidate: { candidate: 'candidate:1', extra: true } },
      { ...candidate, candidate: { candidate: 'x'.repeat(4 * 1024) } },
      { ...close, reason: 'unknown' },
      { ...close, generation: 0 },
      { ...close, publicationId: 'short' },
      { ...close, negotiationId: 'short' },
      { ...close, extra: true },
    ];
    for (const payload of invalidPayloads) {
      expect(signalingProtocol.normalizeProRealtimeFrame(frame(payload))).toBeNull();
    }
    expect(
      signalingProtocol.normalizeProRealtimeFrame(
        frame({
          ...offer,
          description: { type: 'offer', sdp: 'x'.repeat(48 * 1024 + 1) },
        }),
      ),
    ).toBeNull();
  });

  it('rejects malformed ICE metadata and covers role-specific terminal messages', () => {
    const guestCandidate = (candidate: Record<string, unknown>) => ({
      type: 'signal-candidate',
      to: 'host',
      negotiationId: NEGOTIATION_ID,
      candidate,
    });
    expect(
      signalingProtocol.validateIncomingMessage(
        guestCandidate({
          candidate: 'candidate:1',
          sdpMid: null,
          sdpMLineIndex: null,
          usernameFragment: null,
        }),
        'guest',
      ),
    ).toBe('valid');
    for (const candidate of [
      { candidate: 'candidate:1', sdpMid: 1 },
      { candidate: 'candidate:1', sdpMLineIndex: -1 },
      { candidate: 'candidate:1', sdpMLineIndex: 1.5 },
      { candidate: 'candidate:1', usernameFragment: 1 },
    ]) {
      expect(signalingProtocol.validateIncomingMessage(guestCandidate(candidate), 'guest')).toBe(
        'ignore',
      );
    }

    expect(
      signalingProtocol.validateIncomingMessage(
        { type: 'media-close', to: 'host', callId: 'call-1' },
        'guest',
      ),
    ).toBe('valid');
    expect(
      signalingProtocol.validateIncomingMessage(
        { type: 'media-close', to: 'host', callId: 'bad.call' },
        'guest',
      ),
    ).toBe('ignore');
    expect(
      signalingProtocol.validateIncomingMessage(
        {
          type: 'guest-auth',
          password: '',
          reconnectSecret: 'r'.repeat(43),
          accountAssertion: 'x'.repeat(2049),
        },
        'pending',
      ),
    ).toBe('ignore');

    const hostIdentityFrames = [
      { type: 'account-identity-refresh', accountAssertion: 'assertion' },
      { type: 'account-identity-clear' },
      { type: 'account-identity-delete', deletionAssertion: 'assertion' },
    ];
    for (const message of hostIdentityFrames) {
      expect(signalingProtocol.validateIncomingMessage(message, 'host')).toBe('valid');
      expect(signalingProtocol.validateIncomingMessage({ ...message, extra: true }, 'host')).toBe(
        'ignore',
      );
    }
    expect(
      signalingProtocol.validateIncomingMessage(
        { type: 'media-close', to: 'guest-1', callId: 'call-1' },
        'host',
      ),
    ).toBe('valid');
    expect(
      signalingProtocol.validateIncomingMessage(
        { type: 'media-close', to: 'guest-1', callId: 'bad.call' },
        'host',
      ),
    ).toBe('ignore');
    expect(
      signalingProtocol.validateIncomingMessage({ type: 'future-message', to: 'guest-1' }, 'host'),
    ).toBe('ignore');
    expect(
      signalingProtocol.validateIncomingMessage({ type: 'future-message' }, 'future-role'),
    ).toBe('ignore');
    for (const malformed of [null, [], {}, { type: 1 }, { type: 'x'.repeat(65) }]) {
      expect(signalingProtocol.validateIncomingMessage(malformed, 'host')).toBe('ignore');
    }
  });

  it('keeps Remote Share authority frames exact, scalar-typed, and host-only', () => {
    expect(
      signalingProtocol.validateIncomingMessage(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST, 'host'),
    ).toBe('valid');
    expect(
      signalingProtocol.validateIncomingMessage(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST, 'guest'),
    ).toBe('ignore');

    for (const mutation of [
      { correlationId: { toString: () => REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.correlationId } },
      { actorId: 1 },
      { requestId: null },
      { sessionId: String(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.sessionId) },
      { queueItemId: {} },
      { size: 4.5 },
      { bodySha256: ['A'.repeat(43)] },
      { extraCapability: true },
    ]) {
      expect(
        signalingProtocol.validateIncomingMessage(
          { ...REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST, ...mutation },
          'host',
        ),
      ).toBe('ignore');
    }
  });
});

describe('Cloudflare signaling Remote Share host assertions', () => {
  it('issues an exact request-bound assertion only to the current host without advertising it', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    // Old-version removal train 3 (survey OV-F08): the peer-open carries no
    // assertion or keyring marker; the App requests on any admitted host socket.
    expect(sent(host)[0]).toEqual({
      type: 'peer-open',
      peerId: '123456',
      roomId: '123456',
      roomPasswordMutationId: TEST_PIN_MUTATION_ID,
      roomPasswordApplied: true,
    });

    host.sent.length = 0;
    await room.webSocketMessage(host, JSON.stringify(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST));
    const response = sent(host)[0];
    expect(response).toMatchObject({
      type: 'remote-share-upload-assertion',
      correlationId: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.correlationId,
      expiresAt: expect.any(Number),
      assertion: expect.any(String),
    });
    const verified = await verifyRemoteShareUploadAssertion(
      String(response.assertion),
      REMOTE_SHARE_UPLOAD_ASSERTION_SECRET,
      {
        roomId: '123456',
        sessionId: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.sessionId,
        queueItemId: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.queueItemId,
        size: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.size,
        actorId: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.actorId,
        requestId: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.requestId,
        bodySha256: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.bodySha256,
      },
    );
    expect(verified).toMatchObject({ roomId: '123456', hostPeerId: 'host-1' });
  });

  it('answers REMOTE_SHARE_UPLOAD_ASSERTION_UNAVAILABLE with a weak or ambiguous dedicated secret', async () => {
    // With no peer-open marker to withhold (survey OV-F08), a Worker that
    // cannot sign refuses each request with its own error.
    for (const [secret, peerId] of [
      ['too-short', 'host-1'],
      [REMOTE_SHARE_UPLOAD_ASSERTION_DUPLICATE_SECRET_KEYRING, 'host-2'],
    ] as const) {
      const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
        MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: secret,
      });
      const host = await authenticateHost(room, peerId, 'secret-a');
      expect(sent(host)[0]).toMatchObject({ type: 'peer-open', roomId: '123456' });
      host.sent.length = 0;

      await room.webSocketMessage(host, JSON.stringify(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST));
      expect(sent(host)).toEqual([
        {
          type: 'remote-share-upload-assertion-error',
          correlationId: REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST.correlationId,
          errorType: 'REMOTE_SHARE_UPLOAD_ASSERTION_UNAVAILABLE',
        },
      ]);
    }
  });

  it('signs new assertions with the keyring current kid while retaining previous verification', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: REMOTE_SHARE_UPLOAD_ASSERTION_KEYRING,
    });
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    host.sent.length = 0;

    await room.webSocketMessage(host, JSON.stringify(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST));
    const response = sent(host)[0];
    const verified = await verifyRemoteShareUploadAssertion(
      String(response.assertion),
      REMOTE_SHARE_UPLOAD_ASSERTION_KEYRING,
    );

    expect(response).toMatchObject({ type: 'remote-share-upload-assertion' });
    expect(verified).toMatchObject({
      roomId: '123456',
      hostPeerId: 'host-1',
      kid: '2026-09-current',
    });
  });

  it('ignores guest, malformed, and replaced-host assertion requests without relaying them', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    const guest = await joinGuest(room, 'guest-1');
    host.sent.length = 0;
    guest.sent.length = 0;

    await room.webSocketMessage(guest, JSON.stringify(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST));
    await room.webSocketMessage(
      host,
      JSON.stringify({ ...REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST, unexpected: true }),
    );
    expect(sent(host)).toEqual([]);
    expect(sent(guest)).toEqual([]);

    const replacement = await authenticateHost(room, 'host-2', 'secret-a');
    expect(replacement).not.toBe(host);
    host.sent.length = 0;
    await room.webSocketMessage(host, JSON.stringify(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST));
    expect(sent(host)).toEqual([]);
    expect(sent(guest)).toEqual([]);
  });

  it('does not answer a host replaced while assertion signing is in flight', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    host.sent.length = 0;

    vi.restoreAllMocks();
    const originalSign = crypto.subtle.sign.bind(crypto.subtle);
    let releaseSigning!: () => void;
    let signingStarted!: () => void;
    const signingGate = new Promise<void>((resolve) => {
      releaseSigning = resolve;
    });
    const enteredSigning = new Promise<void>((resolve) => {
      signingStarted = resolve;
    });
    vi.spyOn(crypto.subtle, 'sign').mockImplementation(
      async (algorithm: AlgorithmIdentifier, key: CryptoKey, data: BufferSource) => {
        signingStarted();
        await signingGate;
        return originalSign(algorithm, key, data);
      },
    );

    const issuance = room.webSocketMessage(
      host,
      JSON.stringify(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST),
    );
    await enteredSigning;
    const replacement = await authenticateHost(room, 'host-2', 'secret-a');
    expect(replacement).not.toBe(host);
    releaseSigning();
    await issuance;

    expect(sent(host)).toEqual([]);
    expect(sent(replacement)).not.toContainEqual(
      expect.objectContaining({ type: 'remote-share-upload-assertion' }),
    );
  });

  it('bounds assertion signing bursts per authenticated host socket', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T00:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    host.serializeAttachment({
      ...(host.deserializeAttachment() as Record<string, unknown>),
      remoteShareUploadAssertionTokens: 2,
      remoteShareUploadAssertionUpdatedAt: Date.now(),
    });
    host.sent.length = 0;

    for (let index = 0; index < 3; index += 1) {
      await room.webSocketMessage(
        host,
        JSON.stringify({
          ...REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST,
          correlationId: `rsaq_${String(index).padStart(32, '0')}`,
        }),
      );
    }

    expect(
      sent(host).filter((message) => message.type === 'remote-share-upload-assertion'),
    ).toHaveLength(2);
    expect(sent(host).at(-1)).toEqual({
      type: 'remote-share-upload-assertion-error',
      correlationId: `rsaq_${'2'.padStart(32, '0')}`,
      errorType: 'REMOTE_SHARE_UPLOAD_ASSERTION_RATE_LIMITED',
    });
    expect(host.deserializeAttachment()).toMatchObject({
      remoteShareUploadAssertionTokens: 0,
      remoteShareUploadAssertionUpdatedAt: Date.now(),
    });
  });
});

describe('Cloudflare signaling Worker hibernation behavior', () => {
  it('keeps the cold alternate host limited to root health and Standard-room admission', async () => {
    const health = await workerModule.default.fetch(
      requestLike('https://signal-alt.musixquare.com/?_mxqr_route=probe'),
      workerEnv().env,
    );
    expect(health.status).toBe(200);
    const healthBody = JSON.parse(String((health as unknown as FakeResponse).body));
    expect(healthBody).toMatchObject({
      ok: true,
      service: 'musixquare-signaling',
      websocket: '/api/rooms/:roomId/ws',
    });
    expect(healthBody).not.toHaveProperty('proWebsocket');

    const routed = workerEnv();
    const request = requestLike(
      'https://signal-alt.musixquare.com/api/rooms/123456/ws?role=host&peerId=alternate-host',
      {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      },
    );
    const response = await workerModule.default.fetch(request, routed.env);

    expect(response.status).toBe(101);
    expect(routed.idFromName).toHaveBeenCalledWith('123456');
    expect(routed.roomFetch).toHaveBeenCalledWith(request);
  });

  it('keeps primary-host PRO signaling admission unchanged', async () => {
    const routed = workerEnv();
    routed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = await proTicket({
      roomGeneration: 17,
      participantId: 'primary-pro-member',
    });
    const request = requestLike('https://signal.musixquare.com/api/pro-rooms/000001/ws', {
      Origin: 'https://musixquare.com',
      Upgrade: 'websocket',
      'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
    });

    const response = await workerModule.default.fetch(request, routed.env);

    expect(response.status).toBe(101);
    expect(routed.idFromName).toHaveBeenCalledWith('000001:generation:17');
    expect(routed.roomFetch).toHaveBeenCalledWith(request);
  });

  it.each(['/api/pro-rooms/000001/ws', '/api/rooms/000001/ws?role=host&peerId=reserved-host'])(
    'rejects PRO signaling through the cold alternate host: %s',
    async (path) => {
      const routed = workerEnv();
      routed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
      const response = await workerModule.default.fetch(
        requestLike(`https://signal-alt.musixquare.com${path}`, {
          Origin: 'https://musixquare.com',
          Upgrade: 'websocket',
        }),
        routed.env,
      );

      expect(response.status).toBe(404);
      expect(routed.idFromName).not.toHaveBeenCalled();
      expect(routed.roomFetch).not.toHaveBeenCalled();
    },
  );

  it.each(['/unknown', '/internal/developer/v1/dispatch'])(
    'rejects non-Standard paths through the cold alternate host: %s',
    async (path) => {
      const routed = workerEnv();
      const response = await workerModule.default.fetch(
        requestLike(`https://signal-alt.musixquare.com${path}`),
        routed.env,
      );

      expect(response.status).toBe(404);
      expect(routed.idFromName).not.toHaveBeenCalled();
      expect(routed.roomFetch).not.toHaveBeenCalled();
    },
  );

  it('blocks top-level and room-object admission while service maintenance is active', async () => {
    const routed = workerEnv();
    routed.env.MUSIXQUARE_SERVICE_CONTROL = maintenanceBinding();
    const topLevel = await workerModule.default.fetch(
      wsRequest('123456', 'host', 'host-maintenance'),
      routed.env,
    );
    expect(topLevel.status).toBe(503);
    expect(routed.idFromName).not.toHaveBeenCalled();

    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MUSIXQUARE_SERVICE_CONTROL: maintenanceBinding(),
    });
    const objectResponse = await room.fetch(wsRequest('123456', 'host', 'host-maintenance'));
    expect(objectResponse.status).toBe(503);
    expect(FakeWebSocketPair.pairs).toHaveLength(0);
  });

  it('keeps an alarm alive while blocking pending websocket work in maintenance', async () => {
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {};
    const room = new workerModule.MusixquareRoom(state, env);
    await room.fetch(wsRequest('123456', 'host', 'host-maintenance'));
    const socket = lastServer();
    const beforeStorage = structuredClone([...state.storage.data.entries()]);

    env.MUSIXQUARE_SERVICE_CONTROL = maintenanceBinding();
    await room.webSocketMessage(
      socket,
      JSON.stringify({
        type: 'host-auth',
        secret: 'ignored',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
    expect(socket.closed).toBe(true);
    expect(socket.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'SERVICE_MAINTENANCE' });
    await room.webSocketClose(socket);
    expect([...state.storage.data.entries()]).toEqual(beforeStorage);

    state.storage.alarmTime = null;
    const beforeAlarm = Date.now();
    await room.alarm();
    expect(state.storage.alarmTime).toBeGreaterThanOrEqual(beforeAlarm + 59_000);
  });

  it('persists host departure and expires stale guests during maintenance idempotently', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-03T00:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {};
    const room = new workerModule.MusixquareRoom(state, env);
    const host = await authenticateHost(room, 'host-maintenance', 'secret-maintenance');
    const guest = await joinGuest(room, 'guest-maintenance');
    env.MUSIXQUARE_SERVICE_CONTROL = maintenanceBinding();

    host.close();
    await room.webSocketClose(host);
    const released = (await state.storage.get('roomMeta')) as RoomMeta;
    expect(released).toMatchObject({
      roomSecret: 'secret-maintenance',
      hostPeerId: null,
      hostReleaseAt: Date.now() + 120_000,
    });
    expect(state.storage.alarmTime).toBe(released.hostReleaseAt);

    await room.webSocketClose(host);
    expect(await state.storage.get('roomMeta')).toEqual(released);
    expect(state.storage.alarmTime).toBe(released.hostReleaseAt);

    vi.advanceTimersByTime(120_000);
    await room.alarm();

    expect(guest.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'ROOM_EXPIRED' });
    expect(await state.storage.get('roomMeta')).toEqual({
      v: 2,
      roomSecret: null,
      roomPassword: '',
      roomPasswordVerifier: null,
      hostPeerId: null,
      hostReleaseAt: 0,
    });
    expect(await state.storage.get('guestReconnectBindings')).toEqual({ v: 1, entries: [] });
    expect(state.storage.alarmTime).toBe(Date.now() + 60_000);
  });

  it('does not wait for service control on close and converges after a bounded failed read', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-03T01:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {};
    const room = new workerModule.MusixquareRoom(state, env);
    const host = await authenticateHost(room, 'host-hanging-control', 'secret-hanging-control');
    const guest = await joinGuest(room, 'guest-hanging-control');
    const hanging = hangingMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = hanging.binding;

    host.close();
    await room.webSocketClose(host);
    expect(hanging.fetch).not.toHaveBeenCalled();

    vi.advanceTimersByTime(120_000);
    const alarm = room.alarm();
    await Promise.resolve();
    expect(hanging.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SERVICE_CONTROL_READ_TIMEOUT_MS);
    await alarm;

    expect(guest.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'ROOM_EXPIRED' });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: null,
      hostPeerId: null,
      hostReleaseAt: 0,
    });
    expect(state.storage.alarmTime).toBe(Date.now() + 60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retries host close persistence after an interrupted storage write', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-03T02:00:00.000Z'));
    const { room, state, host } = await createHostRoom();
    const internals = room as unknown as {
      saveRoomMeta(meta: RoomMeta): Promise<RoomMeta>;
    };
    const original = new Error('simulated close persistence failure');
    vi.spyOn(internals, 'saveRoomMeta').mockRejectedValueOnce(original);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    host.close();
    await expect(room.webSocketClose(host)).rejects.toBe(original);
    expect(log.mock.calls.filter(([marker]) => marker === '[SignalingDiagnostic]')).toEqual([
      [
        '[SignalingDiagnostic]',
        expect.objectContaining({
          objectKind: 'room',
          operation: 'webSocketClose',
          disposition: 'propagated',
          errorCode: 'unknown',
        }),
      ],
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(original.message);
    expect(await state.storage.get('roomMeta')).toMatchObject({
      hostPeerId: 'host-1',
      hostReleaseAt: 0,
    });

    await expect(room.webSocketClose(host)).resolves.toBeUndefined();
    expect(await state.storage.get('roomMeta')).toMatchObject({
      hostPeerId: null,
      hostReleaseAt: Date.now() + 120_000,
    });
    expect(state.storage.alarmTime).toBe(Date.now() + 120_000);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('rejects non-WebSocket room requests before Durable Object lookup', async () => {
    const { env, idFromName } = workerEnv();
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=audit-probe'),
      env,
    );

    expect(response.status).toBe(426);
    expect(idFromName).not.toHaveBeenCalled();
  });

  it('rejects untrusted WebSocket origins before Durable Object lookup', async () => {
    const { env, idFromName } = workerEnv();
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=audit-probe', {
        Origin: 'https://evil.example',
        Upgrade: 'websocket',
      }),
      env,
    );

    expect(response.status).toBe(403);
    expect(idFromName).not.toHaveBeenCalled();
  });

  it.each([
    // Retired Apps-in-Toss origins.
    'https://musixquare.apps.tossmini.com',
    'https://musixquare.private-apps.tossmini.com',
    'https://unrelated.apps.tossmini.com',
    'https://another-app.apps.tossmini.com',
    'https://musixquare.toss.im',
    'https://musixquare.toss-internal.com',
  ])('rejects a Toss WebSocket origin before Durable Object lookup: %s', async (origin) => {
    const { env, idFromName } = workerEnv();
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/123456/ws?role=host&peerId=toss-probe', {
        Origin: origin,
        Upgrade: 'websocket',
      }),
      env,
    );

    expect(response.status).toBe(403);
    expect(idFromName).not.toHaveBeenCalled();
  });

  it('rejects malformed room peers before Durable Object lookup', async () => {
    const { env, idFromName } = workerEnv();
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=bad!peer', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      }),
      env,
    );

    expect(response.status).toBe(400);
    expect(idFromName).not.toHaveBeenCalled();
  });

  it('routes a standard host without requiring a secret in its URL', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    const request = requestLike(
      'https://signal.example.test/api/rooms/123456/ws?role=host&peerId=current-host',
      {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      },
    );

    const response = await workerModule.default.fetch(request, env);

    expect(response.status).toBe(101);
    expect(idFromName).toHaveBeenCalledWith('123456');
    expect(roomFetch).toHaveBeenCalledWith(request);
    expect(new URL(request.url).searchParams.get('secret')).toBeNull();
  });

  it('hard-limits barrier-concurrent WebSocket opens across room codes before routing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-26T00:00:00.000Z'));
    const routed = workerEnv();
    const control = atomicRateBinding(121);
    routed.env.MUSIXQUARE_SERVICE_CONTROL = control.binding;
    routed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const open = (index: number) => {
      const roomId = String(100_000 + index);
      return workerModule.default.fetch(
        requestLike(
          `https://signal.example.test/api/rooms/${roomId}/ws?role=guest&peerId=rate-peer-${index}`,
          {
            Origin: 'https://musixquare.com',
            Upgrade: 'websocket',
            'CF-Connecting-IP': '203.0.113.121',
          },
        ),
        routed.env,
      );
    };

    const responses = await Promise.all(Array.from({ length: 121 }, (_, index) => open(index)));

    expect(responses.filter((response) => response.status === 101)).toHaveLength(120);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(1);
    expect(routed.roomFetch).toHaveBeenCalledTimes(120);
    expect(routed.rateObjectStates.size).toBe(1);
    expect(control.rateFetchCount()).toBe(0);
  });

  it('isolates standard WebSocket-open limits by HMAC-protected client IP', async () => {
    // All 121 opens must land in one fixed 60-second rate window.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-26T00:00:00.000Z'));
    const routed = workerEnv();
    routed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const open = (ip: string, peerId: string) =>
      workerModule.default.fetch(
        requestLike(`https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=${peerId}`, {
          Origin: 'https://musixquare.com',
          Upgrade: 'websocket',
          'CF-Connecting-IP': ip,
        }),
        routed.env,
      );

    const firstIp = await Promise.all(
      Array.from({ length: 120 }, (_, index) => open('203.0.113.10', `first-ip-${index}`)),
    );
    const firstIpDenied = await open('203.0.113.10', 'first-ip-denied');
    const secondIpAllowed = await open('203.0.113.11', 'second-ip-allowed');

    expect(firstIp.every((response) => response.status === 101)).toBe(true);
    expect(firstIpDenied.status).toBe(429);
    expect(secondIpAllowed.status).toBe(101);
    expect(routed.rateObjectStates.size).toBe(2);
    expect(
      [...routed.rateObjectStates.keys()].every(
        (name) =>
          name.startsWith(STANDARD_WS_RATE_OBJECT_PREFIX) &&
          !name.includes('203.0.113.10') &&
          !name.includes('203.0.113.11'),
      ),
    ).toBe(true);
  });

  it('fails standard admission closed on corrupt local rate state or a local rate fetch failure', async () => {
    const corrupt = workerEnv({
      rateStateSeed: { v: 1, windowStartMs: 0, resetAtMs: 60_000, count: 'corrupt' },
    });
    corrupt.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const corruptResponse = await workerModule.default.fetch(
      requestLike(
        'https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=corrupt-rate',
        {
          Origin: 'https://musixquare.com',
          Upgrade: 'websocket',
          'CF-Connecting-IP': '203.0.113.12',
        },
      ),
      corrupt.env,
    );
    expect(corruptResponse.status).toBe(503);
    expect(corrupt.roomFetch).not.toHaveBeenCalled();

    const failed = workerEnv({ rateFetchError: new Error('simulated local rate failure') });
    failed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const failedResponse = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=failed-rate', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'CF-Connecting-IP': '203.0.113.13',
      }),
      failed.env,
    );
    expect(failedResponse.status).toBe(503);
    expect(failed.roomFetch).not.toHaveBeenCalled();
  });

  it('keeps the reserved standard rate object unreachable through public room paths', async () => {
    const routed = workerEnv();
    const reservedName = `${STANDARD_WS_RATE_OBJECT_PREFIX}${'A'.repeat(43)}`;
    const reservedObject = new workerModule.MusixquareRoom(
      new FakeDurableObjectState(reservedName),
    );

    const publicResponse = await workerModule.default.fetch(
      requestLike(
        `https://signal.example.test/api/rooms/${reservedName}/ws?role=guest&peerId=reserved-probe`,
        { Origin: 'https://musixquare.com', Upgrade: 'websocket' },
      ),
      routed.env,
    );
    const internalResponse = await workerModule.default.fetch(
      requestLike(`https://signal.example.test${STANDARD_WS_RATE_CONSUME_PATH}`, {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      }),
      routed.env,
    );
    const directRoomResponse = await reservedObject.fetch(
      wsRequest('123456', 'guest', 'reserved-direct-probe'),
    );

    expect(publicResponse.status).toBe(200);
    expect(internalResponse.status).toBe(404);
    expect(directRoomResponse.status).toBe(404);
    expect(routed.idFromName).not.toHaveBeenCalled();
    expect(routed.roomGet).not.toHaveBeenCalled();
  });

  it('expires a reserved standard rate object through its persistent alarm', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-11T12:00:00.000Z'));
    const state = new FakeDurableObjectState(`${STANDARD_WS_RATE_OBJECT_PREFIX}${'B'.repeat(43)}`);
    const rateObject = new workerModule.MusixquareRoom(state);

    const consumed = await rateObject.fetch(
      new Request(`https://signaling-rate.internal${STANDARD_WS_RATE_CONSUME_PATH}`, {
        method: 'POST',
      }),
    );
    expect(consumed.status).toBe(204);
    expect(await state.storage.get(STANDARD_WS_RATE_STATE_KEY)).toMatchObject({ count: 1 });
    expect(state.storage.alarmTime).toBe(Date.now() + 60_000);

    vi.advanceTimersByTime(30_000);
    await rateObject.alarm();
    expect(await state.storage.get(STANDARD_WS_RATE_STATE_KEY)).toMatchObject({ count: 1 });
    expect(state.storage.alarmTime).toBe(Date.now() + 30_000);

    vi.advanceTimersByTime(30_000);
    await rateObject.alarm();
    expect(await state.storage.get(STANDARD_WS_RATE_STATE_KEY)).toBeUndefined();
    expect(state.storage.alarmTime).toBeNull();
    expect(state.storage.exists).toBe(false);

    const nextWindow = await rateObject.fetch(
      new Request(`https://signaling-rate.internal${STANDARD_WS_RATE_CONSUME_PATH}`, {
        method: 'POST',
      }),
    );
    expect(nextWindow.status).toBe(204);
    expect(await state.storage.get(STANDARD_WS_RATE_STATE_KEY)).toMatchObject({ count: 1 });
    expect(state.storage.alarmTime).toBe(Date.now() + 60_000);
  });

  it('uses Service-Control only for maintenance, not standard WebSocket-open consumption', async () => {
    const routed = workerEnv();
    routed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const paths: string[] = [];
    routed.env.MUSIXQUARE_SERVICE_CONTROL = {
      getByName: vi.fn(() => ({
        fetch: vi.fn(async (request: Request) => {
          const path = new URL(request.url).pathname;
          paths.push(path);
          if (path !== SERVICE_CONTROL_STATUS_PATH) throw new Error('unexpected abuse consume');
          if (request.method === 'HEAD') {
            return new originalResponse(null, {
              headers: {
                [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
                [SERVICE_CONTROL_STATUS_ENABLED_HEADER]: '0',
                [SERVICE_CONTROL_STATUS_REVISION_HEADER]: '0',
                [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: 'null',
                [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: 'null',
              },
            });
          }
          return originalResponse.json({
            serviceStatus: {
              enabled: false,
              revision: 0,
              updatedAt: null,
              activatedAt: null,
            },
          });
        }),
      })),
    };

    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/123456/ws?role=host&peerId=local-rate', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'CF-Connecting-IP': '203.0.113.14',
      }),
      routed.env,
    );

    expect(response.status).toBe(101);
    expect(paths).toEqual([SERVICE_CONTROL_STATUS_PATH]);
    expect(paths).not.toContain(ABUSE_RATE_CONSUME_PATH);
  });

  it('does not interpret a retired host secret query at the edge', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    const request = requestLike(
      'https://signal.example.test/api/rooms/123456/ws?role=host&peerId=host&secret=bad!secret',
      {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      },
    );

    const response = await workerModule.default.fetch(request, env);

    expect(response.status).toBe(101);
    expect(idFromName).toHaveBeenCalledWith('123456');
    expect(roomFetch).toHaveBeenCalledWith(request);
  });

  it.each([
    ['000000', 'host'],
    ['000000', 'guest'],
    ['000001', 'host'],
    ['000001', 'guest'],
    ['000002', 'host'],
    ['000002', 'guest'],
  ] as const)(
    'rejects reserved room %s %s claims before Durable Object lookup',
    async (roomId, role) => {
      const { env, idFromName, roomFetch } = workerEnv();
      const url = new URL(`https://signal.example.test/api/rooms/${roomId}/ws`);
      url.searchParams.set('role', role);
      url.searchParams.set('peerId', `${role}-peer`);

      const response = await workerModule.default.fetch(
        requestLike(url.toString(), {
          Origin: 'https://musixquare.com',
          Upgrade: 'websocket',
        }),
        env,
      );

      expect(response.status).toBe(403);
      expect(idFromName).not.toHaveBeenCalled();
      expect(roomFetch).not.toHaveBeenCalled();
      expect(FakeWebSocketPair.pairs).toHaveLength(0);
    },
  );

  it.each([
    ['100000', 'host'],
    ['100000', 'guest'],
    ['999999', 'host'],
    ['999999', 'guest'],
  ] as const)('keeps ordinary room %s %s routing to its Durable Object', async (roomId, role) => {
    const { env, idFromName, roomFetch } = workerEnv();
    const url = new URL(`https://signal.example.test/api/rooms/${roomId}/ws`);
    url.searchParams.set('role', role);
    url.searchParams.set('peerId', `${role}-${roomId}`);
    const response = await workerModule.default.fetch(
      requestLike(url.toString(), {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      }),
      env,
    );

    expect(response.status).toBe(101);
    expect(idFromName).toHaveBeenCalledWith(roomId);
    expect(roomFetch).toHaveBeenCalledTimes(1);
  });

  it('does not let a provisioning allowlist seize an ordinary room code', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_PROVISIONED_ROOM_CODES = '000000, 000001 234567';

    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/rooms/234567/ws?role=guest&peerId=guest-peer', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      }),
      env,
    );

    expect(response.status).toBe(101);
    expect(idFromName).toHaveBeenCalledWith('234567');
    expect(roomFetch).toHaveBeenCalledTimes(1);
  });

  it('rejects a future PRO room without a signed provision ticket before Durable Object lookup', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000002/ws', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader('not-a-ticket'),
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(idFromName).not.toHaveBeenCalled();
    expect(roomFetch).not.toHaveBeenCalled();
  });

  it('defends reserved codes inside the Durable Object before WebSocket acceptance', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);

    const response = await room.fetch(wsRequest('000000', 'host', 'host-1'));

    expect(response.status).toBe(403);
    expect(state.sockets).toHaveLength(0);
    expect(FakeWebSocketPair.pairs).toHaveLength(0);
  });

  it('rejects URL query fields even when the PRO subprotocol ticket is valid', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = await proTicket({ role: 'member', participantId: 'signed-member' });
    const url = new URL('https://signal.example.test/api/pro-rooms/000001/ws');
    url.searchParams.set('role', 'host');
    url.searchParams.set('peerId', 'unsigned-attacker-id');

    const response = await workerModule.default.fetch(
      requestLike(url.toString(), {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(idFromName).not.toHaveBeenCalled();
    expect(roomFetch).not.toHaveBeenCalled();
  });

  it.each([
    [
      'missing stable marker',
      (ticket: string) => `${PRO_SIGNALING_TICKET_PROTOCOL_PREFIX}${ticket}`,
    ],
    [
      'reversed order',
      (ticket: string) =>
        `${PRO_SIGNALING_TICKET_PROTOCOL_PREFIX}${ticket}, ${PRO_SIGNALING_WEBSOCKET_PROTOCOL}`,
    ],
    ['extra protocol', (ticket: string) => `${proProtocolHeader(ticket)}, unrelated.protocol`],
    [
      'duplicate stable marker',
      (ticket: string) => `${PRO_SIGNALING_WEBSOCKET_PROTOCOL}, ${proProtocolHeader(ticket)}`,
    ],
  ] as const)('rejects a PRO WebSocket with %s', async (_label, protocolHeader) => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = await proTicket({ participantId: 'strict-protocol-member' });
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': protocolHeader(ticket),
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(idFromName).not.toHaveBeenCalled();
    expect(roomFetch).not.toHaveBeenCalled();
  });

  it('rejects an untrusted PRO WebSocket origin before Durable Object lookup', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = await proTicket({ participantId: 'origin-probe-member' });
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
        Origin: 'https://evil.example',
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
      env,
    );

    expect(response.status).toBe(403);
    expect(idFromName).not.toHaveBeenCalled();
    expect(roomFetch).not.toHaveBeenCalled();
  });

  it.each([
    ['valid signed ticket', true],
    ['opaque value', false],
  ] as const)('rejects a URL ticket credential permanently: %s', async (_label, signed) => {
    const routed = workerEnv();
    routed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = signed
      ? await proTicket({ participantId: 'query-credential-member' })
      : 'opaque';
    const url = new URL('https://signal.example.test/api/pro-rooms/000001/ws');
    url.searchParams.set('ticket', ticket);

    const response = await workerModule.default.fetch(
      requestLike(url.toString(), {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
      }),
      routed.env,
    );

    expect(response.status).toBe(401);
    expect(JSON.parse(String(response.body))).toEqual({ error: 'INVALID_PRO_SIGNALING_TICKET' });
    expect(routed.idFromName).not.toHaveBeenCalled();
    expect(routed.roomFetch).not.toHaveBeenCalled();
  });

  it('rejects URL ticket credentials inside the Durable Object boundary too', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const ticket = await proTicket({ participantId: 'direct-query-credential-member' });
    const url = new URL('https://signal.example.test/api/pro-rooms/000001/ws');
    url.searchParams.set('ticket', ticket);

    const response = await room.fetch(
      requestLike(url.toString(), {
        Upgrade: 'websocket',
      }),
    );

    expect(response.status).toBe(401);
    expect(state.sockets).toHaveLength(0);
    expect(FakeWebSocketPair.pairs).toHaveLength(0);
  });

  it('selects only the stable PRO protocol and never echoes the bearer ticket', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const ticket = await proTicket({ participantId: 'selected-protocol-member' });
    const response = await room.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
    );

    expect(response.status).toBe(101);
    expect(response.headers).toEqual({
      'Sec-WebSocket-Protocol': PRO_SIGNALING_WEBSOCKET_PROTOCOL,
    });
    expect(JSON.stringify(response.headers)).not.toContain(ticket);
  });

  it('applies the atomic outer limiter to a valid PRO ticket before room routing', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    const control = atomicRateBinding(1, 120);
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    env.MUSIXQUARE_SERVICE_CONTROL = control.binding;
    const ticket = await proTicket({ participantId: 'rate-limited-pro-member' });

    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'CF-Connecting-IP': '203.0.113.122',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
      env,
    );

    expect(response.status).toBe(429);
    expect(idFromName).not.toHaveBeenCalled();
    expect(roomFetch).not.toHaveBeenCalled();
    expect(control.rateFetchCount()).toBe(1);
  });

  it('routes each reusable PRO room generation to an isolated Durable Object name', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = await proTicket({
      roomGeneration: 17,
      participantId: 'generation-seventeen-member',
    });

    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
      env,
    );

    expect(response.status).toBe(101);
    expect(idFromName).toHaveBeenCalledWith('000001:generation:17');
    expect(roomFetch).toHaveBeenCalledTimes(1);
  });

  it('never exposes the private signaling dispatch route through the public Worker', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/internal/developer/v1/dispatch'),
      env,
    );

    expect(response.status).toBe(404);
    expect(idFromName).not.toHaveBeenCalled();
    expect(roomFetch).not.toHaveBeenCalled();
  });

  it('accepts a dynamically provisioned leading-zero room through its signed ticket proof', async () => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = await proTicket({ roomCode: '000002', participantId: 'dynamic-member' });

    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000002/ws', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
      env,
    );

    expect(response.status).toBe(101);
    expect(idFromName).toHaveBeenCalledWith('000002:generation:0');
    expect(roomFetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['wrong signature', async () => proTicket({}, 'wrong-signing-secret')],
    [
      'expired ticket',
      async () => {
        const now = Math.floor(Date.now() / 1000);
        return proTicket({ iat: now - 120, exp: now - 60 });
      },
    ],
    ['room mismatch', async () => proTicket({ roomCode: '000000' })],
    ['blank display name', async () => proTicket({ displayName: '   ' })],
    ['oversized display name', async () => proTicket({ displayName: 'x'.repeat(65) })],
    ['control-character display name', async () => proTicket({ displayName: 'Peer\u0000One' })],
    ['blank-filler display name', async () => proTicket({ displayName: '\u3164' })],
    ['zero-width display name', async () => proTicket({ displayName: 'Peer\u200bOne' })],
    ['nonbreaking-space display name', async () => proTicket({ displayName: 'Peer\u00a0One' })],
    ['invalid room generation', async () => proTicket({ roomGeneration: -1 })],
    ['negative presence revision', async () => proTicket({ presenceRevision: -1 })],
    ['role other than member', async () => proTicket({ role: 'coordinator' as 'member' })],
  ] as const)('rejects a PRO %s before Durable Object lookup', async (_label, makeTicket) => {
    const { env, idFromName, roomFetch } = workerEnv();
    env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    const ticket = await makeTicket();

    const response = await workerModule.default.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
        Origin: 'https://musixquare.com',
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(idFromName).not.toHaveBeenCalled();
    expect(roomFetch).not.toHaveBeenCalled();
  });

  it('re-verifies a PRO ticket inside the Durable Object boundary', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const ticket = await proTicket(
      {
        role: 'member',
        participantId: 'coordinator-device',
        jti: 'coordinator-ticket-0001',
      },
      'wrong-signing-secret',
    );

    const response = await room.fetch(
      requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': proProtocolHeader(ticket),
      }),
    );

    expect(response.status).toBe(401);
    expect(state.sockets).toHaveLength(0);
    expect(FakeWebSocketPair.pairs).toHaveLength(0);
  });

  it('admits every signed PRO participant as an equal member', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
    });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-device',
        displayName: 'Room owner',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const coordinator = lastServer();
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'signed-member',
        jti: 'member-ticket-0000001',
      }),
    );
    const member = lastServer();

    expect(coordinator.deserializeAttachment()).toMatchObject({
      roomKind: 'pro',
      role: 'member',
      roomId: '000001',
      roomGeneration: 0,
      peerId: 'coordinator-device',
      participantId: 'coordinator-device',
      displayName: 'Room owner',
      coordinatorEpoch: 1,
    });
    expect(member.deserializeAttachment()).toMatchObject({
      roomKind: 'pro',
      role: 'member',
      peerId: 'signed-member',
      participantId: 'signed-member',
      displayName: 'Peer 1',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      auth: 'ok',
    });
    expect(sent(member)[0]).toMatchObject({
      type: 'peer-open',
      peerId: 'signed-member',
      roomId: '000001',
      roomGeneration: 0,
    });
    expect(await state.storage.get('proRoomMeta')).toMatchObject({
      v: 2,
      kind: 'pro',
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
    });
    expect(await state.storage.get('proSignalingTicketUses')).toMatchObject({ roomGeneration: 0 });
    expect(await state.storage.get('proSignalingParticipantHighWater')).toMatchObject({
      roomGeneration: 0,
    });
  });

  it.each([
    [
      '1,024 unused tickets',
      'proSignalingTicketUses',
      1_024,
      (index: number, exp: number) => ({
        jti: `kept-ticket-${String(index).padStart(6, '0')}`,
        exp,
      }),
    ],
    [
      '256 people',
      'proSignalingParticipantHighWater',
      256,
      (index: number, exp: number) => ({
        participantId: `kept-member-${index}`,
        presenceIncarnationId: `kept-presence-${String(index).padStart(6, '0')}`,
        ticketSequence: 1,
        exp,
      }),
    ],
  ])(
    'refuses a PRO connection beyond %s until one of them expires',
    async (_label, key, limit, entry) => {
      const exp = Math.floor(Date.now() / 1000) + 60;
      const join = async (entries: unknown[]) => {
        const state = new FakeDurableObjectState();
        await state.storage.put(key, { v: 1, roomGeneration: 0, entries });
        const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
        const member = await joinProMember(room, {});
        const { entries: kept } = (await state.storage.get(key)) as { entries: unknown[] };
        return { kept: kept.length, close: member.closeEvents.at(-1) };
      };
      const entries = Array.from({ length: limit }, (_, index) => entry(index, exp));

      expect(await join(entries)).toEqual({
        kept: limit,
        close: { code: 1013, reason: 'PRO_SIGNALING_TICKET_STATE_UNAVAILABLE' },
      });
      expect(await join([entry(0, 1), ...entries.slice(1)])).toEqual({
        kept: limit,
        close: undefined,
      });
    },
  );

  it('binds PRO signaling state, broadcasts, and decommission tombstones to one generation', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const generation = 23;
    const presenceIncarnationId = 'generation-bound-presence-01';
    const member = await joinProMember(room, {
      roomGeneration: generation,
      participantId: 'generation-bound-member',
      presenceIncarnationId,
      jti: 'generation-bound-ticket-001',
    });

    expect(member.deserializeAttachment()).toMatchObject({
      roomKind: 'pro',
      roomId: '000001',
      roomGeneration: generation,
    });
    expect(await state.storage.get('proRoomMeta')).toMatchObject({
      roomId: '000001',
      roomGeneration: generation,
    });
    expect(await state.storage.get('proSignalingTicketUses')).toMatchObject({
      roomGeneration: generation,
      entries: [{ jti: 'generation-bound-ticket-001' }],
    });
    expect(await state.storage.get('proSignalingParticipantHighWater')).toMatchObject({
      roomGeneration: generation,
      entries: [{ participantId: 'generation-bound-member' }],
    });

    await room.fetch(
      await proWsRequest({
        roomGeneration: generation + 1,
        participantId: 'wrong-generation-member',
        presenceIncarnationId: 'wrong-generation-presence-01',
        jti: 'wrong-generation-ticket-0001',
      }),
    );
    expect(lastServer().closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'PRO_ROOM_GENERATION_MISMATCH',
    });

    const broadcast = (roomGeneration: number) =>
      room.fetch(
        new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': String(roomGeneration),
          },
          body: JSON.stringify({
            roomCode: '000001',
            roomGeneration,
            coordinatorEpoch: 1,
            targets: [presenceIncarnationId],
            event: { type: 'pro-presence-snapshot', presenceRevision: 1 },
          }),
        }),
      );

    expect((await broadcast(generation + 1)).status).toBe(409);
    expect((await broadcast(generation)).status).toBe(200);
    expect(await state.storage.get('proSignalingPresenceAuthority')).toMatchObject({
      roomId: '000001',
      roomGeneration: generation,
      activeIncarnationIds: [presenceIncarnationId],
    });
    expect(sent(member).at(-1)).toMatchObject({
      type: 'pro-server-event',
      roomCode: '000001',
      roomGeneration: generation,
    });

    const requestId = '32345678-1234-4123-8123-123456789abc';
    const decommission = (roomGeneration: number) =>
      room.fetch(
        new Request('https://signaling.internal/internal/admin/v1/decommission', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': String(roomGeneration),
          },
          body: JSON.stringify({ roomCode: '000001', roomGeneration, requestId }),
        }),
      );

    expect((await decommission(generation + 1)).status).toBe(409);
    const deleted = await decommission(generation);
    expect(deleted.status).toBe(200);
    expect(JSON.parse(String(deleted.body))).toMatchObject({
      ok: true,
      roomCode: '000001',
      roomGeneration: generation,
      status: 'decommissioned',
    });
    expect(await state.storage.get('proRoomDecommissioned')).toMatchObject({
      roomCode: '000001',
      roomGeneration: generation,
    });
  });

  it('initializes an empty PRO signaling namespace from the first authoritative presence snapshot', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const presenceIncarnationId = 'initial-presence-incarnation-01';

    const initialized = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 3,
          targets: [presenceIncarnationId],
          event: { type: 'pro-presence-snapshot', presenceRevision: 7 },
        }),
      }),
    );

    expect(initialized.status).toBe(200);
    expect(JSON.parse(String(initialized.body))).toEqual({
      broadcast: true,
      eligible: 0,
      sent: 0,
    });
    expect(await state.storage.get('proRoomMeta')).toEqual({
      v: 2,
      kind: 'pro',
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 3,
    });
    expect(await state.storage.get('proSignalingPresenceAuthority')).toEqual({
      v: 1,
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 3,
      presenceRevision: 7,
      activeIncarnationIds: [presenceIncarnationId],
    });

    const active = await joinProMember(room, {
      participantId: 'initial-active-member',
      coordinatorEpoch: 3,
      presenceRevision: 7,
      presenceIncarnationId,
      jti: 'initial-active-ticket-00001',
    });
    expect(active.closed).toBe(false);
    expect(sent(active)[0]).toMatchObject({ type: 'peer-open', peerId: 'initial-active-member' });

    await room.fetch(
      await proWsRequest({
        participantId: 'initial-inactive-member',
        coordinatorEpoch: 3,
        presenceRevision: 7,
        presenceIncarnationId: 'initial-inactive-presence-01',
        jti: 'initial-inactive-ticket-001',
      }),
    );
    const inactive = lastServer();
    expect(inactive.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'PRO_SIGNALING_PRESENCE_STALE',
    });

    await room.fetch(
      await proWsRequest({
        participantId: 'initial-stale-member',
        coordinatorEpoch: 3,
        presenceRevision: 6,
        presenceIncarnationId: 'initial-stale-presence-01',
        jti: 'initial-stale-ticket-00001',
      }),
    );
    const stale = lastServer();
    expect(stale.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'PRO_SIGNALING_PRESENCE_STALE',
    });
  });

  it('advances a PRO signaling epoch only from an authoritative presence snapshot', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const oldIncarnationId = 'epoch-one-presence-000001';
    const oldMember = await joinProMember(room, {
      participantId: 'epoch-one-member',
      coordinatorEpoch: 1,
      presenceRevision: 3,
      presenceIncarnationId: oldIncarnationId,
      jti: 'epoch-one-ticket-0000001',
    });
    await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: [oldIncarnationId],
          event: { type: 'pro-presence-snapshot', presenceRevision: 3 },
        }),
      }),
    );

    const rejectedFutureEvent = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 2,
          targets: [oldIncarnationId],
          event: { type: 'pro-playback-commit' },
        }),
      }),
    );
    expect(rejectedFutureEvent.status).toBe(409);
    expect(oldMember.closed).toBe(false);
    expect(await state.storage.get('proRoomMeta')).toMatchObject({ coordinatorEpoch: 1 });

    const newIncarnationId = 'epoch-two-presence-000001';
    const advanced = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 2,
          targets: [newIncarnationId],
          event: { type: 'pro-presence-snapshot', presenceRevision: 1 },
        }),
      }),
    );

    expect(advanced.status).toBe(200);
    expect(oldMember.closeEvents.at(-1)).toEqual({
      code: 1012,
      reason: 'PRO_ROOM_EPOCH_ADVANCED',
    });
    expect(await state.storage.get('proRoomMeta')).toEqual({
      v: 2,
      kind: 'pro',
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 2,
    });
    expect(await state.storage.get('proSignalingPresenceAuthority')).toEqual({
      v: 1,
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 2,
      presenceRevision: 1,
      activeIncarnationIds: [newIncarnationId],
    });

    await room.fetch(
      await proWsRequest({
        participantId: 'epoch-one-stale-member',
        coordinatorEpoch: 1,
        presenceRevision: 3,
        presenceIncarnationId: oldIncarnationId,
        jti: 'epoch-one-stale-ticket-01',
      }),
    );
    const staleMember = lastServer();
    expect(staleMember.closed).toBe(true);
    expect(sent(staleMember)[0]).toMatchObject({ message: 'PRO_COORDINATOR_EPOCH_STALE' });

    const newMember = await joinProMember(room, {
      participantId: 'epoch-two-member',
      coordinatorEpoch: 2,
      presenceRevision: 1,
      presenceIncarnationId: newIncarnationId,
      jti: 'epoch-two-ticket-0000001',
    });
    expect(newMember.closed).toBe(false);
    expect(sent(newMember)[0]).toMatchObject({ type: 'peer-open', peerId: 'epoch-two-member' });
  });

  it('broadcasts bounded server events only to exact current PRO presence incarnations', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const alice = await joinProMember(room, {
      participantId: 'member-alice',
      memberId: 'member_accountalice000000000001',
      displayName: 'Alice',
      presenceIncarnationId: 'presence-incarnation-alice',
      jti: 'ticket-identifier-alice',
    });
    const bob = await joinProMember(room, {
      participantId: 'member-bob',
      displayName: 'Bob',
      presenceIncarnationId: 'presence-incarnation-bob01',
      jti: 'ticket-identifier-bob01',
    });
    const carol = await joinProMember(room, {
      participantId: 'member-carol',
      displayName: 'Carol',
      presenceIncarnationId: 'presence-incarnation-carol',
      jti: 'ticket-identifier-carol',
    });
    const rehydratedRoom = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const event = {
      type: 'pro-playback-commit',
      transitionId: null,
      basePlaybackRevision: 6,
      playbackRevision: 7,
    };
    const counts = [alice.sent.length, bob.sent.length, carol.sent.length];

    const response = await rehydratedRoom.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['presence-incarnation-alice', 'presence-incarnation-carol'],
          event,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(JSON.parse(String(response.body))).toEqual({ broadcast: true, eligible: 2, sent: 2 });
    const expected = {
      type: 'pro-server-event',
      version: 1,
      roomCode: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      event,
    };
    expect(sent(alice).at(-1)).toEqual(expected);
    expect(bob.sent).toHaveLength(counts[1]);
    expect(sent(carol).at(-1)).toEqual(expected);
    expect(alice.sent).toHaveLength(counts[0] + 1);
    expect(carol.sent).toHaveLength(counts[2] + 1);
  });

  it('gives the start being prepared to a member whose socket opens after it was sent', async () => {
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
      PRO_SIGNALING_SECRET,
    });
    const present = 'presence-incarnation-alice';
    const entering = 'presence-incarnation-bob01';
    const publish = (event: Record<string, unknown>, targets = [present, entering]) =>
      room.fetch(
        new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify({
            roomCode: '000001',
            coordinatorEpoch: 1,
            targets,
            event,
          }),
        }),
      );
    const prepare = (deadlineAtMs: number) => ({
      type: 'pro-playback-prepare',
      transitionId: 'playback_transition_000001',
      serverTimeMs: deadlineAtMs - 3_000,
      deadlineAtMs,
    });
    let sequence = 0;
    const sockets: FakeSocket[] = [];
    const enter = async (incarnation: string) => {
      sequence += 1;
      const socket = await joinProMember(room, {
        participantId: `member-${incarnation.slice(-5)}`,
        presenceIncarnationId: incarnation,
        ticketSequence: sequence,
        jti: `unreached-prepare-ticket-${String(sequence).padStart(4, '0')}`,
      });
      sockets.push(socket);
      return sent(socket).filter((frame) => frame.type === 'pro-server-event');
    };
    await enter(present);

    const event = prepare(Date.now() + 2_500);
    const response = await publish(event);
    expect(JSON.parse(String(response.body))).toEqual({ broadcast: true, eligible: 1, sent: 1 });
    expect(await enter('presence-incarnation-carol')).toEqual([]);
    const [redelivered, ...more] = await enter(entering);
    expect(more).toEqual([]);
    expect(redelivered).toMatchObject({
      roomCode: '000001',
      coordinatorEpoch: 1,
      event: { ...event, serverTimeMs: expect.any(Number) },
    });
    // Once is enough, and a device that had it gets no second copy.
    expect(await enter(entering)).toEqual([]);
    expect(await enter(present)).toEqual([]);

    // Neither a start that is over nor one whose deadline has passed comes back.
    const late = 'presence-incarnation-dave1';
    for (const type of ['pro-playback-cancel', 'pro-playback-commit']) {
      await publish(prepare(Date.now() + 2_500), [late]);
      await publish({ type, transitionId: event.transitionId }, [late]);
      expect(await enter(late)).toEqual([]);
      sockets.at(-1)!.close();
      await room.webSocketClose(sockets.at(-1)!);
    }
    await publish(prepare(Date.now() - 1), [late]);
    expect(await enter(late)).toEqual([]);
  });

  it('revokes an open PRO socket omitted from the authoritative presence snapshot', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const alice = await joinProMember(room, {
      participantId: 'member-alice',
      displayName: 'Alice',
      presenceIncarnationId: 'presence-incarnation-alice',
      jti: 'presence-revoke-ticket-alice',
    });
    const bob = await joinProMember(room, {
      participantId: 'member-bob',
      displayName: 'Bob',
      presenceIncarnationId: 'presence-incarnation-bob01',
      jti: 'presence-revoke-ticket-bob01',
    });
    const say = (text: string) =>
      room.webSocketMessage(
        bob,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: 'presence-revoked-event-01',
          channel: 'chat',
          payload: { kind: 'message', text, clientTs: 1 },
        }),
      );
    await say('before the removal');
    expect(sent(alice).at(-1)).toMatchObject({ payload: { text: 'before the removal' } });
    const aliceSentBefore = alice.sent.length;

    const response = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['presence-incarnation-alice'],
          event: { type: 'pro-presence-snapshot', presenceRevision: 3, roomRevision: 9 },
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(JSON.parse(String(response.body))).toEqual({ broadcast: true, eligible: 1, sent: 1 });
    expect(alice.sent).toHaveLength(aliceSentBefore + 1);
    expect(bob.closed).toBe(true);
    expect(bob.closeEvents.at(-1)).toEqual({ code: 1008, reason: 'PRO_PRESENCE_REVOKED' });

    // Whoever is no longer in the room says nothing more to it.
    await say('after the removal');
    expect(alice.sent).toHaveLength(aliceSentBefore + 1);
  });

  it('rejects an unused ticket issued before a later removal snapshot', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const removed = await joinProMember(room, {
      participantId: 'removed-member',
      presenceRevision: 3,
      presenceIncarnationId: 'presence-incarnation-removed',
      jti: 'removed-member-ticket-0001',
    });
    const issuedBeforeRemoval = await proWsRequest({
      participantId: 'removed-member',
      presenceRevision: 3,
      presenceIncarnationId: 'presence-incarnation-removed',
      ticketSequence: 2,
      jti: 'removed-member-ticket-0002',
    });

    const snapshot = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: [],
          event: { type: 'pro-presence-snapshot', presenceRevision: 4 },
        }),
      }),
    );
    expect(snapshot.status).toBe(200);
    expect(removed.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'PRO_PRESENCE_REVOKED',
    });

    const response = await room.fetch(issuedBeforeRemoval);
    const rejected = lastServer();
    expect(response.status).toBe(101);
    expect(rejected.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'PRO_SIGNALING_PRESENCE_STALE',
    });
  });

  it('rejects an inactive incarnation at the current authoritative presence revision', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await joinProMember(room, {
      participantId: 'active-member',
      presenceRevision: 5,
      presenceIncarnationId: 'presence-incarnation-active1',
      jti: 'active-member-ticket-00001',
    });
    await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['presence-incarnation-active1'],
          event: { type: 'pro-presence-snapshot', presenceRevision: 5 },
        }),
      }),
    );

    const response = await room.fetch(
      await proWsRequest({
        participantId: 'inactive-member',
        presenceRevision: 5,
        presenceIncarnationId: 'presence-incarnation-inactive',
        jti: 'inactive-member-ticket-001',
      }),
    );
    const rejected = lastServer();
    expect(response.status).toBe(101);
    expect(rejected.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'PRO_SIGNALING_PRESENCE_STALE',
    });
  });

  it.each(['joins', 'leaves'] as const)(
    'admits a delayed PRO ticket while another participant %s',
    async (change) => {
      const state = new FakeDurableObjectState();
      const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
      const incarnation = 'delayed-live-incarnation-01';
      const otherIncarnation = 'other-live-incarnation-001';
      expect((await broadcastProPresence(room, 10, [incarnation, otherIncarnation])).status).toBe(
        200,
      );
      const delayed = await proWsRequest({
        participantId: 'delayed-live-member',
        presenceRevision: 10,
        presenceIncarnationId: incarnation,
        jti: 'delayed-live-ticket-00001',
      });

      // The ticket was current when issued. Another person's presence change
      // overtakes its network handshake without changing this participant.
      const targets =
        change === 'joins'
          ? [incarnation, otherIncarnation, 'new-live-incarnation-00001']
          : [incarnation];
      expect((await broadcastProPresence(room, 11, targets)).status).toBe(200);
      expect((await room.fetch(delayed)).status).toBe(101);
      const admitted = lastServer();
      expect(admitted.closed).toBe(false);
      expect(sent(admitted)[0]).toMatchObject({
        type: 'peer-open',
        peerId: 'delayed-live-member',
      });

      await room.webSocketMessage(
        admitted,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: 'delayed-live-clock-event1',
          channel: 'clock',
          payload: { requestId: 1, clientSentAtMs: 1234 },
        }),
      );
      expect(admitted.closed).toBe(false);
      expect(sent(admitted).at(-1)).toMatchObject({ type: 'pro-clock', requestId: 1 });
    },
  );

  it('admits 30 delayed PRO tickets after interleaved presence snapshots', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const requests: Request[] = [];
    const targets: string[] = [];
    const participantIds: string[] = [];
    for (let index = 1; index <= 30; index += 1) {
      const participantId = `crowd-member-${index}`;
      const incarnation = `crowd-incarnation-${String(index).padStart(8, '0')}`;
      participantIds.push(participantId);
      targets.push(incarnation);
      expect((await broadcastProPresence(room, index, [...targets])).status).toBe(200);
      requests.push(
        await proWsRequest({
          participantId,
          presenceIncarnationId: incarnation,
          presenceRevision: index,
          jti: `crowd-ticket-${String(index).padStart(14, '0')}`,
        }),
      );
    }

    // All tickets are signed and fresh at issuance, but each later join's
    // broadcast reaches signaling before these delayed handshakes do.
    const responses = await Promise.all(requests.map((request) => room.fetch(request)));
    expect(responses.map((response) => response.status)).toEqual(Array(30).fill(101));
    expect(state.sockets).toHaveLength(30);
    expect(state.sockets.every((socket) => !socket.closed)).toBe(true);
    expect(
      state.sockets
        .map((socket) => sent(socket).find((frame) => frame.type === 'peer-open')?.peerId)
        .sort(),
    ).toEqual(participantIds.sort());
  });

  it('rehydrates delayed PRO ticket eligibility while retaining replay and sequence fences', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const incarnation = 'stored-delayed-incarnation';
    expect((await broadcastProPresence(room, 5, [incarnation])).status).toBe(200);
    const delayed = await proWsRequest({
      participantId: 'stored-delayed-member',
      presenceIncarnationId: incarnation,
      presenceRevision: 5,
      jti: 'stored-delayed-ticket-001',
    });
    expect(
      (await broadcastProPresence(room, 6, [incarnation, 'stored-other-incarnation1'])).status,
    ).toBe(200);

    const rehydrated = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await rehydrated.fetch(delayed);
    const live = lastServer();
    expect(live.closed).toBe(false);
    expect(sent(live)[0]).toMatchObject({ type: 'peer-open', peerId: 'stored-delayed-member' });
    await rehydrated.fetch(delayed);
    expect(lastServer().closeEvents.at(-1)?.reason).toBe('PRO_SIGNALING_TICKET_REPLAYED');
    await rehydrated.fetch(
      await proWsRequest({
        participantId: 'stored-delayed-member',
        presenceIncarnationId: incarnation,
        presenceRevision: 5,
        ticketSequence: 1,
        jti: 'stored-delayed-ticket-002',
      }),
    );
    expect(lastServer().closeEvents.at(-1)?.reason).toBe('PRO_SIGNALING_TICKET_STALE');
    expect(live.closed).toBe(false);
  });

  it('rejects an unused old-incarnation ticket before a takeover replacement connects', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const oldIncarnation = 'takeover-old-incarnation1';
    const newIncarnation = 'takeover-new-incarnation2';
    expect((await broadcastProPresence(room, 5, [oldIncarnation])).status).toBe(200);
    const unusedOldTicket = await proWsRequest({
      participantId: 'takeover-member',
      presenceIncarnationId: oldIncarnation,
      presenceRevision: 5,
      ticketSequence: 2,
      jti: 'takeover-unused-ticket01',
    });
    expect((await broadcastProPresence(room, 6, [newIncarnation])).status).toBe(200);
    // No socket has connected, so neither JTI replay nor the sequence fence
    // can reject this request. The exact active incarnation must do so.
    await room.fetch(unusedOldTicket);
    expect(lastServer().closeEvents.at(-1)?.reason).toBe('PRO_SIGNALING_PRESENCE_STALE');
    expect(await state.storage.get('proSignalingTicketUses')).toBeUndefined();
    expect(await state.storage.get('proSignalingParticipantHighWater')).toBeUndefined();

    expect((await broadcastProPresence(room, 5, [oldIncarnation])).status).toBe(409);
    const rehydrated = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await rehydrated.fetch(unusedOldTicket);
    expect(lastServer().closeEvents.at(-1)?.reason).toBe('PRO_SIGNALING_PRESENCE_STALE');
    const replacement = await joinProMember(rehydrated, {
      participantId: 'takeover-member',
      presenceIncarnationId: newIncarnation,
      presenceRevision: 6,
      ticketSequence: 3,
      jti: 'takeover-current-ticket02',
    });
    expect(replacement.closed).toBe(false);
    expect(sent(replacement)[0]).toMatchObject({ type: 'peer-open', peerId: 'takeover-member' });
  });

  it('allows a next-revision join race and then establishes its authoritative live-set', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const alice = await joinProMember(room, {
      participantId: 'race-member-alice',
      presenceRevision: 8,
      presenceIncarnationId: 'race-presence-alice-0001',
      jti: 'race-ticket-alice-000001',
    });
    await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['race-presence-alice-0001'],
          event: { type: 'pro-presence-snapshot', presenceRevision: 8 },
        }),
      }),
    );

    const bob = await joinProMember(room, {
      participantId: 'race-member-bob',
      presenceRevision: 9,
      presenceIncarnationId: 'race-presence-bob-000001',
      jti: 'race-ticket-bob-00000001',
    });
    expect(bob.closed).toBe(false);
    expect(sent(bob)[0]).toMatchObject({ type: 'peer-open', peerId: 'race-member-bob' });

    // The client starts clock calibration immediately after OPEN. Its signed
    // next-revision ticket must remain usable while the matching authoritative
    // snapshot is still racing through the internal service binding.
    await room.webSocketMessage(
      bob,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'race-clock-event-0001',
        channel: 'clock',
        payload: { requestId: 1, clientSentAtMs: 1234 },
      }),
    );
    expect(bob.closed).toBe(false);
    expect(sent(bob).at(-1)).toMatchObject({ type: 'pro-clock', requestId: 1 });

    const snapshot = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['race-presence-bob-000001', 'race-presence-alice-0001'],
          event: { type: 'pro-presence-snapshot', presenceRevision: 9 },
        }),
      }),
    );
    expect(snapshot.status).toBe(200);
    expect(alice.closed).toBe(false);
    expect(bob.closed).toBe(false);
    expect(await state.storage.get('proSignalingPresenceAuthority')).toEqual({
      v: 1,
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      presenceRevision: 9,
      activeIncarnationIds: ['race-presence-alice-0001', 'race-presence-bob-000001'],
    });

    const rejectedRollback = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: [],
          event: { type: 'pro-presence-snapshot', presenceRevision: 8 },
        }),
      }),
    );
    const rejectedFork = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['race-presence-alice-0001'],
          event: { type: 'pro-presence-snapshot', presenceRevision: 9 },
        }),
      }),
    );
    expect(rejectedRollback.status).toBe(409);
    expect(rejectedFork.status).toBe(409);
    expect(alice.closed).toBe(false);
    expect(bob.closed).toBe(false);
  });

  it('rehydrates the authoritative presence fence from Durable Object storage', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const active = await joinProMember(room, {
      participantId: 'stored-active-member',
      presenceRevision: 12,
      presenceIncarnationId: 'stored-active-presence-01',
      jti: 'stored-active-ticket-00001',
    });
    await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['stored-active-presence-01'],
          event: { type: 'pro-presence-snapshot', presenceRevision: 12 },
        }),
      }),
    );

    const rehydratedRoom = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const response = await rehydratedRoom.fetch(
      await proWsRequest({
        participantId: 'stored-inactive-member',
        presenceRevision: 12,
        presenceIncarnationId: 'stored-inactive-presence1',
        jti: 'stored-inactive-ticket-001',
      }),
    );
    const rejected = lastServer();

    expect(response.status).toBe(101);
    expect(active.closed).toBe(false);
    expect(rejected.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'PRO_SIGNALING_PRESENCE_STALE',
    });
  });

  it('rejects stale, malformed, duplicate-target, deep, and oversized server broadcasts', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const member = await joinProMember(room, {
      participantId: 'broadcast-member',
      presenceIncarnationId: 'broadcast-presence-0001',
      jti: 'broadcast-ticket-000001',
    });
    const initialSentCount = member.sent.length;
    const broadcast = (body: unknown) =>
      room.fetch(
        new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify(body),
        }),
      );
    const base = {
      roomCode: '000001',
      coordinatorEpoch: 1,
      targets: ['broadcast-presence-0001'],
      event: {
        type: 'pro-presence-snapshot',
        presenceRevision: 1,
        revision: 1,
        participants: [],
      },
    };

    expect(
      (
        await broadcast({
          ...base,
          coordinatorEpoch: 2,
          event: { type: 'pro-playback-commit' },
        })
      ).status,
    ).toBe(409);
    expect((await broadcast({ ...base, unexpected: true })).status).toBe(400);
    expect(
      (
        await broadcast({
          ...base,
          targets: ['broadcast-presence-0001', 'broadcast-presence-0001'],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await broadcast({
          ...base,
          event: { type: 'unknown-event' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await broadcast({
          ...base,
          event: { type: 'pro-presence-snapshot', nested: { a: { b: { c: { d: 1 } } } } },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await broadcast({
          ...base,
          event: {
            type: 'pro-presence-snapshot',
            chunks: ['a'.repeat(1_600), 'b'.repeat(1_600)],
          },
        })
      ).status,
    ).toBe(400);
    expect(member.sent).toHaveLength(initialSentCount);
  });

  it('relays normalized PRO chat with server-authenticated identity and excludes the sender', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const alice = await joinProMember(room, {
      participantId: 'member-alice',
      memberId: 'member_accountalice000000000001',
      displayName: 'Alice',
      presenceIncarnationId: 'presence-incarnation-alice',
      jti: 'realtime-ticket-alice01',
    });
    const bob = await joinProMember(room, {
      participantId: 'member-bob',
      displayName: 'Bob',
      presenceIncarnationId: 'presence-incarnation-bob01',
      jti: 'realtime-ticket-bob0001',
    });
    const carol = await joinProMember(room, {
      participantId: 'member-carol',
      displayName: 'Carol',
      presenceIncarnationId: 'presence-incarnation-carol',
      jti: 'realtime-ticket-carol01',
    });
    const counts = [alice.sent.length, bob.sent.length, carol.sent.length];

    await room.webSocketMessage(
      alice,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'chat-event-00000001',
        channel: 'chat',
        payload: { kind: 'message', text: 'hello', clientTs: 123 },
        sender: { participantId: 'forged-member' },
      }),
    );
    expect(alice.sent).toHaveLength(counts[0]);
    expect(bob.sent).toHaveLength(counts[1]);
    expect(carol.sent).toHaveLength(counts[2]);

    await room.webSocketMessage(
      alice,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'chat-event-00000002',
        channel: 'chat',
        payload: { kind: 'message', text: 'hello', clientTs: 123 },
      }),
    );

    const relay = {
      type: 'pro-realtime',
      version: 1,
      eventId: 'chat-event-00000002',
      channel: 'chat',
      payload: { kind: 'message', text: 'hello', clientTs: 123 },
      roomCode: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      sender: {
        participantId: 'member-alice',
        presenceIncarnationId: 'presence-incarnation-alice',
        memberId: 'member_accountalice000000000001',
        displayName: 'Alice',
      },
    };
    expect(alice.sent).toHaveLength(counts[0]);
    expect(sent(bob).at(-1)).toEqual(relay);
    expect(sent(carol).at(-1)).toEqual(relay);
  });

  it('relays a large authorized PRO system-audio offer only to its exact target', async () => {
    const authorityBodies: Record<string, unknown>[] = [];
    const authority = proAuthorityNamespace(async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      authorityBodies.push(body);
      return new originalResponse(
        JSON.stringify({
          allowed: true,
          roomCode: '000001',
          roomGeneration: 0,
          memberId: 'owner_systemaudiosender0001',
          role: 'owner',
          permission: 'system-audio.signal',
          targetParticipantId: body.targetParticipantId,
          targetPresenceIncarnationId: body.targetPresenceIncarnationId,
          direction: body.direction,
          generation: body.generation,
          publicationId: body.publicationId,
          negotiationId: body.negotiationId,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const publisher = await joinProMember(room, {
      participantId: 'system-audio-publisher-0001',
      memberId: 'owner_systemaudiosender0001',
      displayName: 'Publisher',
      presenceIncarnationId: 'system-audio-publisher-presence-0001',
      jti: 'system-audio-publisher-ticket-0001',
    });
    const subscriber = await joinProMember(room, {
      participantId: 'system-audio-subscriber-0001',
      displayName: 'Subscriber',
      presenceIncarnationId: 'system-audio-subscriber-presence-0001',
      jti: 'system-audio-subscriber-ticket-0001',
    });
    const bystander = await joinProMember(room, {
      participantId: 'system-audio-bystander-0001',
      displayName: 'Bystander',
      presenceIncarnationId: 'system-audio-bystander-presence-0001',
      jti: 'system-audio-bystander-ticket-0001',
    });
    const counts = [publisher.sent.length, subscriber.sent.length, bystander.sent.length];
    const signalFrame = {
      type: 'pro-realtime',
      version: 1,
      eventId: 'system-audio-offer-event-0001',
      channel: 'system-audio-signal',
      payload: {
        kind: 'offer',
        targetParticipantId: 'system-audio-subscriber-0001',
        direction: 'publisher',
        phase: 'media',
        generation: 9,
        publicationId: 'system-audio-publication-0001',
        negotiationId: 'system-audio-negotiation-0001',
        description: { type: 'offer', sdp: `v=0\r\n${'a=x\r\n'.repeat(1_500)}` },
        trackId: 'captured-stereo-track',
      },
    };
    const raw = JSON.stringify(signalFrame);
    expect(new TextEncoder().encode(raw).byteLength).toBeGreaterThan(8 * 1024);

    await room.webSocketMessage(publisher, raw);

    expect(authorityBodies).toEqual([
      {
        roomGeneration: 0,
        participantId: 'system-audio-publisher-0001',
        presenceIncarnationId: 'system-audio-publisher-presence-0001',
        permission: 'system-audio.signal',
        targetParticipantId: 'system-audio-subscriber-0001',
        targetPresenceIncarnationId: 'system-audio-subscriber-presence-0001',
        direction: 'publisher',
        generation: 9,
        publicationId: 'system-audio-publication-0001',
        negotiationId: 'system-audio-negotiation-0001',
      },
    ]);
    expect(publisher.sent).toHaveLength(counts[0]);
    expect(subscriber.sent).toHaveLength(counts[1] + 1);
    expect(bystander.sent).toHaveLength(counts[2]);
    expect(sent(subscriber).at(-1)).toMatchObject({
      ...signalFrame,
      roomCode: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      sender: {
        participantId: 'system-audio-publisher-0001',
        presenceIncarnationId: 'system-audio-publisher-presence-0001',
      },
    });
    expect(publisher.closed).toBe(false);
  });

  it('fails PRO system-audio signaling closed for self, missing, and replaced targets', async () => {
    let releaseAuthority!: () => void;
    const authorityGate = new Promise<void>((resolve) => {
      releaseAuthority = resolve;
    });
    let authorityEnteredResolve: (() => void) | null = null;
    const authorityEntered = new Promise<void>((resolve) => {
      authorityEnteredResolve = resolve;
    });
    const authority = proAuthorityNamespace(async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      authorityEnteredResolve?.();
      await authorityGate;
      return new originalResponse(
        JSON.stringify({
          allowed: true,
          roomCode: '000001',
          roomGeneration: 0,
          memberId: 'owner_systemaudiorace000001',
          role: 'owner',
          permission: 'system-audio.signal',
          targetParticipantId: body.targetParticipantId,
          targetPresenceIncarnationId: body.targetPresenceIncarnationId,
          direction: body.direction,
          generation: body.generation,
          publicationId: body.publicationId,
          negotiationId: body.negotiationId,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const publisher = await joinProMember(room, {
      participantId: 'system-audio-race-publisher',
      memberId: 'owner_systemaudiorace000001',
      presenceIncarnationId: 'system-audio-race-publisher-presence',
      jti: 'system-audio-race-publisher-ticket',
    });
    const originalTarget = await joinProMember(room, {
      participantId: 'system-audio-race-target-0001',
      presenceIncarnationId: 'system-audio-race-target-presence-0001',
      ticketSequence: 1,
      jti: 'system-audio-race-target-ticket-0001',
    });
    const commonPayload = {
      kind: 'candidate',
      direction: 'publisher',
      generation: 11,
      publicationId: 'system-audio-race-publication-0001',
      negotiationId: 'system-audio-race-negotiation-0001',
      candidate: {
        candidate: 'candidate:1 1 UDP 1 123e4567-e89b-42d3-a456-426614174000.local 5000 typ host',
      },
    };
    const sendTo = (targetParticipantId: string, eventId: string) =>
      room.webSocketMessage(
        publisher,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId,
          channel: 'system-audio-signal',
          payload: { ...commonPayload, targetParticipantId },
        }),
      );

    await sendTo('system-audio-race-publisher', 'system-audio-self-event-0001');
    await sendTo('system-audio-missing-target', 'system-audio-missing-event-0001');
    expect(authority.roomFetch).not.toHaveBeenCalled();

    const originalCount = originalTarget.sent.length;
    const pendingRelay = sendTo('system-audio-race-target-0001', 'system-audio-race-event-0001');
    await authorityEntered;
    const replacementTarget = await joinProMember(room, {
      participantId: 'system-audio-race-target-0001',
      presenceIncarnationId: 'system-audio-race-target-presence-0002',
      ticketSequence: 2,
      jti: 'system-audio-race-target-ticket-0002',
    });
    const replacementCount = replacementTarget.sent.length;
    releaseAuthority();
    await pendingRelay;

    expect(originalTarget.sent).toHaveLength(originalCount);
    expect(replacementTarget.sent).toHaveLength(replacementCount);
    expect(publisher.closed).toBe(false);
  });

  it('preserves per-sender PRO system-audio signal order across delayed authority checks', async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let firstEnteredResolve!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      firstEnteredResolve = resolve;
    });
    let authorityCalls = 0;
    const authority = proAuthorityNamespace(async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      authorityCalls += 1;
      if (authorityCalls === 1) {
        firstEnteredResolve();
        await firstGate;
      }
      return new originalResponse(
        JSON.stringify({
          allowed: true,
          roomCode: '000001',
          roomGeneration: 0,
          memberId: 'owner_systemaudioorder000001',
          role: 'owner',
          permission: 'system-audio.signal',
          targetParticipantId: body.targetParticipantId,
          targetPresenceIncarnationId: body.targetPresenceIncarnationId,
          direction: body.direction,
          generation: body.generation,
          publicationId: body.publicationId,
          negotiationId: body.negotiationId,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const publisher = await joinProMember(room, {
      participantId: 'system-audio-order-publisher',
      memberId: 'owner_systemaudioorder000001',
      presenceIncarnationId: 'system-audio-order-publisher-presence',
      jti: 'system-audio-order-publisher-ticket',
    });
    const subscriber = await joinProMember(room, {
      participantId: 'system-audio-order-subscriber',
      presenceIncarnationId: 'system-audio-order-subscriber-presence',
      jti: 'system-audio-order-subscriber-ticket',
    });
    const targetParticipantId = 'system-audio-order-subscriber';
    const publicationId = 'system-audio-order-publication-0001';
    const firstNegotiationId = 'system-audio-order-negotiation-0001';
    const secondNegotiationId = 'system-audio-order-negotiation-0002';
    const frame = (eventId: string, payload: Record<string, unknown>) =>
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId,
        channel: 'system-audio-signal',
        payload,
      });
    const common = {
      targetParticipantId,
      direction: 'publisher',
      generation: 12,
      publicationId,
    };
    const before = subscriber.sent.length;
    const firstOffer = room.webSocketMessage(
      publisher,
      frame('system-audio-order-event-0001', {
        ...common,
        kind: 'offer',
        phase: 'probe',
        negotiationId: firstNegotiationId,
        description: { type: 'offer', sdp: 'v=0\r\nc=IN IP4 0.0.0.0\r\n' },
      }),
    );
    await firstEntered;
    const close = room.webSocketMessage(
      publisher,
      frame('system-audio-order-event-0002', {
        ...common,
        kind: 'close',
        negotiationId: firstNegotiationId,
        reason: 'superseded',
      }),
    );
    const secondOffer = room.webSocketMessage(
      publisher,
      frame('system-audio-order-event-0003', {
        ...common,
        kind: 'offer',
        phase: 'probe',
        negotiationId: secondNegotiationId,
        description: { type: 'offer', sdp: 'v=0\r\nc=IN IP4 0.0.0.0\r\n' },
      }),
    );
    await Promise.resolve();
    expect(authority.roomFetch).toHaveBeenCalledTimes(1);

    releaseFirst();
    await Promise.all([firstOffer, close, secondOffer]);

    const ordered = sent(subscriber)
      .slice(before)
      .filter((message) => message.channel === 'system-audio-signal')
      .map((message) => {
        const payload = message.payload as Record<string, unknown>;
        return [payload.kind, payload.negotiationId];
      });
    expect(ordered).toEqual([
      ['offer', firstNegotiationId],
      ['close', firstNegotiationId],
      ['offer', secondNegotiationId],
    ]);
  });

  it('bounds a sender signal backlog while an authority check is delayed', async () => {
    let releaseAuthority!: () => void;
    const authorityGate = new Promise<void>((resolve) => {
      releaseAuthority = resolve;
    });
    let authorityEnteredResolve!: () => void;
    const authorityEntered = new Promise<void>((resolve) => {
      authorityEnteredResolve = resolve;
    });
    const authority = proAuthorityNamespace(async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      authorityEnteredResolve();
      await authorityGate;
      return new originalResponse(
        JSON.stringify({
          allowed: true,
          roomCode: '000001',
          roomGeneration: 0,
          memberId: 'owner_systemaudiobacklog0001',
          role: 'owner',
          permission: 'system-audio.signal',
          targetParticipantId: body.targetParticipantId,
          targetPresenceIncarnationId: body.targetPresenceIncarnationId,
          direction: body.direction,
          generation: body.generation,
          publicationId: body.publicationId,
          negotiationId: body.negotiationId,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const publisher = await joinProMember(room, {
      participantId: 'system-audio-backlog-publisher',
      memberId: 'owner_systemaudiobacklog0001',
      presenceIncarnationId: 'system-audio-backlog-publisher-presence',
      jti: 'system-audio-backlog-publisher-ticket',
    });
    const subscriber = await joinProMember(room, {
      participantId: 'system-audio-backlog-subscriber',
      presenceIncarnationId: 'system-audio-backlog-subscriber-presence',
      jti: 'system-audio-backlog-subscriber-ticket',
    });
    const signal = (index: number) =>
      room.webSocketMessage(
        publisher,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: `system-audio-backlog-event-${String(index).padStart(4, '0')}`,
          channel: 'system-audio-signal',
          payload: {
            kind: 'offer',
            targetParticipantId: 'system-audio-backlog-subscriber',
            direction: 'publisher',
            phase: 'probe',
            generation: 13,
            publicationId: 'system-audio-backlog-publication-0001',
            negotiationId: `system-audio-backlog-negotiation-${String(index).padStart(4, '0')}`,
            description: { type: 'offer', sdp: 'v=0\r\nc=IN IP4 0.0.0.0\r\n' },
          },
        }),
      );

    const first = signal(0);
    await authorityEntered;
    const queued = Array.from({ length: 15 }, (_, index) => signal(index + 1));
    await vi.waitFor(() => {
      const attachment = publisher.deserializeAttachment() as Record<string, unknown>;
      expect(attachment.realtimeMessageTokens).toEqual(expect.any(Number));
      expect(attachment.realtimeMessageTokens as number).toBeLessThan(105);
    });

    expect(authority.roomFetch).toHaveBeenCalledTimes(1);
    expect(publisher.closed).toBe(false);
    const overflow = signal(16);
    await vi.waitFor(() => expect(publisher.closed).toBe(true));
    releaseAuthority();
    await Promise.all([first, ...queued, overflow]);
    expect(sent(subscriber).filter((message) => message.channel === 'system-audio-signal')).toEqual(
      [],
    );
  });

  it('bounds all PRO ingress before a delayed maintenance read retains frame bodies', async () => {
    const env: Record<string, unknown> = { PRO_SIGNALING_SECRET };
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), env);
    const publisher = await joinProMember(room, {
      participantId: 'system-audio-maintenance-backlog-publisher',
      memberId: 'owner_systemaudiomaintenance001',
      presenceIncarnationId: 'system-audio-maintenance-backlog-presence',
      jti: 'system-audio-maintenance-backlog-ticket',
    });
    const delayedMaintenance = gatedInactiveMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = delayedMaintenance.binding;
    const paddedSdp = `v=0\r\nc=IN IP4 0.0.0.0\r\n${'a=x\r\n'.repeat(6_000)}`;
    const signal = (index: number) =>
      room.webSocketMessage(
        publisher,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: `system-audio-maintenance-event-${String(index).padStart(4, '0')}`,
          channel: 'system-audio-signal',
          payload: {
            kind: 'offer',
            targetParticipantId: 'system-audio-maintenance-target',
            direction: 'publisher',
            phase: 'probe',
            generation: 14,
            publicationId: 'system-audio-maintenance-publication-0001',
            negotiationId: `system-audio-maintenance-negotiation-${String(index).padStart(4, '0')}`,
            description: { type: 'offer', sdp: paddedSdp },
          },
        }),
      );

    const first = signal(0);
    await delayedMaintenance.entered;
    const admitted = Array.from({ length: 31 }, (_, index) => signal(index + 1));
    expect(publisher.closed).toBe(false);
    const overflow = signal(32);
    expect(publisher.closed).toBe(true);

    delayedMaintenance.release();
    await Promise.all([first, ...admitted, overflow]);
  });

  it('authorizes PRO notices with the admitted participant and exact presence incarnation', async () => {
    const authority = proAuthorityNamespace(async (request) => {
      expect(new URL(request.url).pathname).toBe('/internal/authority/check');
      expect(request.method).toBe('POST');
      expect(request.headers.get('x-mxqr-pro-room-code')).toBe('000001');
      expect(request.headers.get('x-mxqr-pro-room-generation')).toBe('0');
      expect(await request.json()).toEqual({
        roomGeneration: 0,
        participantId: 'notice-authorized',
        presenceIncarnationId: 'notice-presence-authorized',
        permission: 'chat.notice',
      });
      return new originalResponse(
        JSON.stringify({
          allowed: true,
          roomCode: '000001',
          roomGeneration: 0,
          memberId: 'member_noticeauthorized001',
          role: 'controller',
          permission: 'chat.notice',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const sender = await joinProMember(room, {
      participantId: 'notice-authorized',
      displayName: 'Authorized',
      presenceIncarnationId: 'notice-presence-authorized',
      jti: 'notice-authorized-ticket1',
    });
    const recipient = await joinProMember(room, {
      participantId: 'notice-recipient',
      displayName: 'Recipient',
      presenceIncarnationId: 'notice-presence-recipient1',
      jti: 'notice-recipient-ticket01',
    });
    const senderCount = sender.sent.length;

    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'notice-authorized-event1',
        channel: 'chat',
        payload: { kind: 'notice', text: 'Room announcement' },
      }),
    );

    expect(authority.binding.idFromName).toHaveBeenCalledWith('000001:generation:0');
    expect(authority.roomFetch).toHaveBeenCalledTimes(1);
    expect(sender.sent).toHaveLength(senderCount);
    expect(sent(recipient).at(-1)).toMatchObject({
      channel: 'chat',
      payload: { kind: 'notice', text: 'Room announcement' },
      sender: {
        participantId: 'notice-authorized',
        presenceIncarnationId: 'notice-presence-authorized',
      },
    });
  });

  it('routes PRO authority checks by generation and rejects a mismatched authority response', async () => {
    const authority = proAuthorityNamespace(async (request) => {
      expect(request.headers.get('x-mxqr-pro-room-code')).toBe('000001');
      expect(request.headers.get('x-mxqr-pro-room-generation')).toBe('31');
      expect(await request.json()).toEqual({
        roomGeneration: 31,
        participantId: 'generation-authority-sender',
        presenceIncarnationId: 'generation-authority-presence',
        permission: 'chat.notice',
      });
      return new originalResponse(
        JSON.stringify({
          allowed: true,
          roomCode: '000001',
          roomGeneration: 30,
          memberId: 'member_generationauthority001',
          role: 'controller',
          permission: 'chat.notice',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const sender = await joinProMember(room, {
      roomGeneration: 31,
      participantId: 'generation-authority-sender',
      presenceIncarnationId: 'generation-authority-presence',
      jti: 'generation-authority-ticket1',
    });
    const recipient = await joinProMember(room, {
      roomGeneration: 31,
      participantId: 'generation-authority-target',
      presenceIncarnationId: 'generation-authority-target-presence',
      jti: 'generation-authority-ticket2',
    });
    const recipientCount = recipient.sent.length;

    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'generation-authority-event1',
        channel: 'chat',
        payload: { kind: 'notice', text: 'must not relay' },
      }),
    );

    expect(authority.binding.idFromName).toHaveBeenCalledWith('000001:generation:31');
    expect(recipient.sent).toHaveLength(recipientCount);
    expect(sender.closed).toBe(false);
  });

  it('drops denied or superseded PRO notices but keeps ordinary chat and the socket alive', async () => {
    const authority = proAuthorityNamespace(async (request) => {
      expect(await request.json()).toEqual({
        participantId: 'stale-notice-sender',
        presenceIncarnationId: 'stale-notice-incarnation1',
        permission: 'chat.notice',
      });
      return new originalResponse(JSON.stringify({ error: 'PERMISSION_REQUIRED' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      });
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const sender = await joinProMember(room, {
      participantId: 'stale-notice-sender',
      presenceIncarnationId: 'stale-notice-incarnation1',
      jti: 'stale-notice-ticket-0001',
    });
    const recipient = await joinProMember(room, {
      participantId: 'stale-notice-target',
      presenceIncarnationId: 'stale-notice-target-inc1',
      jti: 'stale-notice-target-ticket',
    });
    const recipientCount = recipient.sent.length;

    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'stale-notice-event-0001',
        channel: 'chat',
        payload: { kind: 'notice', text: 'must not relay' },
      }),
    );
    expect(recipient.sent).toHaveLength(recipientCount);
    expect(sender.closed).toBe(false);

    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'ordinary-chat-after-denial',
        channel: 'chat',
        payload: { kind: 'message', text: 'ordinary chat survives', clientTs: 123 },
      }),
    );
    expect(authority.roomFetch).toHaveBeenCalledTimes(1);
    expect(sent(recipient).at(-1)).toMatchObject({
      payload: { kind: 'message', text: 'ordinary chat survives' },
    });
    expect(sender.closed).toBe(false);
  });

  it('fails PRO notices closed without disrupting sockets when authority fails or times out', async () => {
    const failedAuthority = proAuthorityNamespace(async () => {
      throw new Error('authority unavailable');
    });
    const failedState = new FakeDurableObjectState();
    const failedRoom = new workerModule.MusixquareRoom(failedState, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: failedAuthority.binding,
    });
    const failedSender = await joinProMember(failedRoom, {
      participantId: 'failed-notice-sender',
      presenceIncarnationId: 'failed-notice-incarnation',
      jti: 'failed-notice-ticket-0001',
    });
    const failedRecipient = await joinProMember(failedRoom, {
      participantId: 'failed-notice-target',
      presenceIncarnationId: 'failed-notice-target-inc1',
      jti: 'failed-notice-target-ticket',
    });
    const failedRecipientCount = failedRecipient.sent.length;
    await failedRoom.webSocketMessage(
      failedSender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'failed-notice-event-0001',
        channel: 'chat',
        payload: { kind: 'notice', text: 'must fail closed' },
      }),
    );
    expect(failedRecipient.sent).toHaveLength(failedRecipientCount);
    expect(failedSender.closed).toBe(false);

    const timeoutController = new AbortController();
    const timeoutSignal = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((milliseconds: number) => {
        expect(milliseconds).toBe(1_000);
        return timeoutController.signal;
      });
    let timeoutRequest: Request | null = null;
    const timeoutAuthority = proAuthorityNamespace((request) => {
      timeoutRequest = request;
      return new Promise<Response>(() => {});
    });
    const timeoutState = new FakeDurableObjectState();
    const timeoutRoom = new workerModule.MusixquareRoom(timeoutState, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: timeoutAuthority.binding,
    });
    const timeoutSender = await joinProMember(timeoutRoom, {
      participantId: 'timeout-notice-sender',
      presenceIncarnationId: 'timeout-notice-incarnation',
      jti: 'timeout-notice-ticket-0001',
    });
    const timeoutRecipient = await joinProMember(timeoutRoom, {
      participantId: 'timeout-notice-target',
      presenceIncarnationId: 'timeout-notice-target-inc1',
      jti: 'timeout-notice-target-ticket',
    });
    const timeoutRecipientCount = timeoutRecipient.sent.length;
    const pending = timeoutRoom.webSocketMessage(
      timeoutSender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'timeout-notice-event-0001',
        channel: 'chat',
        payload: { kind: 'notice', text: 'must time out closed' },
      }),
    );
    await vi.waitFor(() => expect(timeoutAuthority.roomFetch).toHaveBeenCalledTimes(1));
    timeoutController.abort(new DOMException('authority timeout', 'TimeoutError'));
    await pending;
    timeoutSignal.mockRestore();
    expect((timeoutRequest as Request | null)?.signal.aborted).toBe(true);
    expect(timeoutRecipient.sent).toHaveLength(timeoutRecipientCount);
    expect(timeoutSender.closed).toBe(false);
  });

  it('bounds and cancels a stalled PRO authority response body', async () => {
    const timeoutController = new AbortController();
    const timeoutSignal = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((milliseconds: number) => {
        expect(milliseconds).toBe(1_000);
        return timeoutController.signal;
      });
    const cancel = vi.fn();
    const authority = proAuthorityNamespace(
      async () =>
        new originalResponse(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"allowed":true'));
            },
            cancel,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const sender = await joinProMember(room, {
      participantId: 'body-timeout-notice-sender',
      presenceIncarnationId: 'body-timeout-notice-incarnation',
      jti: 'body-timeout-notice-ticket1',
    });
    const recipient = await joinProMember(room, {
      participantId: 'body-timeout-notice-target',
      presenceIncarnationId: 'body-timeout-notice-target1',
      jti: 'body-timeout-target-ticket1',
    });
    const recipientCount = recipient.sent.length;
    const pending = room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'body-timeout-notice-event1',
        channel: 'chat',
        payload: { kind: 'notice', text: 'must time out closed' },
      }),
    );
    await vi.waitFor(() => expect(authority.roomFetch).toHaveBeenCalledOnce());
    timeoutController.abort(new DOMException('authority body timeout', 'TimeoutError'));
    await pending;
    timeoutSignal.mockRestore();

    expect(cancel).toHaveBeenCalledOnce();
    expect(recipient.sent).toHaveLength(recipientCount);
    expect(sender.closed).toBe(false);
  });

  it.each([
    {
      label: 'oversized',
      bytes: new Uint8Array(4 * 1024 + 1),
      eventId: 'oversized-authority-response1',
    },
    {
      label: 'malformed UTF-8',
      bytes: new Uint8Array([0x7b, 0x22, 0xc3, 0x28, 0x22, 0x3a, 0x31, 0x7d]),
      eventId: 'utf8-authority-response-event1',
    },
  ])('rejects a $label PRO authority response', async ({ bytes, eventId }) => {
    const authority = proAuthorityNamespace(
      async () =>
        new originalResponse(bytes, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const sender = await joinProMember(room, {
      participantId: `${eventId}-sender`.slice(0, 80),
      presenceIncarnationId: `${eventId}-sender-presence`.slice(0, 80),
      jti: `${eventId}-sender-ticket`.slice(0, 80),
    });
    const recipient = await joinProMember(room, {
      participantId: `${eventId}-target`.slice(0, 80),
      presenceIncarnationId: `${eventId}-target-presence`.slice(0, 80),
      jti: `${eventId}-target-ticket`.slice(0, 80),
    });
    const recipientCount = recipient.sent.length;

    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId,
        channel: 'chat',
        payload: { kind: 'notice', text: 'must fail closed' },
      }),
    );

    expect(authority.roomFetch).toHaveBeenCalledOnce();
    expect(recipient.sent).toHaveLength(recipientCount);
    expect(sender.closed).toBe(false);
  });

  it('keeps PRO clock replies point-to-point and whispers target-only', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T00:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const alice = await joinProMember(room, {
      participantId: 'clock-alice',
      displayName: 'Alice',
      presenceIncarnationId: 'clock-presence-alice01',
      jti: 'clock-ticket-alice-0001',
    });
    const bob = await joinProMember(room, {
      participantId: 'clock-bob',
      displayName: 'Bob',
      presenceIncarnationId: 'clock-presence-bob0001',
      jti: 'clock-ticket-bob-000001',
    });
    const carol = await joinProMember(room, {
      participantId: 'clock-carol',
      displayName: 'Carol',
      presenceIncarnationId: 'clock-presence-carol01',
      jti: 'clock-ticket-carol-0001',
    });
    const bobCount = bob.sent.length;
    const carolCount = carol.sent.length;

    await room.webSocketMessage(
      alice,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'clock-event-0000001',
        channel: 'clock',
        payload: { requestId: 17, clientSentAtMs: 1234 },
      }),
    );
    // Nothing waited between the frame's arrival and the reply, so both
    // server stamps are the same millisecond.
    expect(sent(alice).at(-1)).toEqual({
      type: 'pro-clock',
      version: 2,
      requestId: 17,
      clientSentAtMs: 1234,
      serverReceivedAtMs: Date.now(),
      serverSentAtMs: Date.now(),
    });
    expect(bob.sent).toHaveLength(bobCount);
    expect(carol.sent).toHaveLength(carolCount);

    await room.webSocketMessage(
      alice,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'whisper-event-0001',
        channel: 'chat',
        payload: { kind: 'whisper', targetParticipantId: 'clock-bob', text: 'secret' },
      }),
    );
    expect(sent(bob).at(-1)).toMatchObject({
      channel: 'chat',
      payload: { kind: 'whisper', targetParticipantId: 'clock-bob', text: 'secret' },
      sender: { participantId: 'clock-alice', displayName: 'Alice' },
    });
    expect(carol.sent).toHaveLength(carolCount);
  });

  it('normalizes every allowed PRO chat moderation and bot-result payload variant', async () => {
    const authority = proAuthorityNamespace(async (request) => {
      const body = (await request.json()) as { permission: string };
      return new originalResponse(
        JSON.stringify({
          allowed: true,
          roomCode: '000001',
          roomGeneration: 0,
          memberId: 'member_authorized000000001',
          role: 'owner',
          permission: body.permission,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const sender = await joinProMember(room, {
      participantId: 'variant-sender',
      presenceIncarnationId: 'variant-presence-sender',
      jti: 'variant-ticket-sender01',
    });
    const recipient = await joinProMember(room, {
      participantId: 'variant-recipient',
      presenceIncarnationId: 'variant-presence-target',
      jti: 'variant-ticket-target01',
    });
    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'variant-question-0001',
        channel: 'chat',
        payload: {
          kind: 'message',
          text: '//question',
          clientTs: 1,
          botRequestId: 'bot-request-00000001',
        },
      }),
    );
    const payloads = [
      {
        kind: 'bot-result',
        requestId: 'bot-request-00000001',
        result: { kind: 'answer', text: 'done' },
      },
      {
        kind: 'system',
        text: 'System audio sharing started',
        i18nKey: 'chat.system_audio_started_system_message',
      },
      { kind: 'notice', text: 'notice' },
      { kind: 'clear' },
      { kind: 'freeze', on: true },
      { kind: 'filter', on: true },
      { kind: 'slowmode', seconds: 60 },
      { kind: 'mute', targetParticipantId: 'variant-recipient', on: true },
    ];

    for (const [index, payload] of payloads.entries()) {
      await room.webSocketMessage(
        sender,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: `variant-event-${String(index).padStart(8, '0')}`,
          channel: 'chat',
          payload,
        }),
      );
      expect(sent(recipient).at(-1)).toMatchObject({
        channel: 'chat',
        payload:
          payload.kind === 'system'
            ? {
                kind: 'system',
                text: 'chat.system_audio_started_system_message',
                i18nKey: 'chat.system_audio_started_system_message',
              }
            : payload,
      });
    }

    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'ready-event-00000001',
        channel: 'control-ready',
        payload: { commandId: 'command-id-00000001', sequence: 4, ready: true },
      }),
    );
    expect(sent(recipient).at(-1)).toMatchObject({
      channel: 'control-ready',
      payload: { commandId: 'command-id-00000001', sequence: 4, ready: true },
    });

    const sentCount = recipient.sent.length;
    const invalidPayloads = [
      { kind: 'message', text: 'hello', clientTs: 1, unexpected: true },
      {
        kind: 'bot-result',
        requestId: 'bot-request-00000001',
        result: { kind: 'added', count: 4, playbackChanged: false },
      },
      { kind: 'system', text: 'joined', i18nParams: { count: 2 } },
      {
        kind: 'system',
        text: 'An administrator changed your room settings',
        i18nKey: 'chat.fake_admin_message',
      },
      {
        kind: 'system',
        text: 'System audio sharing started',
        i18nKey: 'chat.system_audio_started_system_message',
        i18nParams: {},
      },
      {
        kind: 'system',
        text: 'tracks added',
        i18nKey: 'chat.tracks_added',
        i18nParams: { name: 'Mallory', count: 2, admin: 'true' },
      },
      {
        kind: 'system',
        text: 'track added',
        i18nKey: 'chat.track_added_named',
        i18nParams: { name: 'Mallory', count: 2, title: 'Not singular' },
      },
      {
        kind: 'system',
        text: 'tracks added',
        i18nKey: 'chat.tracks_added_named',
        i18nParams: { name: 'Mallory\u202e', count: 2, title: 'Hidden direction' },
      },
      JSON.parse(
        '{"kind":"system","text":"joined","i18nKey":"chat.joined","i18nParams":{"__proto__":"pollute"}}',
      ),
      {
        kind: 'system',
        text: 'joined',
        i18nKey: 'chat.joined',
        i18nParams: { count: Number.MAX_SAFE_INTEGER + 1 },
      },
      { kind: 'message', text: '\u3164', clientTs: 1 },
      { kind: 'notice', text: '\u2800\u200b' },
      { kind: 'whisper', targetParticipantId: 'variant-recipient', text: '\u3164' },
      { kind: 'slowmode', seconds: 61 },
      { kind: 'mute', targetParticipantId: 'missing-member', on: true },
    ];
    for (const [index, payload] of invalidPayloads.entries()) {
      await room.webSocketMessage(
        sender,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: `invalid-event-${String(index).padStart(8, '0')}`,
          channel: 'chat',
          payload,
        }),
      );
    }
    expect(recipient.sent).toHaveLength(sentCount);
  });

  it('persists authoritative PRO chat controls, enforces them, and hydrates reconnects', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-21T00:00:00.000Z'));
    const authority = proAuthorityNamespace(async (request) => {
      const body = (await request.json()) as {
        participantId: string;
        permission: string;
      };
      const allowed =
        body.participantId === 'chat-owner' &&
        (body.permission === 'room.configure' || body.permission === 'chat.manage');
      return new originalResponse(
        JSON.stringify(
          allowed
            ? {
                allowed: true,
                roomCode: '000001',
                roomGeneration: 0,
                memberId: 'owner_chatauthority000000001',
                role: 'owner',
                permission: body.permission,
              }
            : { error: 'PERMISSION_REQUIRED' },
        ),
        { status: allowed ? 200 : 403, headers: { 'content-type': 'application/json' } },
      );
    });
    const state = new FakeDurableObjectState();
    let room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const owner = await joinProMember(room, {
      participantId: 'chat-owner',
      displayName: 'Owner',
      presenceIncarnationId: 'chat-owner-presence-0001',
      jti: 'chat-owner-ticket-000001',
    });
    const member = await joinProMember(room, {
      participantId: 'chat-member',
      displayName: 'Member',
      presenceIncarnationId: 'chat-member-presence-001',
      jti: 'chat-member-ticket-00001',
    });
    const sendChat = (
      targetRoom: InstanceType<WorkerModule['MusixquareRoom']>,
      socket: FakeSocket,
      eventId: string,
      payload: Record<string, unknown>,
    ) =>
      targetRoom.webSocketMessage(
        socket,
        JSON.stringify({ type: 'pro-realtime', version: 1, eventId, channel: 'chat', payload }),
      );

    await sendChat(room, owner, 'chat-freeze-event-0001', { kind: 'freeze', on: true });
    await sendChat(room, owner, 'chat-filter-event-0001', { kind: 'filter', on: true });
    await sendChat(room, owner, 'chat-slowmode-event-01', { kind: 'slowmode', seconds: 2 });
    await sendChat(room, owner, 'chat-mute-event-000001', {
      kind: 'mute',
      targetParticipantId: 'chat-member',
      on: true,
    });
    expect(await state.storage.get('proChatControlState')).toEqual({
      v: 1,
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      revision: 4,
      frozen: true,
      filterEnabled: true,
      slowmodeSeconds: 2,
      mutedParticipantIds: ['chat-member'],
    });

    // Simulate hibernation: control state is recovered from durable storage,
    // not from whichever browser happened to issue the commands.
    room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const late = await joinProMember(room, {
      participantId: 'chat-late-member',
      displayName: 'Late',
      presenceIncarnationId: 'chat-late-presence-00001',
      jti: 'chat-late-ticket-0000001',
    });
    expect(
      sent(late)
        .slice(1)
        .map((frame: any) => ({ channel: frame.channel, payload: frame.payload })),
    ).toEqual([
      {
        channel: 'chat-control-snapshot',
        payload: {
          revision: 4,
          frozen: true,
          filterEnabled: true,
          slowmodeSeconds: 2,
          muted: false,
        },
      },
      { channel: 'chat-notice-snapshot', payload: { notice: null } },
    ]);

    const reconnectedMember = await joinProMember(room, {
      participantId: 'chat-member',
      displayName: 'Member',
      presenceIncarnationId: 'chat-member-presence-001',
      ticketSequence: 2,
      jti: 'chat-member-ticket-00002',
    });
    expect(
      sent(reconnectedMember)
        .slice(1)
        .map((frame: any) => ({ channel: frame.channel, payload: frame.payload })),
    ).toEqual([
      {
        channel: 'chat-control-snapshot',
        payload: {
          revision: 4,
          frozen: true,
          filterEnabled: true,
          slowmodeSeconds: 2,
          muted: true,
        },
      },
      { channel: 'chat-notice-snapshot', payload: { notice: null } },
    ]);

    // The replaced socket closing is not authoritative departure and must not
    // clear the successor participant's mute.
    await room.webSocketClose(member);
    expect(await state.storage.get('proChatControlState')).toMatchObject({
      mutedParticipantIds: ['chat-member'],
    });

    const lateCount = late.sent.length;
    await sendChat(room, reconnectedMember, 'chat-muted-message-0001', {
      kind: 'message',
      text: 'must be dropped',
      clientTs: 1,
    });
    expect(late.sent).toHaveLength(lateCount);

    // A frozen room admits only a current server-authorized chat manager.
    await sendChat(room, late, 'chat-frozen-message-001', {
      kind: 'message',
      text: 'also dropped',
      clientTs: 2,
    });
    expect(reconnectedMember.sent.at(-1)).not.toContain('also dropped');

    const beforeOwnerMessage = late.sent.length;
    await sendChat(room, owner, 'chat-owner-message-0001', {
      kind: 'message',
      text: 'authorized while frozen',
      clientTs: 3,
    });
    expect(late.sent).toHaveLength(beforeOwnerMessage + 1);

    // Slowmode is evaluated from a hibernation-safe socket attachment. The
    // second message is dropped; the same owner may speak after the interval.
    await sendChat(room, owner, 'chat-owner-message-0002', {
      kind: 'message',
      text: 'too soon',
      clientTs: 4,
    });
    expect(late.sent).toHaveLength(beforeOwnerMessage + 1);
    // The app waits the whole interval; the network may bring the message early.
    await vi.advanceTimersByTimeAsync(1_300);
    await sendChat(room, owner, 'chat-owner-message-0003', {
      kind: 'message',
      text: 'after slowmode',
      clientTs: 5,
    });
    expect(sent(late).at(-1)).toMatchObject({
      payload: { kind: 'message', text: 'after slowmode' },
    });

    const snapshotRequest = (presenceRevision: number, targets: string[]) =>
      room.fetch(
        new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify({
            roomCode: '000001',
            coordinatorEpoch: 1,
            targets,
            event: { type: 'pro-presence-snapshot', presenceRevision },
          }),
        }),
      );
    expect(
      (
        await snapshotRequest(1, [
          'chat-owner-presence-0001',
          'chat-member-presence-001',
          'chat-late-presence-00001',
        ])
      ).status,
    ).toBe(200);
    expect(await state.storage.get('proChatControlState')).toMatchObject({
      mutedParticipantIds: ['chat-member'],
    });
    expect(
      (await snapshotRequest(2, ['chat-owner-presence-0001', 'chat-late-presence-00001'])).status,
    ).toBe(200);
    // Whoever reloads the page or loses the network leaves this list for a
    // while. That lifts no mute.
    expect(await state.storage.get('proChatControlState')).toMatchObject({
      revision: 4,
      mutedParticipantIds: ['chat-member'],
    });
  });

  describe('PRO chat rules of a person', () => {
    const OWNER = 'owner_aaaaaaaaaaaaaaaa';
    const MINA = 'member_bbbbbbbbbbbbbbbb';
    const MINA_SIGNED_IN = 'member_cccccccccccccccc';
    const START_MS = Date.parse('2026-07-21T00:00:00.000Z');
    let state: InstanceType<typeof FakeDurableObjectState>;
    let room: InstanceType<WorkerModule['MusixquareRoom']>;
    let env: Record<string, unknown>;
    let owner: FakeSocket;
    let joins: number;
    let authorityStatus: number;
    let listedMembers: Record<string, string>;

    const join = (participantId: string, memberId: string, coordinatorEpoch = 1) => {
      joins += 1;
      return joinProMember(room, {
        participantId,
        memberId,
        coordinatorEpoch,
        presenceIncarnationId: `${participantId}-presence-${String(joins).padStart(6, '0')}`,
        presenceRevision: joins,
        ticketSequence: joins,
        jti: `person-rules-ticket-${String(joins).padStart(6, '0')}`,
      });
    };
    const chat = (socket: FakeSocket, payload: Record<string, unknown>) => {
      joins += 1;
      return room.webSocketMessage(
        socket,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: `person-rules-event-${String(joins).padStart(6, '0')}`,
          channel: 'chat',
          payload,
        }),
      );
    };
    const write = (socket: FakeSocket, text: string) =>
      chat(socket, { kind: 'message', text, clientTs: 1 });
    const mute = (targetParticipantId: string, on: boolean) =>
      chat(owner, { kind: 'mute', targetParticipantId, on });
    const leave = async (socket: FakeSocket) => {
      socket.readyState = 3;
      await room.webSocketClose(socket);
    };
    const texts = (socket: FakeSocket) =>
      sent(socket)
        .filter((frame: any) => frame.payload?.text !== undefined)
        .map((frame: any) => frame.payload.text);
    const mutedStates = (socket: FakeSocket) =>
      sent(socket)
        .filter((frame: any) => frame.channel === 'chat-control-snapshot')
        .map((frame: any) => frame.payload.muted);
    const statuses = (socket: FakeSocket) =>
      sent(socket)
        .filter((frame: any) => frame.channel === 'chat-status')
        .map((frame: any) => frame.payload);

    beforeEach(async () => {
      vi.useFakeTimers();
      vi.setSystemTime(START_MS);
      joins = 0;
      const authority = proAuthorityNamespace(async (request) => {
        const { participantId, permission, targetParticipantId } = (await request.json()) as Record<
          string,
          string
        >;
        const isAdmin = participantId === 'rules-admin' && permission === 'chat.notice';
        const allowed = participantId === 'rules-owner' || isAdmin;
        const targetMemberId = targetParticipantId && listedMembers[targetParticipantId];
        return new originalResponse(
          JSON.stringify(
            allowed
              ? {
                  allowed: true,
                  roomCode: '000001',
                  roomGeneration: 0,
                  memberId: isAdmin ? MINA : OWNER,
                  role: isAdmin ? 'controller' : 'owner',
                  permission,
                  ...(targetMemberId ? { targetMemberId } : {}),
                }
              : { error: 'PERMISSION_REQUIRED' },
          ),
          {
            status: allowed ? 200 : authorityStatus,
            headers: { 'content-type': 'application/json' },
          },
        );
      });
      authorityStatus = 403;
      listedMembers = {};
      env = { PRO_SIGNALING_SECRET, PRO_ROOM_AUTHORITY_ROOMS: authority.binding };
      state = new FakeDurableObjectState();
      room = new workerModule.MusixquareRoom(state, env);
      owner = await join('rules-owner', OWNER);
    });

    it.each([
      [403, 'permission', 'frozen'],
      [503, 'unavailable', 'unavailable'],
    ])(
      'tells the sender alone what a permission check that ends with %i did not take',
      async (status, commandReason, messageReason) => {
        const phone = await join('rules-phone', MINA);
        const tablet = await join('rules-tablet', MINA);
        await chat(owner, { kind: 'freeze', on: true });
        authorityStatus = status;
        const tabletFrames = tablet.sent.length;
        const revision = () =>
          ((state.storage.data.get('proChatControlState') as any) ?? {}).revision;
        const before = revision();

        await chat(phone, { kind: 'freeze', on: false });
        expect(sent(phone).slice(-2)).toMatchObject([
          { channel: 'chat-control-snapshot', payload: { frozen: true, revision: before + 1 } },
          { channel: 'chat-status', payload: { kind: 'refused', reason: commandReason } },
        ]);
        await chat(phone, { kind: 'notice', text: 'nobody reads this' });
        expect(statuses(phone).at(-1)).toEqual({ kind: 'refused', reason: commandReason });
        await chat(phone, { kind: 'notice-clear' });
        expect(statuses(phone).slice(1)).toEqual([
          { kind: 'refused', reason: commandReason },
          { kind: 'refused', reason: commandReason },
        ]);
        await write(phone, 'nobody reads this either');
        expect(statuses(phone).at(-1)).toEqual({ kind: 'refused', reason: messageReason });
        await chat(phone, {
          kind: 'system',
          text: 'a line',
          i18nKey: 'chat.decode_skip_system_message',
        });
        expect(statuses(phone)).toHaveLength(4);
        expect(tablet.sent).toHaveLength(tabletFrames);
        expect(texts(owner)).toEqual([]);
      },
    );

    it('mutes every device of the person, also one that joins later', async () => {
      const phone = await join('rules-phone', MINA);
      const tablet = await join('rules-tablet', MINA);
      await mute('rules-phone', true);
      expect(mutedStates(phone)).toEqual([false, true]);
      expect(mutedStates(tablet)).toEqual([false, true]);

      const laptop = await join('rules-laptop', MINA);
      expect(mutedStates(laptop)).toEqual([true]);
      await write(tablet, 'from the tablet');
      await write(laptop, 'from the laptop');
      expect(texts(owner)).toEqual([]);

      await mute('rules-laptop', false);
      for (const device of [phone, tablet, laptop]) expect(mutedStates(device).at(-1)).toBe(false);
      await write(phone, 'from the phone');
      expect(texts(owner)).toEqual(['from the phone']);
    });

    it('takes no notice from a muted administrator, also one sent right after the mute', async () => {
      const admin = await join('rules-admin', MINA);
      await chat(admin, { kind: 'notice', text: 'before' });
      expect(texts(owner)).toEqual(['before']);

      await Promise.all([
        mute('rules-admin', true),
        chat(admin, { kind: 'notice', text: 'while muted' }),
      ]);
      expect(texts(owner)).toEqual(['before']);
      expect(statuses(admin)).toEqual([{ kind: 'refused', reason: 'permission' }]);

      await mute('rules-admin', false);
      await chat(admin, { kind: 'notice', text: 'after' });
      expect(texts(owner)).toEqual(['before', 'after']);
    });

    it('keeps the mute through a page reload and through signing in', async () => {
      const phone = await join('rules-phone', MINA);
      await mute('rules-phone', true);
      await leave(phone);
      expect((await broadcastProPresence(room, 3, ['rules-owner-presence-000001'])).status).toBe(
        200,
      );

      const reloaded = await join('rules-phone', MINA);
      expect(mutedStates(reloaded)).toEqual([true]);
      const signedIn = await join('rules-phone', MINA_SIGNED_IN);
      expect(mutedStates(signedIn)).toEqual([true]);
      await write(signedIn, 'still muted');
      expect(texts(owner)).toEqual([]);

      await mute('rules-phone', false);
      await write(signedIn, 'allowed again');
      expect(texts(owner)).toEqual(['allowed again']);
    });

    it.each([
      ['the member of the device', MINA],
      ['the device itself, as in older entries', 'rules-laptop'],
      ['the owner', OWNER],
    ])('never mutes the owner, when the mute names %s', async (_, mutedId) => {
      const laptop = await join('rules-laptop', MINA);
      await mute('rules-laptop', true);
      expect(mutedStates(laptop)).toEqual([false, true]);
      const stored = state.storage.data.get('proChatControlState') as any;
      state.storage.data.set('proChatControlState', { ...stored, mutedParticipantIds: [mutedId] });
      room = new workerModule.MusixquareRoom(state, env);

      // The same browser signs in with the account that owns the room.
      const signedIn = await join('rules-laptop', OWNER);
      expect(mutedStates(signedIn)).toEqual([false]);
      expect(mutedStates(owner)).toEqual([false]);
      expect(mutedStates(await join('rules-tablet', OWNER))).toEqual([false]);
      await write(signedIn, 'from the owner');
      expect(texts(owner)).toEqual(['from the owner']);

      // The command was sent before the sign-in reached the device list.
      await mute('rules-laptop', true);
      expect(statuses(owner)).toEqual([{ kind: 'refused', reason: 'unavailable' }]);
      expect(mutedStates(owner)).toEqual([false]);
      expect(mutedStates(signedIn)).toEqual([false]);
      expect(sent(signedIn).some((frame: any) => frame.payload?.kind === 'mute')).toBe(false);
    });

    it.each([
      ['the same object', false],
      ['an object that started again', true],
    ])('mutes and unmutes a person whose connection is away, in %s', async (_, restarts) => {
      const phone = await join('rules-phone', MINA);
      const other = await join('rules-other', 'member_dddddddddddddddd');
      listedMembers = { 'rules-phone': MINA };
      const goAway = async (socket: FakeSocket) => {
        await leave(socket);
        if (restarts) room = new workerModule.MusixquareRoom(state, env);
      };
      await goAway(phone);
      await mute('rules-phone', true);
      expect(sent(other).at(-1)).toMatchObject({ payload: { kind: 'mute', on: true } });
      const back = await join('rules-phone', MINA);
      expect(mutedStates(back)).toEqual([true]);
      await write(back, 'must be dropped');
      expect(texts(owner)).toEqual([]);

      await goAway(back);
      await mute('rules-phone', false);
      const backAgain = await join('rules-phone', MINA);
      expect(mutedStates(backAgain)).toEqual([false]);
      await write(backAgain, 'allowed again');
      expect(texts(owner)).toEqual(['allowed again']);
      expect(statuses(owner)).toEqual([]);
    });

    it.each([
      ['a presence snapshot', true, true],
      ['a ticket', false, true],
      ['a ticket, on storage without transactions', false, false],
    ])(
      'keeps the rules, not the notice, while nobody is there, through %s',
      async (_, bySnapshot, atomic) => {
        if (!atomic) Object.assign(state.storage, { transaction: undefined });
        const phone = await join('rules-phone', MINA);
        await chat(owner, { kind: 'freeze', on: true });
        await chat(owner, { kind: 'filter', on: true });
        await chat(owner, { kind: 'slowmode', seconds: 30 });
        await chat(owner, { kind: 'notice', text: 'For today' });
        await mute('rules-phone', true);
        await leave(phone);
        await leave(owner);
        room = new workerModule.MusixquareRoom(state, env);
        if (bySnapshot) {
          // The room falls asleep, then the first person wakes it.
          expect((await broadcastProPresence(room, 90, [], 2)).status).toBe(200);
        }
        const rules = { frozen: true, filterEnabled: true, slowmodeSeconds: 30 };
        const ownerBack = await join('rules-owner', OWNER, 3);
        const phoneBack = await join('rules-phone', MINA, 3);
        for (const [device, muted] of [
          [ownerBack, false],
          [phoneBack, true],
        ] as const) {
          expect(
            sent(device).find((frame: any) => frame.channel === 'chat-control-snapshot'),
          ).toMatchObject({ coordinatorEpoch: 3, payload: { ...rules, muted } });
        }
        expect(await state.storage.get('proChatControlState')).toMatchObject({
          ...rules,
          coordinatorEpoch: 3,
        });
        expect(
          sent(phoneBack).find((frame: any) => frame.channel === 'chat-notice-snapshot'),
        ).toMatchObject({ payload: { notice: null } });
        expect(await state.storage.get('proChatNotice')).toBeUndefined();
      },
    );

    it('says that a mute for somebody who is not in the room was not taken', async () => {
      const other = await join('rules-other', 'member_dddddddddddddddd');
      const otherFrames = other.sent.length;
      await mute('rules-nobody', true);
      expect(statuses(owner)).toEqual([{ kind: 'refused', reason: 'unavailable' }]);
      expect(other.sent).toHaveLength(otherFrames);
      expect(await state.storage.get('proChatControlState')).toBeUndefined();
    });

    it('answers an unmute that changes nothing to the devices of that person only', async () => {
      const phone = await join('rules-phone', MINA);
      const other = await join('rules-other', 'member_dddddddddddddddd');
      const otherFrames = other.sent.length;
      const revision = (): number => {
        const [latest] = sent(phone)
          .filter((frame: any) => frame.channel === 'chat-control-snapshot')
          .slice(-1) as any[];
        return latest.payload.revision;
      };
      const before = revision();
      await mute('rules-phone', false);
      expect(mutedStates(phone)).toEqual([false, false]);
      // The app takes only a newer state.
      expect(revision()).toBeGreaterThan(before);
      expect(other.sent).toHaveLength(otherFrames);
    });

    it('still honours a mute that was stored by device', async () => {
      const phone = await join('rules-phone', MINA);
      await mute('rules-phone', true);
      const stored = (await state.storage.get('proChatControlState')) as Record<string, unknown>;
      await state.storage.put('proChatControlState', {
        ...stored,
        mutedParticipantIds: ['rules-phone'],
      });
      room = new workerModule.MusixquareRoom(state, env);
      await write(phone, 'must be dropped');
      expect(texts(owner)).toEqual([]);
      await mute('rules-phone', false);
      await write(phone, 'allowed again');
      expect(texts(owner)).toEqual(['allowed again']);
    });

    it('delivers a whisper to every device of the person', async () => {
      const sender = await join('rules-sender', 'member_eeeeeeeeeeeeeeee');
      const phone = await join('rules-phone', MINA);
      const tablet = await join('rules-tablet', MINA);
      await chat(sender, { kind: 'whisper', targetParticipantId: 'rules-phone', text: 'psst' });
      for (const [device, targetParticipantId] of [
        [phone, 'rules-phone'],
        [tablet, 'rules-tablet'],
      ] as const) {
        expect(sent(device).at(-1)).toMatchObject({
          sender: { participantId: 'rules-sender' },
          payload: { kind: 'whisper', targetParticipantId, text: 'psst' },
        });
      }
      expect(texts(owner)).toEqual([]);
      expect(texts(sender)).toEqual([]);
    });

    it('tells the sender when a whisper reached no device of the person', async () => {
      const sender = await join('rules-sender', 'member_eeeeeeeeeeeeeeee');
      const phone = await join('rules-phone', MINA);
      const tablet = await join('rules-tablet', MINA);
      const whisper = (targetParticipantId: string) =>
        chat(sender, { kind: 'whisper', targetParticipantId, text: 'psst' });
      await leave(phone);
      await whisper('rules-phone');
      expect(texts(tablet)).toEqual(['psst']);
      expect(statuses(sender)).toEqual([]);

      await leave(tablet);
      await whisper('rules-phone');
      await whisper('rules-nobody');
      expect(statuses(sender)).toEqual([
        { kind: 'refused', reason: 'undelivered' },
        { kind: 'refused', reason: 'undelivered' },
      ]);
      expect(texts(owner)).toEqual([]);
    });

    it('delivers a whisper while the chat is frozen', async () => {
      const sender = await join('rules-sender', 'member_eeeeeeeeeeeeeeee');
      const phone = await join('rules-phone', MINA);
      await chat(owner, { kind: 'freeze', on: true });
      await chat(sender, { kind: 'whisper', targetParticipantId: 'rules-phone', text: 'psst' });
      await write(sender, 'to everybody');
      expect(texts(phone)).toEqual(['psst']);
      expect(statuses(sender)).toEqual([{ kind: 'refused', reason: 'frozen' }]);
    });

    it('counts the slow mode by person, on every device and through a page reload', async () => {
      const phone = await join('rules-phone', MINA);
      const tablet = await join('rules-tablet', MINA);
      await chat(owner, { kind: 'slowmode', seconds: 60 });
      await write(phone, 'first');
      await vi.advanceTimersByTimeAsync(5_000);
      await write(tablet, 'too soon');
      expect(texts(owner)).toEqual(['first']);
      expect(statuses(tablet)).toEqual([{ kind: 'slowmode', elapsedMs: 5_000, refused: true }]);
      expect(statuses(phone)).toEqual([]);

      await leave(phone);
      await leave(tablet);
      await vi.advanceTimersByTimeAsync(5_000);
      const reloaded = await join('rules-phone', MINA);
      expect(statuses(reloaded)).toEqual([{ kind: 'slowmode', elapsedMs: 10_000, refused: false }]);
      await write(reloaded, 'after a reload');
      expect(texts(owner)).toEqual(['first']);

      // The network may bring a message early that the app sent after a minute.
      await vi.advanceTimersByTimeAsync(49_000);
      await write(reloaded, 'too early for any network');
      expect(statuses(reloaded).at(-1)).toEqual({
        kind: 'slowmode',
        elapsedMs: 59_000,
        refused: true,
      });
      await vi.advanceTimersByTimeAsync(200);
      await write(reloaded, 'a minute later');
      expect(texts(owner)).toEqual(['first', 'a minute later']);
    });

    it('tells an entering device the rules, the slow mode it has left and the notice, in this order', async () => {
      const phone = await join('rules-phone', MINA);
      await chat(owner, { kind: 'slowmode', seconds: 60 });
      await chat(owner, { kind: 'notice', text: 'One request each' });
      await write(phone, 'first');
      await vi.advanceTimersByTimeAsync(5_000);
      const tablet = await join('rules-tablet', MINA);
      expect(
        sent(tablet)
          .filter((frame: any) => frame.channel)
          .map((frame: any) => [frame.channel, frame.payload]),
      ).toEqual([
        ['chat-control-snapshot', expect.objectContaining({ slowmodeSeconds: 60 })],
        ['chat-status', { kind: 'slowmode', elapsedMs: 5_000, refused: false }],
        ['chat-notice-snapshot', { notice: expect.objectContaining({ text: 'One request each' }) }],
      ]);
    });
  });

  it('fails privileged PRO chat provenance closed and clears controls when the owner goes', async () => {
    const authorityBodies: Record<string, unknown>[] = [];
    const authority = proAuthorityNamespace(async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      authorityBodies.push(body);
      const allowed =
        (body.permission === 'system.broadcast' &&
          body.i18nKey === 'chat.decode_skip_system_message') ||
        (body.permission === 'bot.result' &&
          body.requestId === 'bot-proof-request-0001' &&
          JSON.stringify(body.result) === JSON.stringify({ kind: 'answer', text: 'verified' }));
      return new originalResponse(
        JSON.stringify(
          allowed
            ? {
                allowed: true,
                roomCode: '000001',
                roomGeneration: 0,
                memberId: 'member_provenance000000001',
                role: 'controller',
                permission: body.permission,
              }
            : { error: 'PERMISSION_REQUIRED' },
        ),
        { status: allowed ? 200 : 403, headers: { 'content-type': 'application/json' } },
      );
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    });
    const sender = await joinProMember(room, {
      participantId: 'provenance-sender',
      presenceIncarnationId: 'provenance-presence-send',
      jti: 'provenance-ticket-sender1',
    });
    const recipient = await joinProMember(room, {
      participantId: 'provenance-target',
      presenceIncarnationId: 'provenance-presence-target',
      jti: 'provenance-ticket-target1',
    });
    const sendPayload = (eventId: string, payload: Record<string, unknown>) =>
      room.webSocketMessage(
        sender,
        JSON.stringify({ type: 'pro-realtime', version: 1, eventId, channel: 'chat', payload }),
      );
    const start = recipient.sent.length;

    await sendPayload('provenance-system-good1', {
      kind: 'system',
      text: 'ignored client fallback',
      i18nKey: 'chat.decode_skip_system_message',
    });
    // A verified answer to a question the room never saw stays here too.
    await sendPayload('provenance-bot-unasked', {
      kind: 'bot-result',
      requestId: 'bot-proof-request-0001',
      result: { kind: 'answer', text: 'verified' },
    });
    expect(recipient.sent).toHaveLength(start + 1);
    await sendPayload('provenance-bot-question', {
      kind: 'message',
      text: '//question',
      clientTs: 1,
      botRequestId: 'bot-proof-request-0001',
    });
    await sendPayload('provenance-bot-good-001', {
      kind: 'bot-result',
      requestId: 'bot-proof-request-0001',
      result: { kind: 'answer', text: 'verified' },
    });
    await sendPayload('provenance-bot-forged01', {
      kind: 'bot-result',
      requestId: 'bot-proof-request-0001',
      result: { kind: 'answer', text: 'forged' },
    });
    await sendPayload('provenance-moderation1', { kind: 'freeze', on: true });
    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'provenance-snapshot-forged',
        channel: 'chat-control-snapshot',
        payload: {
          revision: 999,
          frozen: true,
          filterEnabled: true,
          slowmodeSeconds: 60,
          muted: true,
        },
      }),
    );

    expect(recipient.sent).toHaveLength(start + 3);
    expect(authorityBodies).toContainEqual({
      roomGeneration: 0,
      participantId: 'provenance-sender',
      presenceIncarnationId: 'provenance-presence-send',
      permission: 'system.broadcast',
      i18nKey: 'chat.decode_skip_system_message',
    });
    expect(authorityBodies).toContainEqual({
      roomGeneration: 0,
      participantId: 'provenance-sender',
      presenceIncarnationId: 'provenance-presence-send',
      permission: 'bot.result',
      requestId: 'bot-proof-request-0001',
      result: { kind: 'answer', text: 'verified' },
    });
    // The refused freeze and the forged snapshot changed no rule.
    expect(await state.storage.get('proChatControlState')).toMatchObject({
      revision: 1,
      frozen: false,
      filterEnabled: false,
      slowmodeSeconds: 0,
      mutedParticipantIds: [],
    });

    // What the old owner set must not reach the next one.
    await state.storage.put('proChatControlState', {
      v: 1,
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      revision: 1,
      frozen: true,
      filterEnabled: false,
      slowmodeSeconds: 0,
      mutedParticipantIds: [],
    });
    await state.storage.put('proChatNotice', {
      v: 1,
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      notice: { text: 'From the old owner', senderLabel: 'Owner', postedAtMs: 1 },
    });
    const advanced = await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 2,
          targets: [],
          event: { type: 'pro-presence-snapshot', presenceRevision: 1, ownerless: true },
        }),
      }),
    );
    expect(advanced.status).toBe(200);
    expect(await state.storage.get('proChatControlState')).toBeUndefined();
    expect(await state.storage.get('proChatNotice')).toBeUndefined();
  });

  describe('the last notice of a PRO room', () => {
    let state: FakeDurableObjectState;
    let room: InstanceType<WorkerModule['MusixquareRoom']>;
    let owner: FakeSocket;
    let joins = 0;
    const authority = () =>
      proAuthorityNamespace(async (request) => {
        const { permission, participantId } = (await request.json()) as Record<string, string>;
        return participantId === 'notice-owner'
          ? new originalResponse(
              JSON.stringify({
                allowed: true,
                roomCode: '000001',
                roomGeneration: 0,
                memberId: 'owner_noticeauthority00001',
                role: 'owner',
                permission,
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            )
          : new originalResponse('{}', { status: 403 });
      });
    const openRoom = () =>
      new workerModule.MusixquareRoom(state, {
        PRO_SIGNALING_SECRET,
        PRO_ROOM_AUTHORITY_ROOMS: authority().binding,
      });
    const join = (participantId: string, coordinatorEpoch = 1) => {
      joins += 1;
      const serial = String(joins).padStart(8, '0');
      return joinProMember(room, {
        participantId,
        displayName: participantId === 'notice-owner' ? 'Owner' : 'Member',
        presenceIncarnationId: `notice-presence-${serial}`,
        jti: `notice-ticket-${serial}`,
        coordinatorEpoch,
        ticketSequence: joins,
      });
    };
    const send = (socket: FakeSocket, payload: Record<string, unknown>) => {
      joins += 1;
      return room.webSocketMessage(
        socket,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: `notice-event-${String(joins).padStart(8, '0')}`,
          channel: 'chat',
          payload,
        }),
      );
    };
    const kept = (socket: FakeSocket) =>
      sent(socket)
        .filter((frame: any) => frame.channel === 'chat-notice-snapshot')
        .map((frame: any) => frame.payload.notice);
    const notice = {
      text: 'One request each',
      senderLabel: 'Owner',
      postedAtMs: Date.UTC(2026, 6, 21),
    };

    beforeEach(async () => {
      vi.useFakeTimers();
      vi.setSystemTime(notice.postedAtMs);
      state = new FakeDurableObjectState();
      room = openRoom();
      owner = await join('notice-owner');
    });

    it('shows it to people who come later, also after hibernation', async () => {
      const present = await join('notice-present');
      await send(owner, { kind: 'notice', text: 'First' });
      await send(owner, { kind: 'notice', text: notice.text });
      expect(sent(present).at(-1)).toMatchObject({
        channel: 'chat',
        payload: { kind: 'notice', text: notice.text, postedAtMs: notice.postedAtMs },
      });
      vi.setSystemTime(notice.postedAtMs + 60_000);
      room = openRoom();
      expect(kept(await join('notice-late'))).toEqual([notice]);
      expect(kept(present)).toEqual([null]);
    });

    it('stores nothing from someone who may not post a notice', async () => {
      const member = await join('notice-present');
      await send(member, { kind: 'notice', text: 'Forged' });
      expect(await state.storage.get('proChatNotice')).toBeUndefined();
      await send(owner, { kind: 'notice', text: notice.text });
      await send(member, { kind: 'notice-clear' });
      expect(await state.storage.get('proChatNotice')).toMatchObject({ notice });
    });

    it.each(['notice-clear', 'clear'])(
      'forgets it with %s and tells a returning device',
      async (kind) => {
        const present = await join('notice-present');
        await send(owner, { kind });
        expect(await state.storage.get('proChatNotice')).toBeUndefined();
        await send(owner, { kind: 'notice', text: notice.text });
        await send(owner, { kind });
        expect(sent(present).at(-1)).toMatchObject({ channel: 'chat', payload: { kind } });
        expect(JSON.stringify(await state.storage.get('proChatNotice'))).not.toContain(notice.text);
        expect(kept(await join('notice-present'))).toEqual([null]);
      },
    );

    it('forgets it when the room is empty', async () => {
      await send(owner, { kind: 'notice', text: notice.text });
      expect((await broadcastProPresence(room, 2, [], 2)).status).toBe(200);
      expect(await state.storage.get('proChatNotice')).toBeUndefined();
      expect(kept(await join('notice-owner', 3))).toEqual([null]);
    });

    it('tells a returning device that its notice went while the room was empty', async () => {
      await send(owner, { kind: 'notice', text: notice.text });
      await send(owner, { kind: 'notice-clear' });
      expect((await broadcastProPresence(room, 2, [], 2)).status).toBe(200);
      expect(await state.storage.get('proChatNotice')).toBeUndefined();
      expect(kept(await join('notice-present', 3))).toEqual([null]);
    });

    it('forgets it when the word of the empty room never arrived', async () => {
      await send(owner, { kind: 'notice', text: notice.text });
      expect(kept(await join('notice-owner', 3))).toEqual([null]);
      expect(await state.storage.get('proChatNotice')).toBeUndefined();
    });

    it('keeps it when a password change renews the connections of a room in use', async () => {
      await send(owner, { kind: 'notice', text: notice.text });
      const next = `notice-presence-${String(joins + 1).padStart(8, '0')}`;
      expect((await broadcastProPresence(room, 2, [next], 2)).status).toBe(200);
      expect(kept(await join('notice-late', 2))).toEqual([notice]);
    });

    it('still opens a room whose stored notice cannot be read', async () => {
      await state.storage.put('proChatNotice', { v: 2, text: 'unknown' });
      room = openRoom();
      const late = await join('notice-late');
      expect(kept(late)).toEqual([null]);
    });
  });

  it('relays BOT failures only from a one-shot observed request across hibernation and reconnect', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-22T00:00:00.000Z'));
    const authority = proAuthorityNamespace(
      async () =>
        new originalResponse(JSON.stringify({ error: 'PERMISSION_REQUIRED' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const state = new FakeDurableObjectState();
    const env = {
      PRO_SIGNALING_SECRET,
      PRO_ROOM_AUTHORITY_ROOMS: authority.binding,
    };
    let room = new workerModule.MusixquareRoom(state, env);
    const sender = await joinProMember(room, {
      participantId: 'bot-failure-sender',
      presenceIncarnationId: 'bot-failure-presence-01',
      jti: 'bot-failure-ticket-00001',
    });
    const attacker = await joinProMember(room, {
      participantId: 'bot-failure-attacker',
      presenceIncarnationId: 'bot-failure-presence-02',
      jti: 'bot-failure-ticket-00002',
    });
    const recipient = await joinProMember(room, {
      participantId: 'bot-failure-recipient',
      presenceIncarnationId: 'bot-failure-presence-03',
      jti: 'bot-failure-ticket-00003',
    });
    const sendChat = (
      targetRoom: InstanceType<WorkerModule['MusixquareRoom']>,
      socket: FakeSocket,
      eventId: string,
      payload: Record<string, unknown>,
    ) =>
      targetRoom.webSocketMessage(
        socket,
        JSON.stringify({ type: 'pro-realtime', version: 1, eventId, channel: 'chat', payload }),
      );

    const requestId = 'bot-terminal-request-0001';
    const recipientStart = recipient.sent.length;
    await sendChat(room, sender, 'bot-terminal-message-0001', {
      kind: 'message',
      text: '//play something',
      clientTs: Date.now(),
      botRequestId: requestId,
    });
    expect(recipient.sent).toHaveLength(recipientStart + 1);
    expect(await state.storage.get('proBotRequestProofs')).toMatchObject({
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 1,
      entries: [{ requestId, participantId: 'bot-failure-sender', status: 'pending' }],
    });

    // Another authenticated participant cannot terminate or consume the
    // requester's typing bubble.
    await sendChat(room, attacker, 'bot-terminal-forged-0001', {
      kind: 'bot-result',
      requestId,
      result: { kind: 'failed' },
    });
    expect(recipient.sent).toHaveLength(recipientStart + 1);

    // Recreate the Durable Object and replace the same participant's socket.
    // The proof is durable and participant-scoped rather than tied to the old
    // presence incarnation, so the terminal failure can still be delivered.
    room = new workerModule.MusixquareRoom(state, env);
    const reconnected = await joinProMember(room, {
      participantId: 'bot-failure-sender',
      presenceIncarnationId: 'bot-failure-presence-04',
      ticketSequence: 2,
      jti: 'bot-failure-ticket-00004',
    });
    await sendChat(room, reconnected, 'bot-terminal-failed-0001', {
      kind: 'bot-result',
      requestId,
      result: { kind: 'failed' },
    });
    expect(sent(recipient).at(-1)).toMatchObject({
      payload: { kind: 'bot-result', requestId, result: { kind: 'failed' } },
      sender: { participantId: 'bot-failure-sender' },
    });
    const afterFailure = recipient.sent.length;

    // The consumed tombstone rejects a replay without consulting PRO authority.
    await sendChat(room, reconnected, 'bot-terminal-replay-0001', {
      kind: 'bot-result',
      requestId,
      result: { kind: 'failed' },
    });
    expect(recipient.sent).toHaveLength(afterFailure);
    expect(authority.roomFetch).not.toHaveBeenCalled();

    const limitedRequestId = 'bot-terminal-request-0002';
    await sendChat(room, reconnected, 'bot-terminal-message-0002', {
      kind: 'message',
      text: '//play another song',
      clientTs: Date.now(),
      botRequestId: limitedRequestId,
    });
    await sendChat(room, reconnected, 'bot-terminal-limited-0001', {
      kind: 'bot-result',
      requestId: limitedRequestId,
      result: { kind: 'rate_limited', retryAfterSeconds: 30 },
    });
    expect(sent(recipient).at(-1)).toMatchObject({
      payload: {
        kind: 'bot-result',
        requestId: limitedRequestId,
        result: { kind: 'rate_limited', retryAfterSeconds: 30 },
      },
    });

    await vi.advanceTimersByTimeAsync(60_001);
    await room.alarm();
    await state.flushWaitUntil();
    expect(await state.storage.get('proBotRequestProofs')).toMatchObject({ entries: [] });
  });

  it('rate-limits PRO realtime frames and closes oversized senders without affecting peers', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T00:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const sender = await joinProMember(room, {
      participantId: 'limited-sender',
      presenceIncarnationId: 'limited-presence-sender',
      jti: 'limited-ticket-sender01',
    });
    const recipient = await joinProMember(room, {
      participantId: 'limited-recipient',
      presenceIncarnationId: 'limited-presence-target',
      jti: 'limited-ticket-target01',
    });
    const recipientStart = recipient.sent.length;
    for (let index = 0; index < 120; index++) {
      await room.webSocketMessage(
        sender,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: `rate-event-${String(index).padStart(8, '0')}`,
          channel: 'presence',
          payload: { state: 'active' },
        }),
      );
    }
    expect(recipient.sent).toHaveLength(recipientStart + 120);

    await room.webSocketMessage(
      sender,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'rate-event-over-limit',
        channel: 'presence',
        payload: { state: 'active' },
      }),
    );
    expect(sender.closeEvents.at(-1)?.reason).toBe('SIGNALING_RATE_LIMITED');
    expect(recipient.closed).toBe(false);

    const oversized = await joinProMember(room, {
      participantId: 'oversized-sender',
      presenceIncarnationId: 'oversized-presence-send',
      jti: 'oversized-ticket-sender1',
    });
    await room.webSocketMessage(oversized, 'x'.repeat(8 * 1024 + 1));
    expect(oversized.closeEvents.at(-1)?.reason).toBe('SIGNALING_MESSAGE_TOO_LARGE');
    expect(recipient.closed).toBe(false);
  });

  it('durably fences owner-deleted PRO signaling until a newer non-empty authority snapshot', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-18T00:00:00.000Z'));
    const state = new FakeDurableObjectState();
    let room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const owner = await joinProMember(room, {
      participantId: 'deleted-owner',
      memberId: 'owner_0123456789abcdef',
      coordinatorEpoch: 1,
      presenceRevision: 1,
      presenceIncarnationId: 'deleted-owner-presence',
      jti: 'deleted-owner-ticket-01',
    });
    const removalId = 'removal_abcdefghijklmnopqrstuv';
    const removedOwnerAuthorityEpoch = 7;
    const fenceRequest = () =>
      new Request('https://signaling.internal/internal/admin/v1/owner-account-deleted', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          roomGeneration: 0,
          removalId,
          removedOwnerAuthorityEpoch,
          fencedCoordinatorEpoch: 1,
        }),
      });

    const fenced = await room.fetch(fenceRequest());
    expect(fenced.status).toBe(200);
    expect(JSON.parse(String(fenced.body))).toEqual({
      ok: true,
      roomCode: '000001',
      roomGeneration: 0,
      status: 'suspended',
      reason: 'owner_account_deleted',
      fenceStatus: 'installed',
      changed: true,
      removalId,
      removedOwnerAuthorityEpoch,
      fencedCoordinatorEpoch: 1,
      effectiveCoordinatorEpoch: 1,
    });
    expect(owner.closeEvents).toEqual([{ code: 1008, reason: 'PRO_OWNER_ACCOUNT_DELETED' }]);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toEqual({
      v: 2,
      roomCode: '000001',
      roomGeneration: 0,
      removalId,
      removedOwnerAuthorityEpoch,
      fencedCoordinatorEpoch: 1,
      installedAtMs: Date.now(),
    });
    expect(JSON.parse(String((await room.fetch(fenceRequest())).body))).toMatchObject({
      fenceStatus: 'installed',
      changed: false,
      removalId,
      effectiveCoordinatorEpoch: 1,
    });

    room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const pairCount = FakeWebSocketPair.pairs.length;
    const blocked = await room.fetch(
      await proWsRequest({
        participantId: 'future-owner',
        coordinatorEpoch: 2,
        presenceRevision: 2,
        presenceIncarnationId: 'future-owner-presence',
        jti: 'future-owner-ticket-001',
      }),
    );
    expect(blocked.status).toBe(423);
    expect(JSON.parse(String(blocked.body))).toEqual({ error: 'PRO_OWNER_ACCOUNT_DELETED' });
    expect(FakeWebSocketPair.pairs).toHaveLength(pairCount);

    const broadcast = (coordinatorEpoch: number, presenceRevision: number, targets: string[]) =>
      room.fetch(
        new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify({
            roomCode: '000001',
            roomGeneration: 0,
            coordinatorEpoch,
            targets,
            event: { type: 'pro-presence-snapshot', presenceRevision },
          }),
        }),
      );

    expect((await broadcast(1, 2, ['deleted-owner-presence'])).status).toBe(200);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toBeTruthy();
    expect((await broadcast(2, 3, [])).status).toBe(200);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toBeTruthy();

    expect((await broadcast(2, 4, ['future-owner-presence'])).status).toBe(200);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toBeUndefined();
    const admitted = await room.fetch(
      await proWsRequest({
        participantId: 'future-owner',
        coordinatorEpoch: 2,
        presenceRevision: 4,
        presenceIncarnationId: 'future-owner-presence',
        jti: 'future-owner-ticket-001',
      }),
    );
    expect(admitted.status).toBe(101);
  });

  it('treats an exact removal behind newer signaling authority as a stale no-op', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const currentOwner = await joinProMember(room, {
      participantId: 'current-owner',
      memberId: 'owner_0123456789abcdef',
      coordinatorEpoch: 3,
      presenceRevision: 3,
      presenceIncarnationId: 'current-owner-presence',
      jti: 'current-owner-ticket-001',
    });
    const exactRequest = (
      fencedCoordinatorEpoch: number,
      removalId = 'removal_abcdefghijklmnopqrstuv',
      removedOwnerAuthorityEpoch = 7,
    ) =>
      new Request('https://signaling.internal/internal/admin/v1/owner-account-deleted', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          roomGeneration: 0,
          removalId,
          removedOwnerAuthorityEpoch,
          fencedCoordinatorEpoch,
        }),
      });

    const stale = await room.fetch(exactRequest(2));
    expect(stale.status).toBe(200);
    expect(JSON.parse(String(stale.body))).toMatchObject({
      fenceStatus: 'stale',
      changed: false,
      removalId: 'removal_abcdefghijklmnopqrstuv',
      fencedCoordinatorEpoch: 2,
      effectiveCoordinatorEpoch: 3,
    });
    expect(currentOwner.closeEvents).toEqual([]);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toBeUndefined();

    const installed = await room.fetch(exactRequest(3));
    expect(JSON.parse(String(installed.body))).toMatchObject({
      fenceStatus: 'installed',
      changed: true,
      effectiveCoordinatorEpoch: 3,
    });
    expect(currentOwner.closeEvents).toEqual([{ code: 1008, reason: 'PRO_OWNER_ACCOUNT_DELETED' }]);
    const stored = await state.storage.get('proOwnerAccountDeletionFence');

    const conflict = await room.fetch(exactRequest(3, 'removal_qrstuvwxyzABCDEFGHIJKL', 8));
    expect(conflict.status).toBe(409);
    expect(JSON.parse(String(conflict.body))).toEqual({
      error: 'PRO_OWNER_ACCOUNT_DELETION_FENCE_CONFLICT',
    });
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toEqual(stored);
  });

  it('keeps rollout-era room-only deletion requests fail-closed until a newer epoch', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const owner = await joinProMember(room, {
      participantId: 'legacy-owner',
      memberId: 'owner_0123456789abcdef',
      coordinatorEpoch: 4,
      presenceRevision: 1,
      presenceIncarnationId: 'legacy-owner-presence',
      jti: 'legacy-owner-ticket-001',
    });
    const legacyRequest = new Request(
      'https://signaling.internal/internal/admin/v1/owner-account-deleted',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({ roomCode: '000001', roomGeneration: 0 }),
      },
    );

    const fenced = await room.fetch(legacyRequest);
    expect(fenced.status).toBe(200);
    expect(JSON.parse(String(fenced.body))).toEqual({
      ok: true,
      roomCode: '000001',
      roomGeneration: 0,
      status: 'suspended',
      reason: 'owner_account_deleted',
      changed: true,
    });
    expect(owner.closeEvents).toEqual([{ code: 1008, reason: 'PRO_OWNER_ACCOUNT_DELETED' }]);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toMatchObject({
      v: 1,
      fencedCoordinatorEpoch: 4,
    });

    const broadcast = (coordinatorEpoch: number, presenceRevision: number) =>
      room.fetch(
        new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify({
            roomCode: '000001',
            roomGeneration: 0,
            coordinatorEpoch,
            targets: ['replacement-owner-presence'],
            event: { type: 'pro-presence-snapshot', presenceRevision },
          }),
        }),
      );
    expect((await broadcast(4, 2)).status).toBe(200);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toBeTruthy();

    const upgraded = await room.fetch(
      new Request('https://signaling.internal/internal/admin/v1/owner-account-deleted', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          roomGeneration: 0,
          removalId: 'removal_abcdefghijklmnopqrstuv',
          removedOwnerAuthorityEpoch: 7,
          fencedCoordinatorEpoch: 4,
        }),
      }),
    );
    expect(JSON.parse(String(upgraded.body))).toMatchObject({
      fenceStatus: 'installed',
      changed: true,
      effectiveCoordinatorEpoch: 4,
    });
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toMatchObject({
      v: 2,
      removalId: 'removal_abcdefghijklmnopqrstuv',
      removedOwnerAuthorityEpoch: 7,
      fencedCoordinatorEpoch: 4,
    });
    expect((await broadcast(5, 3)).status).toBe(200);
    expect(await state.storage.get('proOwnerAccountDeletionFence')).toBeUndefined();
  });

  it.each([false, true])(
    'persists a retried deletion fence before acknowledging it (legacy: %s)',
    async (legacy) => {
      const state = new FakeDurableObjectState();
      const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
      const owner = await joinProMember(room, {
        participantId: 'deleted-owner',
        memberId: 'owner_0123456789abcdef',
        presenceIncarnationId: 'deleted-owner-presence',
        jti: 'deleted-owner-ticket-01',
      });
      const originalPut = state.storage.put.bind(state.storage);
      state.storage.put = vi.fn(async (key: string, value: unknown) => {
        if (key === 'proOwnerAccountDeletionFence') throw new Error('transient storage failure');
        return originalPut(key, value);
      });
      const request = new Request(
        'https://signaling.internal/internal/admin/v1/owner-account-deleted',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify({
            roomCode: '000001',
            roomGeneration: 0,
            ...(!legacy
              ? {
                  removalId: 'removal_abcdefghijklmnopqrstuv',
                  removedOwnerAuthorityEpoch: 7,
                  fencedCoordinatorEpoch: 1,
                }
              : {}),
          }),
        },
      );

      await expect(room.fetch(request.clone())).rejects.toThrow('transient storage failure');
      expect(owner.closeEvents).toEqual([{ code: 1008, reason: 'PRO_OWNER_ACCOUNT_DELETED' }]);
      expect(await state.storage.get('proOwnerAccountDeletionFence')).toBeUndefined();
      await expect(room.fetch(request.clone())).rejects.toThrow('transient storage failure');
      const blockedInMemory = await room.fetch(
        await proWsRequest({ jti: 'memory-fence-ticket-01' }),
      );
      expect(blockedInMemory.status).toBe(423);

      state.storage.put = originalPut;
      const repaired = await room.fetch(request.clone());
      expect(repaired.status).toBe(200);
      expect(JSON.parse(String(repaired.body))).toMatchObject({
        status: 'suspended',
        reason: 'owner_account_deleted',
        changed: false,
        ...(!legacy ? { fenceStatus: 'installed' } : {}),
      });
      expect(await state.storage.get('proOwnerAccountDeletionFence')).toMatchObject({
        v: legacy ? 1 : 2,
        roomCode: '000001',
        roomGeneration: 0,
        fencedCoordinatorEpoch: 1,
      });

      const restarted = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
      const pairCount = FakeWebSocketPair.pairs.length;
      const blockedAfterRestart = await restarted.fetch(
        await proWsRequest({ jti: 'restarted-fence-ticket-01' }),
      );
      expect(blockedAfterRestart.status).toBe(423);
      expect(JSON.parse(String(blockedAfterRestart.body))).toEqual({
        error: 'PRO_OWNER_ACCOUNT_DELETED',
      });
      expect(FakeWebSocketPair.pairs).toHaveLength(pairCount);
    },
  );

  it('bounds and cancels a stalled private signaling JSON body', async () => {
    const timeoutController = new AbortController();
    const timeoutSignal = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() => timeoutController.signal);
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
      PRO_SIGNALING_SECRET,
    });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"roomCode":"000001"'));
      },
      cancel,
    });
    const pending = room.fetch(
      new Request('https://signaling.internal/internal/admin/v1/decommission', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
    );
    timeoutController.abort(new DOMException('private body timeout', 'TimeoutError'));

    const response = await pending;
    timeoutSignal.mockRestore();
    expect(response.status).toBe(400);
    expect(JSON.parse(String(response.body))).toEqual({ error: 'INVALID_REQUEST' });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('decommissions every PRO socket, leaves only a tombstone, and rejects old tickets idempotently', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-18T00:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const coordinatorRequest = await proWsRequest({
      role: 'member',
      participantId: 'coordinator-device',
      jti: 'coordinator-ticket-0001',
    });
    await room.fetch(coordinatorRequest);
    const coordinator = lastServer();
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'signed-member',
        jti: 'member-ticket-0000001',
      }),
    );
    const member = lastServer();
    await room.fetch(
      new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          targets: ['presence-incarnation-0001'],
          event: { type: 'pro-presence-snapshot', presenceRevision: 1 },
        }),
      }),
    );
    await state.storage.put('unrelatedPersistedState', { shouldBeDeleted: true });
    await state.storage.setAlarm(Date.now() + 60_000);
    const requestId = '12345678-1234-4123-8123-123456789abc';
    const decommissionRequest = () =>
      new Request('https://signaling.internal/internal/admin/v1/decommission', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({ roomCode: '000001', requestId }),
      });

    const wrongMethod = await room.fetch(
      new Request('https://signaling.internal/internal/admin/v1/decommission', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({ roomCode: '000001', requestId }),
      }),
    );
    expect(wrongMethod.status).toBe(404);
    expect(coordinator.closed).toBe(false);
    expect(member.closed).toBe(false);

    const first = await room.fetch(decommissionRequest());

    expect(first.status).toBe(200);
    expect(JSON.parse(String(first.body))).toEqual({
      ok: true,
      roomCode: '000001',
      roomGeneration: 0,
      status: 'decommissioned',
      changed: true,
    });
    expect(coordinator.closeEvents).toEqual([{ code: 1012, reason: 'PRO_ROOM_DECOMMISSIONED' }]);
    expect(member.closeEvents).toEqual([{ code: 1012, reason: 'PRO_ROOM_DECOMMISSIONED' }]);
    expect(state.storage.deleteAllCalls).toBe(0);
    expect(state.storage.alarmTime).toBeNull();
    expect([...state.storage.data.keys()]).toEqual(['proRoomDecommissioned']);
    expect(await state.storage.get('proRoomDecommissioned')).toEqual({
      v: 1,
      roomCode: '000001',
      roomGeneration: 0,
      requestId,
      decommissionedAtMs: Date.now(),
    });

    const pairCount = FakeWebSocketPair.pairs.length;
    const rejected = await room.fetch(coordinatorRequest);
    expect(rejected.status).toBe(410);
    expect(JSON.parse(String(rejected.body))).toEqual({ error: 'PRO_ROOM_DECOMMISSIONED' });
    expect(FakeWebSocketPair.pairs).toHaveLength(pairCount);

    const residueSocket = new FakeSocket();
    residueSocket.serializeAttachment({
      v: 1,
      role: 'guest',
      roomKind: 'pro',
      roomId: '000001',
      roomGeneration: 0,
      peerId: 'late-residue',
    });
    state.sockets.push(residueSocket);
    await state.storage.put('lateResidue', { shouldBeDeleted: true });
    await state.storage.setAlarm(Date.now() + 60_000);

    const repeated = await room.fetch(decommissionRequest());
    expect(repeated.status).toBe(200);
    expect(JSON.parse(String(repeated.body))).toEqual({
      ok: true,
      roomCode: '000001',
      roomGeneration: 0,
      status: 'decommissioned',
      changed: false,
    });
    expect(state.storage.deleteAllCalls).toBe(0);
    expect([...state.storage.data.keys()]).toEqual(['proRoomDecommissioned']);
    expect(residueSocket.closeEvents).toEqual([{ code: 1012, reason: 'PRO_ROOM_DECOMMISSIONED' }]);
    expect(state.storage.alarmTime).toBeNull();
    expect(coordinator.closeEvents).toHaveLength(1);
    expect(member.closeEvents).toHaveLength(1);
  });

  it.each([
    { operation: 'presence', restart: false },
    { operation: 'presence', restart: true },
    { operation: 'owner-deletion', restart: false },
    { operation: 'owner-deletion', restart: true },
  ])(
    'does not restore deleted signaling state from late $operation delivery (restart=$restart)',
    async ({ operation, restart }) => {
      const state = new FakeDurableObjectState();
      const initial = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
      const roomGeneration = 23;
      const headers = {
        'content-type': 'application/json',
        'x-mxqr-pro-room-code': '000001',
        'x-mxqr-pro-room-generation': String(roomGeneration),
      };
      const deleted = await initial.fetch(
        new Request('https://signaling.internal/internal/admin/v1/decommission', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            roomCode: '000001',
            roomGeneration,
            requestId: '42345678-1234-4123-8123-123456789abc',
          }),
        }),
      );
      expect(deleted.status).toBe(200);
      const retained = await state.storage.list();
      expect([...retained.keys()]).toEqual(['proRoomDecommissioned']);
      const room = restart
        ? new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET })
        : initial;
      const path =
        operation === 'presence'
          ? '/internal/realtime/v1/broadcast'
          : '/internal/admin/v1/owner-account-deleted';
      const response = await room.fetch(
        new Request(`https://signaling.internal${path}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            roomCode: '000001',
            roomGeneration,
            ...(operation === 'presence'
              ? {
                  coordinatorEpoch: 4,
                  targets: ['deleted-member-presence-01'],
                  event: { type: 'pro-presence-snapshot', presenceRevision: 9 },
                }
              : {
                  removalId: 'removal_abcdefghijklmnopqrstuv',
                  removedOwnerAuthorityEpoch: 7,
                  fencedCoordinatorEpoch: 4,
                }),
          }),
        }),
      );
      expect(await state.storage.list()).toEqual(retained);
      expect(response.status).toBe(410);
      expect(JSON.parse(String(response.body))).toEqual({ error: 'PRO_ROOM_DECOMMISSIONED' });
      expect(state.storage.alarmTime).toBeNull();
    },
  );

  it('serializes PRO admission behind permanent decommission', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const requestId = '22345678-1234-4123-8123-123456789abc';
    let releaseList!: () => void;
    let markListStarted!: () => void;
    const listGate = new Promise<void>((resolve) => {
      releaseList = resolve;
    });
    const listStarted = new Promise<void>((resolve) => {
      markListStarted = resolve;
    });
    const originalList = state.storage.list.bind(state.storage);
    state.storage.list = async (): Promise<Map<string, unknown>> => {
      markListStarted();
      await listGate;
      return originalList();
    };

    const decommission = room.fetch(
      new Request('https://signaling.internal/internal/admin/v1/decommission', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({ roomCode: '000001', requestId }),
      }),
    );
    await listStarted;
    const pairCount = FakeWebSocketPair.pairs.length;
    const lateAdmission = room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'late-coordinator',
        jti: 'late-coordinator-ticket-0001',
      }),
    );
    releaseList();

    expect((await decommission).status).toBe(200);
    const rejected = await lateAdmission;
    expect(rejected.status).toBe(410);
    expect(JSON.parse(String(rejected.body))).toEqual({ error: 'PRO_ROOM_DECOMMISSIONED' });
    expect(FakeWebSocketPair.pairs).toHaveLength(pairCount);
    expect([...state.storage.data.keys()]).toEqual(['proRoomDecommissioned']);
  });

  it('rejects the legacy coordinator developer-dispatch route without forwarding frames', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-device',
        presenceIncarnationId: 'presence-incarnation-0001',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const coordinator = lastServer();
    const frame = {
      type: 'developer-command',
      version: 2,
      roomCode: '000001',
      coordinatorEpoch: 1,
      commandId: 'cmd_1234567890123456789012',
      expiresAtMs: Date.now() + 30_000,
      expected: {
        queueItemId: '11111111-1111-4111-8111-111111111111',
        playlistRevision: 3,
        playbackRevision: 7,
      },
      command: {
        type: 'set_effects',
        effects: {
          reverb: { mixPercent: 40, decaySeconds: 1 },
          equalizer: { bandsDb: [0, -2, 0, 4, 6] },
          virtualBass: { strengthPercent: 60 },
          virtualSurround: { widthPercent: 120 },
        },
      },
    };
    const dispatch = (presenceIncarnationId: string) =>
      room.fetch(
        new Request('https://signaling.internal/internal/developer/v1/dispatch', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify({
            roomCode: '000001',
            coordinatorEpoch: 1,
            coordinatorParticipantId: 'coordinator-device',
            coordinatorPresenceIncarnationId: presenceIncarnationId,
            developerControlVersion: 2,
            frame,
          }),
        }),
      );

    const initialSentCount = coordinator.sent.length;
    const accepted = await dispatch('presence-incarnation-0001');
    expect(accepted.status).toBe(409);
    expect(JSON.parse(String(accepted.body))).toEqual({ error: 'PRO_COORDINATOR_REMOVED' });
    expect(coordinator.sent).toHaveLength(initialSentCount);

    const sentCount = coordinator.sent.length;
    const rejected = await dispatch('presence-incarnation-stale');
    expect(rejected.status).toBe(409);
    expect(coordinator.sent).toHaveLength(sentCount);
  });

  it('rejects the legacy v3 next-command route without forwarding frames', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-device',
        presenceIncarnationId: 'presence-incarnation-0001',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const coordinator = lastServer();
    const frame = {
      type: 'developer-command',
      version: 3,
      roomCode: '000001',
      coordinatorEpoch: 1,
      commandId: 'cmd_1234567890123456789012',
      expiresAtMs: Date.now() + 30_000,
      expected: {
        queueItemId: '11111111-1111-4111-8111-111111111111',
        playlistRevision: 3,
        playbackRevision: 7,
      },
      command: { type: 'next' },
    };
    const accepted = await room.fetch(
      new Request('https://signaling.internal/internal/developer/v1/dispatch', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': '000001',
          'x-mxqr-pro-room-generation': '0',
        },
        body: JSON.stringify({
          roomCode: '000001',
          coordinatorEpoch: 1,
          coordinatorParticipantId: 'coordinator-device',
          coordinatorPresenceIncarnationId: 'presence-incarnation-0001',
          developerControlVersion: 3,
          frame,
        }),
      }),
    );

    expect(accepted.status).toBe(409);
    expect(JSON.parse(String(accepted.body))).toEqual({ error: 'PRO_COORDINATOR_REMOVED' });
    expect(sent(coordinator)).not.toContainEqual(frame);
  });

  it('rejects the legacy coordinator invalidation route before parsing or forwarding', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-device',
        presenceIncarnationId: 'presence-incarnation-0001',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const coordinator = lastServer();
    const frame = {
      type: 'developer-invalidation',
      version: 1,
      roomCode: '000001',
      coordinatorEpoch: 1,
      revision: 9,
      playlistRevision: 4,
    };
    const addition = {
      type: 'pro-queue-addition',
      version: 1,
      roomCode: '000001',
      coordinatorEpoch: 1,
      playlistRevision: 4,
      eventId: 'qa_000001_4_9',
      actorName: 'Studio bot',
      count: 25,
      firstTitle: 'Gangnam Style',
    };
    const invalidate = (
      presenceIncarnationId: string,
      nextFrame: unknown = frame,
      nextAddition: unknown = undefined,
    ) =>
      room.fetch(
        new Request('https://signaling.internal/internal/developer/v1/invalidate', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': '000001',
            'x-mxqr-pro-room-generation': '0',
          },
          body: JSON.stringify({
            roomCode: '000001',
            coordinatorEpoch: 1,
            coordinatorParticipantId: 'coordinator-device',
            coordinatorPresenceIncarnationId: presenceIncarnationId,
            developerControlVersion: 1,
            frame: nextFrame,
            ...(nextAddition === undefined ? {} : { addition: nextAddition }),
          }),
        }),
      );

    const initialSentCount = coordinator.sent.length;
    const accepted = await invalidate('presence-incarnation-0001');
    expect(accepted.status).toBe(409);
    expect(JSON.parse(String(accepted.body))).toEqual({ error: 'PRO_COORDINATOR_REMOVED' });
    expect(coordinator.sent).toHaveLength(initialSentCount);

    const withAddition = await invalidate('presence-incarnation-0001', frame, addition);
    expect(withAddition.status).toBe(409);
    expect(coordinator.sent).toHaveLength(initialSentCount);

    const sentCount = coordinator.sent.length;
    const stale = await invalidate('presence-incarnation-stale');
    expect(stale.status).toBe(409);
    expect(coordinator.sent).toHaveLength(sentCount);

    const malformed = await invalidate('presence-incarnation-0001', {
      ...frame,
      unexpected: true,
    });
    expect(malformed.status).toBe(409);
    expect(coordinator.sent).toHaveLength(sentCount);

    const malformedAddition = await invalidate('presence-incarnation-0001', frame, {
      ...addition,
      actorName: 'x'.repeat(31),
    });
    expect(malformedAddition.status).toBe(409);
    expect(coordinator.sent).toHaveLength(sentCount);

    const malformedTitle = await invalidate('presence-incarnation-0001', frame, {
      ...addition,
      firstTitle: 'bad\u202ename',
    });
    expect(malformedTitle.status).toBe(409);
    expect(coordinator.sent).toHaveLength(sentCount);

    const sendAttempts: unknown[] = [];
    const originalSend = coordinator.send.bind(coordinator);
    coordinator.send = (raw: string) => {
      sendAttempts.push(JSON.parse(raw));
      throw new Error('socket send failed');
    };
    const failedInvalidation = await invalidate('presence-incarnation-0001', frame, addition);
    expect(failedInvalidation.status).toBe(409);
    expect(sendAttempts).toEqual([]);
    coordinator.send = originalSend;
  });

  it('refuses a member list and an event of an earlier epoch that arrive late', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const errorOf = async (response: Promise<Response>) => {
      const { status, body } = await response;
      return [status, JSON.parse(String(body)).error];
    };
    const presenceIncarnationId = 'epoch-two-presence-000001';
    await broadcastProPresence(room, 5, ['epoch-one-presence-000001']);
    expect((await broadcastProPresence(room, 1, [presenceIncarnationId], 2)).status).toBe(200);
    const member = await joinProMember(room, {
      participantId: 'epoch-two-member',
      coordinatorEpoch: 2,
      presenceIncarnationId,
      jti: 'epoch-two-ticket-0000001',
    });
    const frames = member.sent.length;
    const authority = await state.storage.get('proSignalingPresenceAuthority');

    expect(await errorOf(broadcastProPresence(room, 6, ['epoch-one-presence-000001']))).toEqual([
      409,
      'PRO_ROOM_EPOCH_STALE',
    ]);
    expect(
      await errorOf(
        room.fetch(
          new Request('https://signaling.internal/internal/realtime/v1/broadcast', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-mxqr-pro-room-code': '000001',
              'x-mxqr-pro-room-generation': '0',
            },
            body: JSON.stringify({
              roomCode: '000001',
              coordinatorEpoch: 1,
              targets: [presenceIncarnationId],
              event: { type: 'pro-playback-commit' },
            }),
          }),
        ),
      ),
    ).toEqual([409, 'PRO_ROOM_EPOCH_STALE']);

    expect(await state.storage.get('proSignalingPresenceAuthority')).toEqual(authority);
    expect(member.closed).toBe(false);
    expect(member.sent).toHaveLength(frames);
  });

  it('advancing a PRO room epoch closes every prior-epoch member and rejects stale tickets', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-one',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const oldCoordinator = lastServer();
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'member-one',
        jti: 'member-ticket-0000001',
      }),
    );
    const oldMember = lastServer();

    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-two',
        coordinatorEpoch: 2,
        jti: 'coordinator-ticket-0002',
      }),
    );
    const newCoordinator = lastServer();

    expect(oldCoordinator.closeEvents.at(-1)?.reason).toBe('PRO_ROOM_EPOCH_ADVANCED');
    expect(oldMember.closeEvents.at(-1)?.reason).toBe('PRO_ROOM_EPOCH_ADVANCED');
    expect(newCoordinator.closed).toBe(false);

    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'stale-member',
        jti: 'stale-member-ticket01',
      }),
    );
    const staleMember = lastServer();
    expect(staleMember.closed).toBe(true);
    expect(sent(staleMember)[0]).toMatchObject({ message: 'PRO_COORDINATOR_EPOCH_STALE' });
  });

  it('reconnects an owner identity after a PIN security epoch and closes revoked members', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'pin-owner',
        presenceIncarnationId: 'pin-owner-incarnation01',
        ticketSequence: 1,
        jti: 'pin-owner-old-ticket-01',
      }),
    );
    const oldOwner = lastServer();
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'pin-revoked-member',
        presenceIncarnationId: 'pin-member-incarnation1',
        ticketSequence: 1,
        jti: 'pin-member-old-ticket01',
      }),
    );
    const revokedMember = lastServer();

    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'pin-owner',
        coordinatorEpoch: 2,
        presenceIncarnationId: 'pin-owner-incarnation01',
        ticketSequence: 2,
        jti: 'pin-owner-new-ticket-02',
      }),
    );
    const reconnectedOwner = lastServer();

    expect(oldOwner.closeEvents.at(-1)?.reason).toBe('PRO_ROOM_EPOCH_ADVANCED');
    expect(revokedMember.closeEvents.at(-1)?.reason).toBe('PRO_ROOM_EPOCH_ADVANCED');
    expect(reconnectedOwner.closed).toBe(false);
    expect(reconnectedOwner.deserializeAttachment()).toMatchObject({
      participantId: 'pin-owner',
      coordinatorEpoch: 2,
      ticketSequence: 2,
    });

    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'pin-revoked-member',
        presenceIncarnationId: 'pin-member-incarnation1',
        ticketSequence: 2,
        coordinatorEpoch: 1,
        jti: 'pin-member-stale-ticket2',
      }),
    );
    const staleMember = lastServer();
    expect(staleMember.closed).toBe(true);
    expect(sent(staleMember)[0]).toMatchObject({ message: 'PRO_COORDINATOR_EPOCH_STALE' });
    expect(reconnectedOwner.closed).toBe(false);
  });

  it('rejects a replayed member ticket without replacing the live participant', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-one',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const memberRequest = await proWsRequest({
      role: 'member',
      participantId: 'same-member',
      jti: 'replayed-member-ticket',
    });
    await room.fetch(memberRequest);
    const first = lastServer();
    const rehydratedRoom = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await rehydratedRoom.fetch(memberRequest);
    const replay = lastServer();

    expect(first.closed).toBe(false);
    expect(replay.closed).toBe(true);
    expect(sent(replay)[0]).toMatchObject({ message: 'PRO_SIGNALING_TICKET_REPLAYED' });
    expect(
      state.sockets.filter(
        (socket) =>
          !socket.closed &&
          (socket.deserializeAttachment() as { participantId?: string } | null)?.participantId ===
            'same-member',
      ),
    ).toHaveLength(1);
  });

  it('accepts a fresh member ticket for a legitimate reconnect after rejecting a replay', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-one',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const firstRequest = await proWsRequest({
      role: 'member',
      participantId: 'same-member',
      jti: 'first-member-ticket-0001',
    });
    await room.fetch(firstRequest);
    const first = lastServer();
    await room.fetch(firstRequest);
    expect(lastServer().closed).toBe(true);

    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'same-member',
        jti: 'fresh-member-ticket-0002',
        ticketSequence: 2,
      }),
    );
    const reconnect = lastServer();

    expect(first.closeEvents.at(-1)?.reason).toBe('PRO_MEMBER_REPLACED');
    expect(reconnect.closed).toBe(false);
    expect(sent(reconnect)[0]).toMatchObject({ type: 'peer-open', peerId: 'same-member' });
  });

  it('keeps a reconnected PRO device in the conversation when its old connection ends late', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const other = await joinProMember(room, {
      participantId: 'staying-member',
      presenceIncarnationId: 'staying-presence-00000001',
      jti: 'staying-member-ticket-01',
    });
    const connect = (ticketSequence: number) =>
      joinProMember(room, {
        participantId: 'moving-member',
        presenceIncarnationId: 'moving-presence-000000001',
        ticketSequence,
        jti: `moving-member-ticket-0${ticketSequence}`,
      });
    const send = (socket: FakeSocket, channel: string, payload: Record<string, unknown>) =>
      room.webSocketMessage(
        socket,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: 'moving-member-event-0001',
          channel,
          payload,
        }),
      );
    const texts = (socket: FakeSocket) =>
      sent(socket).flatMap((frame: any) => frame.payload?.text ?? []);

    const old = await connect(1);
    const reconnected = await connect(2);
    expect(old.closeEvents).toEqual([{ code: 1012, reason: 'PRO_MEMBER_REPLACED' }]);

    // A message that was still on its way through the old connection.
    await send(old, 'chat', { kind: 'message', text: 'from the old connection', clientTs: 1 });
    await room.webSocketClose(old);

    await send(other, 'chat', { kind: 'message', text: 'to the new connection', clientTs: 2 });
    await send(reconnected, 'chat', { kind: 'message', text: 'from the new one', clientTs: 3 });
    expect(texts(reconnected)).toEqual(['to the new connection']);
    expect(texts(other)).toEqual(['from the new one']);
    expect(reconnected.closed).toBe(false);
  });

  it('never lets a delayed lower-sequence member ticket reverse-replace a newer socket', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-one',
        jti: 'coordinator-high-water',
      }),
    );
    const delayed = await proWsRequest({
      role: 'member',
      participantId: 'sequenced-member',
      presenceIncarnationId: 'presence-incarnation-old1',
      ticketSequence: 1,
      jti: 'delayed-member-ticket-01',
    });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'sequenced-member',
        presenceIncarnationId: 'presence-incarnation-new2',
        ticketSequence: 2,
        jti: 'newer-member-ticket-0002',
      }),
    );
    const live = lastServer();

    await room.fetch(delayed);
    const stale = lastServer();
    expect(stale.closed).toBe(true);
    expect(sent(stale)[0]).toMatchObject({ message: 'PRO_SIGNALING_TICKET_STALE' });
    expect(live.closed).toBe(false);

    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'sequenced-member',
        presenceIncarnationId: 'presence-incarnation-new2',
        ticketSequence: 3,
        jti: 'higher-member-ticket-0003',
      }),
    );
    const reconnected = lastServer();
    expect(live.closeEvents.at(-1)?.reason).toBe('PRO_MEMBER_REPLACED');
    expect(reconnected.closed).toBe(false);
  });

  it('never lets a delayed lower-sequence coordinator ticket reverse-replace a newer socket', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const delayed = await proWsRequest({
      role: 'member',
      participantId: 'sequenced-coordinator',
      presenceIncarnationId: 'presence-incarnation-old1',
      ticketSequence: 1,
      jti: 'delayed-host-ticket-0001',
    });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'sequenced-coordinator',
        presenceIncarnationId: 'presence-incarnation-new2',
        ticketSequence: 2,
        jti: 'newer-host-ticket-00002',
      }),
    );
    const live = lastServer();

    await room.fetch(delayed);
    const stale = lastServer();
    expect(stale.closed).toBe(true);
    expect(sent(stale)[0]).toMatchObject({ message: 'PRO_SIGNALING_TICKET_STALE' });
    expect(live.closed).toBe(false);
  });

  it('recovers participant sequence high-water from a hibernated socket', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'hibernated-coordinator',
        ticketSequence: 1,
        jti: 'hibernated-host-ticket-01',
      }),
    );
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'hibernated-member',
        presenceIncarnationId: 'presence-incarnation-new2',
        ticketSequence: 2,
        jti: 'hibernated-member-ticket2',
      }),
    );
    const live = lastServer();
    expect(live.closed).toBe(false);

    // Simulate a rolling upgrade from a build that persisted attachments but
    // did not yet have the participant high-water storage record.
    state.storage.data.delete('proSignalingParticipantHighWater');
    const rehydrated = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await rehydrated.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'hibernated-member',
        presenceIncarnationId: 'presence-incarnation-old1',
        ticketSequence: 1,
        jti: 'delayed-after-hibernate-01',
      }),
    );
    const stale = lastServer();

    expect(stale.closed).toBe(true);
    expect(sent(stale)[0]).toMatchObject({ message: 'PRO_SIGNALING_TICKET_STALE' });
    expect(live.closed).toBe(false);
    expect(await state.storage.get('proSignalingParticipantHighWater')).toMatchObject({
      entries: [
        expect.objectContaining({ participantId: 'hibernated-coordinator', ticketSequence: 1 }),
        expect.objectContaining({ participantId: 'hibernated-member', ticketSequence: 2 }),
      ],
    });
  });

  it('admits at most 100 equal PRO members', async () => {
    const diagnosticLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'coordinator-one',
        jti: 'coordinator-ticket-0001',
      }),
    );
    const coordinator = lastServer();

    for (let index = 0; index < 99; index++) {
      await room.fetch(
        await proWsRequest({
          role: 'member',
          participantId: `pro-member-${index}`,
          jti: `capacity-member-ticket-${String(index).padStart(4, '0')}`,
        }),
      );
      expect(lastServer().closed).toBe(false);
    }

    expect(diagnosticLog).not.toHaveBeenCalled();

    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'pro-member-over-limit',
        jti: 'capacity-member-ticket-over-limit',
      }),
    );
    const rejected = lastServer();

    expect(rejected.closeEvents.at(-1)?.reason).toBe('ROOM_MEMBER_LIMIT_REACHED');
    expect(sent(rejected)[0]).toMatchObject({ message: 'ROOM_MEMBER_LIMIT_REACHED' });
    expect(coordinator.closed).toBe(false);
    expect(diagnosticLog).toHaveBeenCalledTimes(1);
    expect(diagnosticLog).toHaveBeenCalledWith({
      diagnostic: 'pro_room',
      schema: 1,
      kind: 'event',
      scope: 'signaling',
      roomCode: '000001',
      roomGeneration: 0,
      versionId: null,
      observedAtMs: expect.any(Number),
      event: 'room_full',
      reason: 'signaling_connections',
      operation: null,
      socketCount: 100,
      ticketPresenceRevision: 1,
      status: null,
      retryAfterSeconds: null,
    });
    // No authoritative presence snapshot has arrived in this legacy-ticket
    // scenario. Missing authority metrics must remain absent, not become zero.
    // Exact keys above also exclude participant IDs, ticket JTIs and secrets.
    diagnosticLog.mockRestore();
  });

  it('rehydrates at most 100 equal PRO members', () => {
    const state = new FakeDurableObjectState();
    const coordinator = new FakeSocket();
    coordinator.serializeAttachment({
      v: 1,
      roomKind: 'pro',
      role: 'member',
      roomId: '000001',
      roomGeneration: 0,
      peerId: 'rehydrated-coordinator',
      participantId: 'rehydrated-coordinator',
      displayName: 'Peer 0',
      coordinatorEpoch: 1,
      presenceRevision: 1,
      ticketJti: 'rehydrated-coordinator-ticket',
      presenceIncarnationId: 'rehydrated-coordinator-presence',
      ticketSequence: 1,
      auth: 'ok',
    });
    const members = Array.from({ length: 100 }, (_, index) => {
      const member = new FakeSocket();
      member.serializeAttachment({
        v: 1,
        roomKind: 'pro',
        role: 'member',
        roomId: '000001',
        roomGeneration: 0,
        peerId: `rehydrated-member-${index}`,
        participantId: `rehydrated-member-${index}`,
        displayName: `Peer ${index + 1}`,
        coordinatorEpoch: 1,
        presenceRevision: 1,
        ticketJti: `rehydrated-member-ticket-${index}`,
        presenceIncarnationId: `rehydrated-member-presence-${index}`,
        ticketSequence: 1,
        auth: 'ok',
      });
      return member;
    });
    state.sockets.push(coordinator, ...members);

    new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });

    expect(members.slice(0, 99).every((member) => !member.closed)).toBe(true);
    expect(members[99]?.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'ROOM_MEMBER_LIMIT_REACHED',
    });
    expect(coordinator.closed).toBe(false);
  });

  it('rejects an older same-epoch member ticket after a newer ticket has connected', async () => {
    const now = Math.floor(Date.now() / 1000);
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    const oldRequest = await proWsRequest({
      role: 'member',
      participantId: 'same-coordinator',
      jti: 'older-coordinator-ticket',
      iat: now - 10,
      exp: now + 60,
    });
    await room.fetch(oldRequest);
    const first = lastServer();
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'same-coordinator',
        jti: 'newer-coordinator-ticket',
        ticketSequence: 2,
        iat: now - 5,
        exp: now + 60,
      }),
    );
    const newer = lastServer();
    expect(first.closeEvents.at(-1)?.reason).toBe('PRO_MEMBER_REPLACED');
    expect(newer.closed).toBe(false);

    await room.fetch(oldRequest);
    const replay = lastServer();
    expect(replay.closed).toBe(true);
    expect(sent(replay)[0]).toMatchObject({ message: 'PRO_SIGNALING_TICKET_REPLAYED' });
    expect(newer.closed).toBe(false);
  });

  it('closes coordinator-era PRO attachments during hibernation rehydration', () => {
    const state = new FakeDurableObjectState();
    const legacyCoordinator = new FakeSocket();
    legacyCoordinator.serializeAttachment({
      v: 1,
      roomKind: 'pro',
      role: 'host',
      roomId: '000001',
      roomGeneration: 0,
      peerId: '000001',
      participantId: 'legacy-coordinator',
      coordinatorEpoch: 1,
      ticketJti: 'legacy-coordinator-ticket',
      auth: 'ok',
    });
    state.sockets.push(legacyCoordinator);

    new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });

    expect(legacyCoordinator.closeEvents).toEqual([
      { code: 1012, reason: 'PRO_ROOM_PROTOCOL_UPGRADED' },
    ]);
  });

  it('closes an invisible-name PRO attachment during hibernation rehydration', () => {
    const state = new FakeDurableObjectState();
    const hiddenNameMember = new FakeSocket();
    hiddenNameMember.serializeAttachment({
      v: 1,
      roomKind: 'pro',
      role: 'member',
      roomId: '000001',
      roomGeneration: 0,
      peerId: 'hidden-name-member',
      participantId: 'hidden-name-member',
      displayName: '\u3164',
      coordinatorEpoch: 1,
      presenceRevision: 1,
      ticketJti: 'hidden-name-ticket-00001',
      presenceIncarnationId: 'hidden-name-presence-0001',
      ticketSequence: 1,
      auth: 'ok',
    });
    state.sockets.push(hiddenNameMember);

    new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });

    expect(hiddenNameMember.closeEvents).toEqual([
      { code: 1012, reason: 'PRO_ROOM_PROTOCOL_UPGRADED' },
    ]);
  });

  it('drops stale PRO attachments after hibernation before accepting the current epoch', async () => {
    const state = new FakeDurableObjectState();
    state.storage.data.set('proRoomMeta', {
      v: 2,
      kind: 'pro',
      roomId: '000001',
      roomGeneration: 0,
      coordinatorEpoch: 2,
    });
    const staleCoordinator = new FakeSocket();
    staleCoordinator.serializeAttachment({
      v: 1,
      roomKind: 'pro',
      role: 'member',
      roomId: '000001',
      roomGeneration: 0,
      peerId: 'old-coordinator',
      participantId: 'old-coordinator',
      displayName: 'Old peer 0',
      coordinatorEpoch: 1,
      presenceRevision: 1,
      ticketJti: 'old-coordinator-ticket01',
      presenceIncarnationId: 'old-coordinator-presence1',
      ticketSequence: 1,
      auth: 'ok',
    });
    const staleMember = new FakeSocket();
    staleMember.serializeAttachment({
      v: 1,
      roomKind: 'pro',
      role: 'member',
      roomId: '000001',
      roomGeneration: 0,
      peerId: 'old-member',
      participantId: 'old-member',
      displayName: 'Old peer 1',
      coordinatorEpoch: 1,
      presenceRevision: 1,
      ticketJti: 'old-member-ticket-0001',
      presenceIncarnationId: 'old-member-presence-0001',
      ticketSequence: 1,
      auth: 'ok',
    });
    state.sockets.push(staleCoordinator, staleMember);

    const room = new workerModule.MusixquareRoom(state, { PRO_SIGNALING_SECRET });
    await room.fetch(
      await proWsRequest({
        role: 'member',
        participantId: 'current-coordinator',
        coordinatorEpoch: 2,
        jti: 'current-coordinator-ticket',
      }),
    );
    const currentCoordinator = lastServer();

    expect(staleCoordinator.closeEvents.at(-1)?.reason).toBe('PRO_ROOM_EPOCH_STALE');
    expect(staleMember.closeEvents.at(-1)?.reason).toBe('PRO_ROOM_EPOCH_STALE');
    expect(currentCoordinator.closed).toBe(false);
    expect(currentCoordinator.deserializeAttachment()).toMatchObject({
      roomKind: 'pro',
      coordinatorEpoch: 2,
      participantId: 'current-coordinator',
    });
  });

  it('treats a retired query secret as inert until first-frame host auth arrives', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);

    await room.fetch(wsRequestWithLegacyHostSecret('123456', 'legacy-host', 'legacy-secret'));
    const host = lastServer();

    expect(host.accepted).toBe(true);
    expect(sent(host)).toEqual([]);
    expect(host.deserializeAttachment()).toMatchObject({
      role: 'host',
      peerId: 'legacy-host',
      auth: 'pending',
    });
    expect(await state.storage.get('roomMeta')).toBeUndefined();

    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'host-auth',
        secret: 'first-frame-secret',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );

    expect(sent(host)[0]).toMatchObject({ type: 'peer-open', peerId: '123456', roomId: '123456' });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'first-frame-secret',
      hostPeerId: 'legacy-host',
    });
  });

  it('keeps a current host pending until its first-frame secret is authenticated', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);

    await room.fetch(wsRequest('123456', 'host', 'host-frame'));
    const host = lastServer();

    expect(host.closed).toBe(false);
    expect(sent(host)).toEqual([]);
    expect(host.deserializeAttachment()).toMatchObject({
      role: 'host',
      peerId: 'host-frame',
      auth: 'pending',
      authDeadline: expect.any(Number),
    });
    expect(await state.storage.get('roomMeta')).toBeUndefined();

    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'host-auth',
        secret: 'frame-secret-a',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );

    expect(host.deserializeAttachment()).toMatchObject({
      role: 'host',
      peerId: 'host-frame',
      secret: 'frame-secret-a',
      auth: 'ok',
    });
    expect(sent(host)[0]).toMatchObject({ type: 'peer-open', roomId: '123456' });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'frame-secret-a',
      hostPeerId: 'host-frame',
    });
  });

  it('closes a pending host whose first frame is not a valid host-auth message', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);

    await room.fetch(wsRequest('123456', 'host', 'invalid-frame-host'));
    const host = lastServer();
    await room.webSocketMessage(host, JSON.stringify({ type: 'signal', to: 'guest-1' }));

    expect(host.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'HOST_AUTH_FIRST_FRAME_INVALID',
    });
    expect(await state.storage.get('roomMeta')).toBeUndefined();
  });

  it('refuses a host-auth without its desired PIN and mutation ID as an invalid first frame', async () => {
    // Apps before 8.4.17 could send a host-auth without these fields; every
    // App at or above the build floor sends both. No room, fence or admission.
    const base = { type: 'host-auth', secret: 'pinless-secret' };
    const frames: Array<Record<string, unknown>> = [
      base,
      { ...base, appBuild: 787 },
      { ...base, desiredRoomPassword: '' },
      { ...base, pinMutationId: TEST_PIN_MUTATION_ID },
      { ...base, desiredRoomPassword: '12345678', appBuild: 787 },
    ];
    for (const frame of frames) {
      const label = JSON.stringify(frame);
      expect(signalingProtocol.validateIncomingMessage(frame, 'host-pending'), label).toBe(
        'ignore',
      );
      const state = new FakeDurableObjectState();
      const room = new workerModule.MusixquareRoom(state, {
        MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      });
      await room.fetch(wsRequest('123456', 'host', 'pinless-host'));
      const host = lastServer();
      await room.webSocketMessage(host, JSON.stringify(frame));

      expect(host.closeEvents, label).toEqual([
        { code: 1008, reason: 'HOST_AUTH_FIRST_FRAME_INVALID' },
      ]);
      expect(
        sent(host).some((message) => message.type === 'peer-open'),
        label,
      ).toBe(false);
      expect(await state.storage.get('roomMeta'), label).toBeUndefined();
      expect(
        (room as unknown as { standardRoomPinMutationFence: string | null })
          .standardRoomPinMutationFence,
        label,
      ).toBeNull();
      const guest = await joinGuest(room, 'guest-after-pinless-host');
      expect(guest.closeEvents.at(-1)?.reason, label).toBe('HOST_NOT_AVAILABLE');
    }
    expect(
      signalingProtocol.validateIncomingMessage(
        {
          ...base,
          desiredRoomPassword: '',
          pinMutationId: TEST_PIN_MUTATION_ID,
          appBuild: 787,
        },
        'host-pending',
      ),
    ).toBe('valid');
  });

  it('never evicts the live host when a pending replacement proves the wrong secret', async () => {
    const { room, host } = await createHostRoom();

    await room.fetch(wsRequest('123456', 'host', 'attacker-host'));
    const attacker = lastServer();
    expect(host.closed).toBe(false);

    await room.webSocketMessage(
      attacker,
      JSON.stringify({
        type: 'host-auth',
        secret: 'wrong-secret',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );

    expect(attacker.closeEvents.at(-1)?.reason).toBe('ROOM_ALREADY_ACTIVE');
    expect(host.closed).toBe(false);
    const guest = await joinGuest(room, 'guest-after-attack');
    expect(guest.closed).toBe(false);
  });

  it('keeps the live host and metadata authoritative when replacement persistence fails', async () => {
    const { room, state, host } = await createHostRoom();
    const originalPut = state.storage.put.bind(state.storage);
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'roomMeta') throw new Error('room metadata unavailable');
      await originalPut(key, value);
    });
    await room.fetch(wsRequest('123456', 'host', 'retrying-host'));
    const candidate = lastServer();

    await expect(
      room.webSocketMessage(
        candidate,
        JSON.stringify({
          type: 'host-auth',
          secret: 'secret-a',
          desiredRoomPassword: '',
          pinMutationId: TEST_PIN_MUTATION_ID,
        }),
      ),
    ).rejects.toThrow('room metadata unavailable');

    expect(host.closed).toBe(false);
    expect(candidate.closed).toBe(true);
    expect(sent(candidate)).toContainEqual(
      expect.objectContaining({
        type: 'room-password-result',
        mutationId: TEST_PIN_MUTATION_ID,
        applied: false,
        errorType: 'ROOM_PASSWORD_STORAGE_UNAVAILABLE',
      }),
    );
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'secret-a',
      hostPeerId: 'host-1',
    });

    state.storage.put = originalPut;
    const replacement = await authenticateHost(room, 'replacement-host', 'secret-a');
    expect(host.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
    expect(replacement.closed).toBe(false);
  });

  it('promotes a replacement host attachment only after peer-open is sent', async () => {
    const { room, host } = await createHostRoom();
    await room.fetch(wsRequest('123456', 'host', 'attachment-order-host'));
    const candidate = lastServer();
    let attachmentDuringPeerOpen: unknown = null;
    vi.spyOn(candidate, 'send').mockImplementation((data) => {
      if ((JSON.parse(data) as { type?: unknown }).type === 'peer-open') {
        attachmentDuringPeerOpen = candidate.deserializeAttachment();
      }
      candidate.sent.push(data);
    });

    await room.webSocketMessage(
      candidate,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );

    expect(attachmentDuringPeerOpen).toMatchObject({
      role: 'host',
      peerId: 'attachment-order-host',
      auth: 'pending',
      authStarted: true,
    });
    expect(candidate.deserializeAttachment()).toMatchObject({
      role: 'host',
      peerId: 'attachment-order-host',
      auth: 'ok',
    });
    expect(host.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
  });

  it('restores the prior PIN fence when replacement identity persistence fails', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    const originalPut = state.storage.put.bind(state.storage);
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'standardRoomAccountMembers') {
        throw new Error('member directory unavailable');
      }
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'host', 'identity-replacement'));
    const candidate = lastServer();
    await expect(
      room.webSocketMessage(
        candidate,
        JSON.stringify({
          type: 'host-auth',
          secret: 'secret-a',
          desiredRoomPassword: '',
          pinMutationId: TEST_PIN_MUTATION_ID,
          accountAssertion: await standardAccountAssertion({
            peerId: 'identity-replacement',
            role: 'host',
          }),
        }),
      ),
    ).rejects.toThrow('member directory unavailable');

    expect(candidate.closed).toBe(true);
    expect(host.closed).toBe(false);
    const guest = await joinGuest(room, 'guest-after-identity-write-failure');
    expect(guest.closed).toBe(false);
  });

  it('restores the live host when a replacement socket closes during persistence', async () => {
    const { room, state, host } = await createHostRoom();
    const originalPut = state.storage.put.bind(state.storage);
    let releaseReplacementWrite!: () => void;
    let markReplacementWriteEntered!: () => void;
    const replacementWriteEntered = new Promise<void>((resolve) => {
      markReplacementWriteEntered = resolve;
    });
    const replacementWriteGate = new Promise<void>((resolve) => {
      releaseReplacementWrite = resolve;
    });
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'roomMeta' && (value as Partial<RoomMeta>)?.hostPeerId === 'closed-replacement') {
        markReplacementWriteEntered();
        await replacementWriteGate;
      }
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'host', 'closed-replacement'));
    const replacement = lastServer();
    const authenticate = room.webSocketMessage(
      replacement,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
    await replacementWriteEntered;
    replacement.close(1000, 'client disconnected');
    releaseReplacementWrite();
    await authenticate;

    expect(host.closed).toBe(false);
    expect(replacement.closeEvents.at(-1)?.reason).toBe('HOST_AUTH_SOCKET_CLOSED');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'secret-a',
      hostPeerId: 'host-1',
      hostReleaseAt: 0,
    });
  });

  it('replaces the live host only after a first-frame reconnect proves ownership', async () => {
    const { room, host } = await createHostRoom();

    await room.fetch(wsRequest('123456', 'host', 'host-frame-reconnect'));
    const reconnect = lastServer();
    expect(host.closed).toBe(false);

    await room.webSocketMessage(
      reconnect,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );

    expect(host.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
    expect(reconnect.closed).toBe(false);
    expect(sent(reconnect)[0]).toMatchObject({ type: 'peer-open', roomId: '123456' });
  });

  it('serializes a stale host close behind an authenticated replacement write', async () => {
    const { room, state, host } = await createHostRoom();
    const originalPut = state.storage.put.bind(state.storage);
    let releaseReplacementWrite!: () => void;
    let markReplacementWriteEntered!: () => void;
    const replacementWriteEntered = new Promise<void>((resolve) => {
      markReplacementWriteEntered = resolve;
    });
    const replacementWriteGate = new Promise<void>((resolve) => {
      releaseReplacementWrite = resolve;
    });
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'roomMeta' && (value as Partial<RoomMeta>)?.hostPeerId === 'replacement-host') {
        markReplacementWriteEntered();
        await replacementWriteGate;
      }
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'host', 'replacement-host'));
    const replacement = lastServer();
    const authenticate = room.webSocketMessage(
      replacement,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
    await replacementWriteEntered;
    const staleClose = room.webSocketClose(host);

    releaseReplacementWrite();
    await Promise.all([authenticate, staleClose]);

    expect(replacement.closed).toBe(false);
    expect(host.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'secret-a',
      hostPeerId: 'replacement-host',
      hostReleaseAt: 0,
    });
  });

  it('relays nothing more from a host that the same device replaced', async () => {
    const { room, host: predecessor } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-in-room');
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    expect(predecessor.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
    guest.sent.length = 0;

    const answer = (sdp: string) =>
      JSON.stringify({
        type: 'signal-answer',
        to: 'guest-in-room',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'answer', sdp },
      });
    await room.webSocketMessage(predecessor, answer('from-the-replaced-host'));
    expect(sent(guest)).toEqual([]);
    await room.webSocketMessage(host, answer('from-the-host'));
    expect(sent(guest)).toEqual([
      expect.objectContaining({ sdp: { type: 'answer', sdp: 'from-the-host' } }),
    ]);

    // The late end of the old connection keeps the room of the same peer.
    await room.webSocketClose(predecessor);
    expect(sent(await joinGuest(room, 'later-guest'))[0]).toMatchObject({ type: 'peer-open' });
  });

  it('does not enqueue duplicate host-auth frames while persistence is in flight', async () => {
    const { room, state } = await createHostRoom();
    const originalPut = state.storage.put.bind(state.storage);
    let releaseReplacementWrite!: () => void;
    let markReplacementWriteEntered!: () => void;
    const replacementWriteEntered = new Promise<void>((resolve) => {
      markReplacementWriteEntered = resolve;
    });
    const replacementWriteGate = new Promise<void>((resolve) => {
      releaseReplacementWrite = resolve;
    });
    let replacementWriteCount = 0;
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (
        key === 'roomMeta' &&
        (value as Partial<RoomMeta>)?.hostPeerId === 'single-attempt-host'
      ) {
        replacementWriteCount += 1;
        markReplacementWriteEntered();
        await replacementWriteGate;
      }
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'host', 'single-attempt-host'));
    const candidate = lastServer();
    const frame = JSON.stringify({
      type: 'host-auth',
      secret: 'secret-a',
      desiredRoomPassword: '',
      pinMutationId: TEST_PIN_MUTATION_ID,
    });
    const firstAttempt = room.webSocketMessage(candidate, frame);
    await replacementWriteEntered;
    await room.webSocketMessage(candidate, frame);

    expect(replacementWriteCount).toBe(1);
    releaseReplacementWrite();
    await firstAttempt;
    expect(sent(candidate)).toContainEqual(
      expect.objectContaining({
        type: 'peer-open',
        peerId: '123456',
        roomId: '123456',
      }),
    );
  });

  it('serializes simultaneous first-frame host claims so only one secret owns the room', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);
    await room.fetch(wsRequest('123456', 'host', 'first-host'));
    const first = lastServer();
    await room.fetch(wsRequest('123456', 'host', 'second-host'));
    const second = lastServer();

    await Promise.all([
      room.webSocketMessage(
        first,
        JSON.stringify({
          type: 'host-auth',
          secret: 'first-secret',
          desiredRoomPassword: '',
          pinMutationId: TEST_PIN_MUTATION_ID,
        }),
      ),
      room.webSocketMessage(
        second,
        JSON.stringify({
          type: 'host-auth',
          secret: 'second-secret',
          desiredRoomPassword: '',
          pinMutationId: TEST_PIN_MUTATION_ID,
        }),
      ),
    ]);

    expect([first, second].filter((socket) => !socket.closed)).toHaveLength(1);
    expect([first, second].filter((socket) => sent(socket)[0]?.type === 'peer-open')).toHaveLength(
      1,
    );
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'first-secret',
      hostPeerId: 'first-host',
    });
  });

  it('bounds silent host candidates without touching an authenticated host', async () => {
    const { room, host } = await createHostRoom();
    const pending: FakeSocket[] = [];
    for (let index = 0; index < 5; index++) {
      await room.fetch(wsRequest('123456', 'host', `pending-host-${index}`));
      pending.push(lastServer());
    }

    expect(pending[0]?.closeEvents.at(-1)?.reason).toBe('HOST_AUTH_CANDIDATE_REPLACED');
    expect(pending.slice(1).every((socket) => !socket.closed)).toBe(true);
    expect(host.closed).toBe(false);
  });

  it('rejects overflow instead of rotating host candidates that already sent auth', async () => {
    const { room, host } = await createHostRoom();
    const authenticating: FakeSocket[] = [];
    for (let index = 0; index < 4; index++) {
      await room.fetch(wsRequest('123456', 'host', `auth-started-host-${index}`));
      const candidate = lastServer();
      candidate.serializeAttachment({
        ...(candidate.deserializeAttachment() as Record<string, unknown>),
        authStarted: true,
      });
      authenticating.push(candidate);
    }

    await room.fetch(wsRequest('123456', 'host', 'overflow-host'));
    const overflow = lastServer();

    expect(authenticating.every((socket) => !socket.closed)).toBe(true);
    expect(overflow.closeEvents.at(-1)?.reason).toBe('HOST_PENDING_LIMIT_REACHED');
    expect(host.closed).toBe(false);
  });

  it('refuses a guest that takes the room code, the id the host is known by', async () => {
    const { room, host } = await createHostRoom();
    const response = await room.fetch(wsRequest('123456', 'guest', '123456'));

    expect(response.status).toBe(400);
    expect(sent(host).some((message) => message.type === 'peer-joined')).toBe(false);
  });

  it('accepts a guest with an active host', async () => {
    const { room, state } = await createHostRoom();

    const guest = await joinGuest(room, 'guest-1');

    expect(guest.deserializeAttachment()).toMatchObject({
      v: 1,
      role: 'guest',
      roomId: '123456',
      peerId: 'guest-1',
      auth: 'ok',
      guestMessageTokens: 119,
      guestMessageUpdatedAt: expect.any(Number),
    });
    expect(sent(guest)[0]).toEqual({ type: 'peer-open', peerId: 'guest-1', roomId: '123456' });
    const bindings = await state.storage.get('guestReconnectBindings');
    expect(bindings).toMatchObject({
      v: 1,
      entries: [
        {
          peerId: 'guest-1',
          secretHash: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
          updatedAt: expect.any(Number),
        },
      ],
    });
    expect(JSON.stringify(bindings)).not.toContain(DEFAULT_RECONNECT_SECRET);
  });

  it('projects one verified member across account devices and strips spoofed identity metadata', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const first = await joinGuest(room, 'minsu-phone', {
      reconnectSecret: 'a'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'minsu-phone',
        role: 'guest',
      }),
    });
    const second = await joinGuest(room, 'minsu-laptop', {
      reconnectSecret: 'b'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'minsu-laptop',
        role: 'guest',
      }),
    });

    const firstIdentity = first.deserializeAttachment() as Record<string, unknown>;
    const secondIdentity = second.deserializeAttachment() as Record<string, unknown>;
    expect(firstIdentity.memberId).toMatch(/^member_[A-Za-z0-9_-]{22}$/);
    expect(secondIdentity).toMatchObject({
      memberId: firstIdentity.memberId,
      memberDisplayNumber: firstIdentity.memberDisplayNumber,
      memberNickname: 'Minsu',
    });

    await room.webSocketMessage(
      first,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'offer-sdp' },
        metadata: { label: 'data' },
        memberIdentity: {
          memberId: 'member_spoofedxxxxxxxxxxxxxx',
          memberDisplayNumber: 99,
          nickname: 'Spoofed',
          isAuthenticated: true,
        },
        accountSubject: 'sub_spoofedxxxxxxxxxxxxxxxx',
      }),
    );
    expect(sent(host).at(-1)).toEqual({
      type: 'signal-offer',
      from: 'minsu-phone',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'offer', sdp: 'offer-sdp' },
      metadata: { label: 'data' },
      memberIdentity: {
        memberId: firstIdentity.memberId,
        memberDisplayNumber: firstIdentity.memberDisplayNumber,
        nickname: 'Minsu',
        isAuthenticated: true,
      },
    });
  });

  it.each(['refresh', 'delete'] as const)(
    'relays the current guest identity after an offer waits across identity %s',
    async (action) => {
      let now = Date.now();
      const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
      let delayMaintenance = false;
      let releaseMaintenance!: () => void;
      let markMaintenanceEntered!: () => void;
      const maintenanceEntered = new Promise<void>((resolve) => {
        markMaintenanceEntered = resolve;
      });
      const maintenanceGate = new Promise<void>((resolve) => {
        releaseMaintenance = resolve;
      });
      const binding = {
        getByName: vi.fn(() => ({
          fetch: async (request: Request) => {
            if (request.method === 'HEAD') return new originalResponse(null, { status: 404 });
            if (delayMaintenance) {
              markMaintenanceEntered();
              await maintenanceGate;
            }
            return originalResponse.json({
              serviceStatus: { enabled: false, revision: 0, updatedAt: null, activatedAt: null },
            });
          },
        })),
      };
      let signSpy: ReturnType<typeof vi.spyOn> | undefined;
      let releaseVerification: (() => void) | undefined;
      try {
        const state = new FakeDurableObjectState();
        const room = new workerModule.MusixquareRoom(state, {
          MUSIXQUARE_SERVICE_CONTROL: binding,
          MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
        });
        const host = await authenticateHost(room, 'host-1', 'room-secret-one');
        const guest = await joinGuest(room, 'refresh-during-offer', {
          reconnectSecret: 'w'.repeat(43),
          accountAssertion: await standardAccountAssertion({
            peerId: 'refresh-during-offer',
            role: 'guest',
            nickname: 'Before Refresh',
          }),
        });
        const mutation =
          action === 'refresh'
            ? {
                type: 'account-identity-refresh',
                accountAssertion: await standardAccountAssertion({
                  peerId: 'refresh-during-offer',
                  role: 'guest',
                  nickname: 'After Refresh',
                }),
              }
            : {
                type: 'account-identity-delete',
                deletionAssertion: await standardAccountDeletionAssertion({
                  peerId: 'refresh-during-offer',
                  role: 'guest',
                }),
              };
        const offerFrame = JSON.stringify({
          type: 'signal-offer',
          to: 'host',
          negotiationId: NEGOTIATION_ID,
          sdp: { type: 'offer', sdp: 'offer-across-identity-refresh' },
        });
        await room.webSocketMessage(guest, offerFrame);
        expect(sent(host).at(-1)).toMatchObject({
          type: 'signal-offer',
          memberIdentity: { nickname: 'Before Refresh' },
        });
        const originalSign = crypto.subtle.sign.bind(crypto.subtle);
        let markVerificationEntered!: () => void;
        const verificationEntered = new Promise<void>((resolve) => {
          markVerificationEntered = resolve;
        });
        const verificationGate = new Promise<void>((resolve) => {
          releaseVerification = resolve;
        });
        signSpy = vi.spyOn(crypto.subtle, 'sign').mockImplementationOnce(async (...args) => {
          const signature = await originalSign(...args);
          markVerificationEntered();
          await verificationGate;
          return signature;
        });
        // Refresh enters on the same binding's still-live one-second cache.
        // The offer arrives during native verification, before a storage write
        // could close the Durable Object input gate, and starts the next read.
        now += 999;
        const refresh = room.webSocketMessage(guest, JSON.stringify(mutation));
        await verificationEntered;
        now += 2;
        delayMaintenance = true;
        host.sent.length = 0;
        const offer = room.webSocketMessage(guest, offerFrame);
        await maintenanceEntered;
        releaseVerification?.();
        await refresh;
        if (action === 'refresh') {
          expect(guest.deserializeAttachment()).toMatchObject({ memberNickname: 'After Refresh' });
        } else {
          expect(guest.deserializeAttachment()).not.toHaveProperty('memberId');
        }
        expect(sent(host)).toContainEqual(
          expect.objectContaining({
            type: 'account-member-updated',
            memberIdentity:
              action === 'refresh' ? expect.objectContaining({ nickname: 'After Refresh' }) : null,
          }),
        );
        releaseMaintenance();
        await offer;
        expect(sent(host).at(-1)).toMatchObject({ type: 'signal-offer' });
        if (action === 'refresh') {
          expect(sent(host).at(-1)).toMatchObject({
            memberIdentity: { nickname: 'After Refresh' },
          });
        } else {
          expect(sent(host).at(-1)).not.toHaveProperty('memberIdentity');
        }
      } finally {
        releaseVerification?.();
        releaseMaintenance();
        signSpy?.mockRestore();
        nowSpy.mockRestore();
      }
    },
  );

  it('keeps a newer identity clear authoritative after an older refresh storage write is delayed', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const guest = await joinGuest(room, 'refresh-then-clear', {
      reconnectSecret: 'u'.repeat(43),
    });
    const assertion = await standardAccountAssertion({
      peerId: 'refresh-then-clear',
      role: 'guest',
    });

    const originalPut = state.storage.put.bind(state.storage);
    let releaseRefreshWrite!: () => void;
    let markRefreshWriteEntered!: () => void;
    const refreshWriteEntered = new Promise<void>((resolve) => {
      markRefreshWriteEntered = resolve;
    });
    const refreshWriteGate = new Promise<void>((resolve) => {
      releaseRefreshWrite = resolve;
    });
    let delayed = false;
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      const entries = (value as { entries?: unknown[] } | null)?.entries;
      if (key === 'standardRoomAccountMembers' && entries?.length === 1 && !delayed) {
        delayed = true;
        markRefreshWriteEntered();
        await refreshWriteGate;
      }
      await originalPut(key, value);
    });

    const refresh = room.webSocketMessage(
      guest,
      JSON.stringify({ type: 'account-identity-refresh', accountAssertion: assertion }),
    );
    await refreshWriteEntered;
    const clear = room.webSocketMessage(guest, JSON.stringify({ type: 'account-identity-clear' }));

    host.sent.length = 0;
    const ordinarySignal = room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'ordinary-frame-during-identity-refresh' },
      }),
    );
    const ordinarySignalWasNotBlocked = await Promise.race([
      ordinarySignal.then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), 50)),
    ]);

    releaseRefreshWrite();
    await Promise.all([refresh, clear, ordinarySignal]);

    expect(ordinarySignalWasNotBlocked).toBe(true);
    expect(sent(host)).toContainEqual({
      type: 'signal-offer',
      from: 'refresh-then-clear',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'offer', sdp: 'ordinary-frame-during-identity-refresh' },
    });
    expect(guest.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(sent(guest).at(-1)).toEqual({
      type: 'account-identity',
      memberIdentity: null,
      clearReason: 'explicit',
    });
  });

  it('keeps a newer valid deletion authoritative after an older refresh write is delayed', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const guest = await joinGuest(room, 'refresh-then-delete', {
      reconnectSecret: 'v'.repeat(43),
    });
    const [assertion, deletionAssertion] = await Promise.all([
      standardAccountAssertion({ peerId: 'refresh-then-delete', role: 'guest' }),
      standardAccountDeletionAssertion({ peerId: 'refresh-then-delete', role: 'guest' }),
    ]);

    const originalPut = state.storage.put.bind(state.storage);
    let releaseRefreshWrite!: () => void;
    let markRefreshWriteEntered!: () => void;
    const refreshWriteEntered = new Promise<void>((resolve) => {
      markRefreshWriteEntered = resolve;
    });
    const refreshWriteGate = new Promise<void>((resolve) => {
      releaseRefreshWrite = resolve;
    });
    let delayed = false;
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      const entries = (value as { entries?: unknown[] } | null)?.entries;
      if (key === 'standardRoomAccountMembers' && entries?.length === 1 && !delayed) {
        delayed = true;
        markRefreshWriteEntered();
        await refreshWriteGate;
      }
      await originalPut(key, value);
    });

    const refresh = room.webSocketMessage(
      guest,
      JSON.stringify({ type: 'account-identity-refresh', accountAssertion: assertion }),
    );
    await refreshWriteEntered;
    const deletion = room.webSocketMessage(
      guest,
      JSON.stringify({ type: 'account-identity-delete', deletionAssertion }),
    );

    releaseRefreshWrite();
    await Promise.all([refresh, deletion]);

    expect(guest.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(await state.storage.get('standardRoomAccountMembers')).toEqual({ v: 1, entries: [] });
    expect(sent(guest).at(-1)).toEqual({
      type: 'account-identity',
      memberIdentity: null,
      clearReason: 'deleted',
    });
    expect(sent(host)).toContainEqual(expect.objectContaining({ type: 'account-member-deleted' }));
  });

  it('preserves receive order when a clear maintenance read is slower than a newer refresh', async () => {
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    };
    const room = new workerModule.MusixquareRoom(state, env);
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const guest = await joinGuest(room, 'clear-then-refresh', {
      reconnectSecret: 'y'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'clear-then-refresh',
        role: 'guest',
        nickname: 'Before Clear',
      }),
    });
    const refreshed = await standardAccountAssertion({
      peerId: 'clear-then-refresh',
      role: 'guest',
      nickname: 'After Clear',
    });

    const delayedMaintenance = gatedInactiveMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = delayedMaintenance.binding;

    const clear = room.webSocketMessage(guest, JSON.stringify({ type: 'account-identity-clear' }));
    await delayedMaintenance.entered;
    env.MUSIXQUARE_SERVICE_CONTROL = maintenanceBinding(false);
    const refresh = room.webSocketMessage(
      guest,
      JSON.stringify({ type: 'account-identity-refresh', accountAssertion: refreshed }),
    );

    host.sent.length = 0;
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'not-blocked-by-maintenance-read' },
      }),
    );
    expect(sent(host).at(-1)).toMatchObject({
      type: 'signal-offer',
      sdp: { type: 'offer', sdp: 'not-blocked-by-maintenance-read' },
    });

    delayedMaintenance.release();
    await Promise.all([clear, refresh]);

    expect(guest.deserializeAttachment()).toMatchObject({
      memberNickname: 'After Clear',
    });
    expect(sent(guest).at(-1)).toMatchObject({
      type: 'account-identity',
      memberIdentity: { nickname: 'After Clear' },
    });
  });

  it.each([
    { label: 'message count', count: 64, padding: '' },
    { label: 'retained frame bytes', count: 4, padding: 'x'.repeat(32 * 1024) },
  ])(
    'bounds Standard ordered ingress by $label before a slow dependency settles',
    async ({ count, padding }) => {
      const state = new FakeDurableObjectState();
      const env: Record<string, unknown> = {};
      const room = new workerModule.MusixquareRoom(state, env);
      await authenticateHost(room, 'host-1', 'room-secret-one');
      const guest = await joinGuest(room, 'backlogged-guest');
      const otherGuest = await joinGuest(room, 'unaffected-guest');
      const maintenance = gatedInactiveMaintenanceBinding();
      env.MUSIXQUARE_SERVICE_CONTROL = maintenance.binding;
      const pending = [
        room.webSocketMessage(guest, JSON.stringify({ type: 'account-identity-clear' })),
      ];
      await maintenance.entered;
      try {
        for (let index = 0; index < count; index++) {
          pending.push(
            room.webSocketMessage(
              guest,
              JSON.stringify({ type: 'account-identity-clear', ...(padding ? { padding } : {}) }),
            ),
          );
        }
        expect(guest.closed).toBe(true);
        expect(guest.closeEvents).toHaveLength(1);
        expect(guest.closeEvents[0]).toMatchObject({ code: 1008 });
        expect(otherGuest.closed).toBe(false);
      } finally {
        maintenance.release();
        await Promise.all(pending);
        await state.flushWaitUntil();
      }
      for (let index = 0; index < 40; index++) {
        await room.webSocketMessage(otherGuest, JSON.stringify({ type: 'account-identity-clear' }));
      }
      expect(otherGuest.closed).toBe(false);
      expect(sent(otherGuest).at(-1)).toMatchObject({
        type: 'account-identity',
        clearReason: 'explicit',
      });
    },
  );

  it('serializes a pre-minted admission identity ahead of a newer account deletion', async () => {
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    };
    const room = new workerModule.MusixquareRoom(state, env);
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const first = await joinGuest(room, 'delete-before-admission-finishes', {
      reconnectSecret: '1'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'delete-before-admission-finishes',
        role: 'guest',
      }),
    });
    const admissionAssertion = await standardAccountAssertion({
      peerId: 'preminted-admission',
      role: 'guest',
    });
    const deletionAssertion = await standardAccountDeletionAssertion({
      peerId: 'delete-before-admission-finishes',
      role: 'guest',
    });

    await room.fetch(wsRequest('123456', 'guest', 'preminted-admission'));
    const pending = lastServer();
    const delayedMaintenance = gatedInactiveMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = delayedMaintenance.binding;

    const admission = room.webSocketMessage(
      pending,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: '2'.repeat(43),
        accountAssertion: admissionAssertion,
      }),
    );
    await delayedMaintenance.entered;
    env.MUSIXQUARE_SERVICE_CONTROL = maintenanceBinding(false);
    const deletion = room.webSocketMessage(
      first,
      JSON.stringify({ type: 'account-identity-delete', deletionAssertion }),
    );

    delayedMaintenance.release();
    await Promise.all([admission, deletion]);

    expect(first.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(pending.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(await state.storage.get('standardRoomAccountMembers')).toEqual({ v: 1, entries: [] });
    expect(sent(host)).toContainEqual(expect.objectContaining({ type: 'account-member-deleted' }));
  });

  it('clears an expired identity before relaying the next guest frame', async () => {
    vi.useFakeTimers();
    const startedAt = new Date('2026-08-09T00:00:00.000Z').getTime();
    vi.setSystemTime(startedAt);
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const guest = await joinGuest(room, 'lease-bound-guest', {
      reconnectSecret: 'q'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'lease-bound-guest',
        role: 'guest',
      }),
    });
    expect(guest.deserializeAttachment()).toHaveProperty('identityExpiresAt', startedAt + 60_000);
    expect(state.storage.alarmTime).toBe(startedAt + 60_000);

    host.sent.length = 0;
    vi.setSystemTime(startedAt + 60_000);
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'expired-identity-offer' },
        metadata: { label: 'data' },
      }),
    );

    expect(guest.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(sent(guest)).toContainEqual({
      type: 'account-identity',
      memberIdentity: null,
      clearReason: 'expired',
    });
    expect(sent(host)).toContainEqual({
      type: 'account-member-updated',
      peerId: 'lease-bound-guest',
      memberIdentity: null,
      clearReason: 'expired',
    });
    expect(sent(host).at(-1)).toEqual({
      type: 'signal-offer',
      from: 'lease-bound-guest',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'offer', sdp: 'expired-identity-offer' },
      metadata: { label: 'data' },
    });
  });

  it('re-arms a missing identity alarm on wake and clears an already-expired attachment', async () => {
    vi.useFakeTimers();
    const startedAt = new Date('2026-08-09T00:00:00.000Z').getTime();
    vi.setSystemTime(startedAt);
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const guest = await joinGuest(room, 'rehydrated-identity-guest', {
      reconnectSecret: 'w'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'rehydrated-identity-guest',
        role: 'guest',
      }),
    });
    const identityExpiresAt = startedAt + 60_000;
    expect(state.storage.alarmTime).toBe(identityExpiresAt);

    state.storage.alarmTime = null;
    vi.setSystemTime(startedAt + 10_000);
    new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    await state.flushWaitUntil();
    expect(state.storage.alarmTime).toBe(identityExpiresAt);

    host.sent.length = 0;
    guest.sent.length = 0;
    state.storage.alarmTime = null;
    vi.setSystemTime(identityExpiresAt);
    new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    await state.flushWaitUntil();

    expect(guest.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(sent(guest)).toContainEqual({
      type: 'account-identity',
      memberIdentity: null,
      clearReason: 'expired',
    });
    expect(sent(host)).toContainEqual({
      type: 'account-member-updated',
      peerId: 'rehydrated-identity-guest',
      memberIdentity: null,
      clearReason: 'expired',
    });
    expect(state.storage.alarmTime).toBeNull();
  });

  it('deletes only the caller-bound account identity and clears every live device for it', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const first = await joinGuest(room, 'delete-phone', {
      reconnectSecret: 'g'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'delete-phone',
        role: 'guest',
      }),
    });
    const second = await joinGuest(room, 'delete-laptop', {
      reconnectSecret: 'h'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'delete-laptop',
        role: 'guest',
      }),
    });

    await room.webSocketMessage(
      first,
      JSON.stringify({
        type: 'account-identity-delete',
        memberId: 'member_zyxwvutsrqponmlkjihgfe',
      }),
    );
    expect(first.deserializeAttachment()).toHaveProperty('memberId');

    await room.webSocketMessage(
      first,
      JSON.stringify({
        type: 'account-identity-delete',
        deletionAssertion: await standardAccountAssertion({
          peerId: 'delete-phone',
          role: 'guest',
        }),
      }),
    );
    expect(first.deserializeAttachment()).toHaveProperty('memberId');

    await room.webSocketMessage(
      first,
      JSON.stringify({
        type: 'account-identity-delete',
        deletionAssertion: await standardAccountDeletionAssertion({
          peerId: 'delete-phone',
          role: 'guest',
        }),
      }),
    );

    expect(first.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(second.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(await state.storage.get('standardRoomAccountMembers')).toEqual({ v: 1, entries: [] });
    const deletionFrames = sent(host).filter(
      (frame) => frame.type === 'account-member-updated' && frame.clearReason === 'deleted',
    );
    expect(deletionFrames).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ peerId: 'delete-phone', memberIdentity: null }),
        expect.objectContaining({ peerId: 'delete-laptop', memberIdentity: null }),
      ]),
    );
  });

  it('deletes every account device after all signaling identity leases expire', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const first = await joinGuest(room, 'expired-delete-phone', {
      reconnectSecret: 'i'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'expired-delete-phone',
        role: 'guest',
      }),
    });
    const second = await joinGuest(room, 'expired-delete-laptop', {
      reconnectSecret: 'j'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'expired-delete-laptop',
        role: 'guest',
      }),
    });
    const memberId = (first.deserializeAttachment() as Record<string, unknown>).memberId;
    expect(memberId).toMatch(/^member_[A-Za-z0-9_-]{22}$/);

    vi.advanceTimersByTime(61_001);
    await room.alarm();
    expect(first.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(second.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(await state.storage.get('standardRoomAccountMembers')).toMatchObject({
      entries: [expect.objectContaining({ memberId })],
    });
    host.sent.length = 0;

    const deletionProof = await standardAccountDeletionAssertion({
      peerId: 'expired-delete-phone',
      role: 'guest',
    });
    await room.webSocketMessage(
      first,
      JSON.stringify({
        type: 'account-identity-delete',
        deletionAssertion: deletionProof,
      }),
    );

    expect(await state.storage.get('standardRoomAccountMembers')).toEqual({ v: 1, entries: [] });
    expect(sent(host)).toContainEqual({
      type: 'account-member-deleted',
      memberId,
    });
  });

  it('cannot replay another account device proof to delete its room identity', async () => {
    const otherAccountId = 'acct_zyxwvutsrqponmlkjihgfe';
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const first = await joinGuest(room, 'account-a-device', {
      reconnectSecret: 'k'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'account-a-device',
        role: 'guest',
      }),
    });
    const second = await joinGuest(room, 'account-b-device', {
      reconnectSecret: 'l'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'account-b-device',
        role: 'guest',
        accountId: otherAccountId,
        nickname: 'Jisu',
      }),
    });
    const firstMemberId = (first.deserializeAttachment() as Record<string, unknown>).memberId;
    const secondMemberId = (second.deserializeAttachment() as Record<string, unknown>).memberId;
    host.sent.length = 0;

    const otherDeviceProof = await standardAccountDeletionAssertion({
      peerId: 'account-b-device',
      role: 'guest',
      accountId: otherAccountId,
    });
    await room.webSocketMessage(
      first,
      JSON.stringify({
        type: 'account-identity-delete',
        deletionAssertion: otherDeviceProof,
      }),
    );

    expect(first.deserializeAttachment()).toHaveProperty('memberId', firstMemberId);
    expect(second.deserializeAttachment()).toHaveProperty('memberId', secondMemberId);
    expect(await state.storage.get('standardRoomAccountMembers')).toMatchObject({
      entries: expect.arrayContaining([
        expect.objectContaining({ memberId: firstMemberId }),
        expect.objectContaining({ memberId: secondMemberId }),
      ]),
    });
    expect(sent(host)).not.toContainEqual(
      expect.objectContaining({ type: 'account-member-deleted' }),
    );
  });

  it('does not accept the legacy shared assertion secret for a standard-room identity', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_AUTH_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    await authenticateHost(room, 'host-1', 'room-secret-one');
    const guest = await joinGuest(room, 'legacy-secret-guest', {
      reconnectSecret: 'z'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'legacy-secret-guest',
        role: 'guest',
      }),
    });

    expect(guest.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(sent(guest)[0]).not.toHaveProperty('memberIdentity');
  });

  it('keeps equal nicknames separate and propagates only signed profile refreshes', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const minsu = await joinGuest(room, 'account-a-device', {
      reconnectSecret: 'c'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'account-a-device',
        role: 'guest',
        nickname: 'Same Name',
      }),
    });
    const other = await joinGuest(room, 'account-b-device', {
      reconnectSecret: 'd'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'account-b-device',
        role: 'guest',
        nickname: 'Same Name',
        accountId: 'acct_zyxwvutsrqponmlkjihgfe',
      }),
    });
    expect((minsu.deserializeAttachment() as Record<string, unknown>).memberId).not.toBe(
      (other.deserializeAttachment() as Record<string, unknown>).memberId,
    );

    const refreshed = await standardAccountAssertion({
      peerId: 'account-a-device',
      role: 'guest',
      nickname: 'New Name',
    });
    await room.webSocketMessage(
      minsu,
      JSON.stringify({ type: 'account-identity-refresh', accountAssertion: refreshed }),
    );
    expect(sent(minsu).at(-1)).toMatchObject({
      type: 'account-identity',
      memberIdentity: { nickname: 'New Name' },
    });
    expect(sent(host).at(-1)).toMatchObject({
      type: 'account-member-updated',
      peerId: 'account-a-device',
      memberIdentity: { nickname: 'New Name' },
    });
    expect((other.deserializeAttachment() as Record<string, unknown>).memberNickname).toBe(
      'Same Name',
    );
  });

  it('tells a returning host about every identity that changed while it was away', async () => {
    const env = { MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET };
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, env);
    const host = await authenticateHost(room, 'host-1', 'room-secret-one');
    const accounts = {
      'signs-out': 'acct_aaaaaaaaaaaaaaaaaaaaaa',
      renames: 'acct_bbbbbbbbbbbbbbbbbbbbbb',
      deletes: 'acct_cccccccccccccccccccccc',
    };
    const guests = new Map<string, FakeSocket>();
    for (const [peerId, accountId] of Object.entries(accounts)) {
      guests.set(
        peerId,
        await joinGuest(room, peerId, {
          reconnectSecret: 'k'.repeat(43),
          accountAssertion: await standardAccountAssertion({
            peerId,
            role: 'guest',
            accountId,
            nickname: 'Before',
          }),
        }),
      );
    }
    // Its sign-in can still be on its way, so nobody may call it signed out.
    await joinGuest(room, 'just-connected', { reconnectSecret: 'l'.repeat(43) });

    await room.webSocketClose(host);
    await room.webSocketMessage(
      guests.get('signs-out')!,
      JSON.stringify({ type: 'account-identity-clear' }),
    );
    await room.webSocketMessage(
      guests.get('renames')!,
      JSON.stringify({
        type: 'account-identity-refresh',
        accountAssertion: await standardAccountAssertion({
          peerId: 'renames',
          role: 'guest',
          accountId: accounts.renames,
          nickname: 'After',
        }),
      }),
    );
    await room.webSocketMessage(
      guests.get('deletes')!,
      JSON.stringify({
        type: 'account-identity-delete',
        deletionAssertion: await standardAccountDeletionAssertion({
          peerId: 'deletes',
          role: 'guest',
          accountId: accounts.deletes,
        }),
      }),
    );

    // The room can hibernate while its host is away.
    const awake = new workerModule.MusixquareRoom(state, env);
    const returned = await authenticateHost(awake, 'host-1', 'room-secret-one');
    const updates = sent(returned).filter((frame) => frame.type === 'account-member-updated');
    expect(updates).toHaveLength(3);
    expect(updates).toEqual(
      expect.arrayContaining([
        {
          type: 'account-member-updated',
          peerId: 'signs-out',
          memberIdentity: null,
          clearReason: 'explicit',
        },
        expect.objectContaining({
          peerId: 'renames',
          memberIdentity: expect.objectContaining({ nickname: 'After' }),
        }),
        {
          type: 'account-member-updated',
          peerId: 'deletes',
          memberIdentity: null,
          clearReason: 'deleted',
        },
      ]),
    );
    expect(sent(returned)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('does not reuse a remembered member number for a different account after departure', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    await authenticateHost(room, 'host-1', 'room-secret-one');
    const first = await joinGuest(room, 'departing-account', {
      reconnectSecret: 'e'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'departing-account',
        role: 'guest',
      }),
    });
    const firstNumber = (first.deserializeAttachment() as Record<string, unknown>)
      .memberDisplayNumber;
    await room.webSocketClose(first);

    const second = await joinGuest(room, 'new-account', {
      reconnectSecret: 'f'.repeat(43),
      accountAssertion: await standardAccountAssertion({
        peerId: 'new-account',
        role: 'guest',
        accountId: 'acct_zyxwvutsrqponmlkjihgfe',
      }),
    });
    const secondNumber = (second.deserializeAttachment() as Record<string, unknown>)
      .memberDisplayNumber;

    expect(firstNumber).toBe(1);
    expect(secondNumber).toBe(2);
  });

  it('reclaims only departed labels after account churn without losing returning member identity', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    const host = await authenticateHost(
      room,
      'host-1',
      'room-secret-one',
      await standardAccountAssertion({ peerId: 'host-1', role: 'host' }),
    );
    const pinnedAccountId = 'acct_zzzzzzzzzzzzzzzzzzzzzz';
    const pinnedDevices: FakeSocket[] = [];
    for (let index = 0; index < 2; index++) {
      const peerId = `pinned-${index}`;
      pinnedDevices.push(
        await joinGuest(room, peerId, {
          accountAssertion: await standardAccountAssertion({
            peerId,
            role: 'guest',
            accountId: pinnedAccountId,
          }),
        }),
      );
    }
    const pinnedIdentity = sent(pinnedDevices[0]!)[0]?.memberIdentity;
    expect(pinnedIdentity).toMatchObject({ memberDisplayNumber: 1 });
    let originalMemberId: unknown;
    for (let index = 0; index < 130; index++) {
      const peerId = `historical-${index}`;
      const guest = await joinGuest(room, peerId, {
        accountAssertion: await standardAccountAssertion({
          peerId,
          role: 'guest',
          accountId: `acct_${String(index).padStart(22, '0')}`,
        }),
      });
      const identity = sent(guest).find((frame) => frame.type === 'peer-open')?.memberIdentity as
        Record<string, unknown> | undefined;
      expect(identity).toMatchObject({ isAuthenticated: true });
      expect(identity?.memberDisplayNumber).not.toBe(1);
      if (index === 0) originalMemberId = identity?.memberId;
      guest.close();
      await room.webSocketClose(guest);
    }
    const stored = (await state.storage.get('standardRoomAccountMembers')) as {
      entries: Array<{ memberId: string; memberDisplayNumber: number }>;
    };
    expect(stored.entries).toHaveLength(100);
    expect(stored.entries.some((entry) => entry.memberId === originalMemberId)).toBe(false);
    const returning = await joinGuest(room, 'returning-account', {
      accountAssertion: await standardAccountAssertion({
        peerId: 'returning-account',
        role: 'guest',
        accountId: `acct_${'0'.repeat(22)}`,
      }),
    });
    expect(sent(returning)[0]?.memberIdentity).toMatchObject({
      isAuthenticated: true,
      memberId: originalMemberId,
    });
    for (const pinned of pinnedDevices) {
      expect(pinned.deserializeAttachment()).toMatchObject({ memberDisplayNumber: 1 });
      expect(sent(pinned)[0]?.memberIdentity).toEqual(pinnedIdentity);
    }
    expect(sent(host)).not.toContainEqual(
      expect.objectContaining({ type: 'account-member-deleted' }),
    );
  });

  it('allows a live guest to change accounts when all historical label slots are occupied', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    await authenticateHost(
      room,
      'host-1',
      'room-secret-one',
      await standardAccountAssertion({ peerId: 'host-1', role: 'host' }),
    );
    let firstGuest: FakeSocket | undefined;
    for (let index = 0; index < 99; index++) {
      const peerId = `live-${index}`;
      const guest = await joinGuest(room, peerId, {
        accountAssertion: await standardAccountAssertion({
          peerId,
          role: 'guest',
          accountId: `acct_${String(index).padStart(22, '0')}`,
        }),
      });
      if (index === 0) firstGuest = guest;
      expect(sent(guest)[0]).toHaveProperty('memberIdentity.isAuthenticated', true);
    }
    const previous = (firstGuest!.deserializeAttachment() as Record<string, unknown>).memberId;
    await room.webSocketMessage(
      firstGuest!,
      JSON.stringify({
        type: 'account-identity-refresh',
        accountAssertion: await standardAccountAssertion({
          peerId: 'live-0',
          role: 'guest',
          accountId: 'acct_zzzzzzzzzzzzzzzzzzzzzz',
        }),
      }),
    );
    expect(sent(firstGuest!).at(-1)).toMatchObject({
      type: 'account-identity',
      memberIdentity: { isAuthenticated: true, memberDisplayNumber: 1 },
    });
    expect((firstGuest!.deserializeAttachment() as Record<string, unknown>).memberId).not.toBe(
      previous,
    );
    const stored = (await state.storage.get('standardRoomAccountMembers')) as {
      entries: unknown[];
    };
    expect(stored.entries).toHaveLength(100);
  });

  it('protects a live predecessor label when a reconnect closes during directory commit', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    await authenticateHost(
      room,
      'host-1',
      'room-secret-one',
      await standardAccountAssertion({ peerId: 'host-1', role: 'host' }),
    );
    const guests: FakeSocket[] = [];
    for (let index = 0; index < 99; index++) {
      const peerId = `live-${index}`;
      guests.push(
        await joinGuest(room, peerId, {
          accountAssertion: await standardAccountAssertion({
            peerId,
            role: 'guest',
            accountId: `acct_${String(index).padStart(22, '0')}`,
          }),
        }),
      );
    }
    expect(guests[0]!.deserializeAttachment()).toMatchObject({ memberDisplayNumber: 1 });
    // All labels remain occupied in history, but only the final guest has left.
    guests[98]!.close();
    await room.webSocketClose(guests[98]!);
    const failedAccountId = 'acct_zzzzzzzzzzzzzzzzzzzzzz';
    await room.fetch(wsRequest('123456', 'guest', 'live-0'));
    const candidate = lastServer();
    const originalPut = state.storage.put.bind(state.storage);
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      await originalPut(key, value);
      if (key === 'standardRoomAccountMembers') candidate.close();
    });
    await room.webSocketMessage(
      candidate,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
        accountAssertion: await standardAccountAssertion({
          peerId: 'live-0',
          role: 'guest',
          accountId: failedAccountId,
        }),
      }),
    );
    state.storage.put = originalPut;
    expect(guests[0]!.closed).toBe(false);
    expect(sent(candidate).some((frame) => frame.type === 'peer-open')).toBe(false);

    const other = await joinGuest(room, 'other-device', {
      accountAssertion: await standardAccountAssertion({
        peerId: 'other-device',
        role: 'guest',
        accountId: failedAccountId,
      }),
    });
    const predecessor = guests[0]!.deserializeAttachment() as Record<string, unknown>;
    const newcomer = other.deserializeAttachment() as Record<string, unknown>;
    expect(newcomer.auth).toBe('ok');
    expect(newcomer.memberId).not.toBe(predecessor.memberId);
    expect(newcomer.memberDisplayNumber).not.toBe(predecessor.memberDisplayNumber);
    expect(newcomer.memberDisplayNumber).toBe(99);
  });

  it('anchors account display numbers to the first physical join slot while every device consumes a slot', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });
    await authenticateHost(room, 'host-1', 'room-secret-one');

    const minsuAccount = 'acct_abcdefghijklmnopqrstuv';
    const jisuAccount = 'acct_zyxwvutsrqponmlkjihgfe';
    const minsuSockets: FakeSocket[] = [];
    for (let index = 0; index < 3; index += 1) {
      const peerId = `minsu-device-${index}`;
      minsuSockets.push(
        await joinGuest(room, peerId, {
          reconnectSecret: String(index + 1).repeat(43),
          accountAssertion: await standardAccountAssertion({
            peerId,
            role: 'guest',
            accountId: minsuAccount,
            nickname: 'Minsu',
          }),
        }),
      );
    }
    const jisuSockets: FakeSocket[] = [];
    for (let index = 0; index < 2; index += 1) {
      const peerId = `jisu-device-${index}`;
      jisuSockets.push(
        await joinGuest(room, peerId, {
          reconnectSecret: String(index + 4).repeat(43),
          accountAssertion: await standardAccountAssertion({
            peerId,
            role: 'guest',
            accountId: jisuAccount,
            nickname: 'Jisu',
          }),
        }),
      );
    }
    const anonymous = await joinGuest(room, 'anonymous-peer', {
      reconnectSecret: '6'.repeat(43),
    });

    expect(
      minsuSockets.map(
        (socket) => (socket.deserializeAttachment() as Record<string, unknown>).memberDisplayNumber,
      ),
    ).toEqual([1, 1, 1]);
    expect(
      jisuSockets.map(
        (socket) => (socket.deserializeAttachment() as Record<string, unknown>).memberDisplayNumber,
      ),
    ).toEqual([4, 4]);
    expect(anonymous.deserializeAttachment()).not.toHaveProperty('memberDisplayNumber');
    expect(await state.storage.get('standardRoomAccountMembers')).toMatchObject({
      entries: expect.arrayContaining([
        expect.objectContaining({ memberDisplayNumber: 1 }),
        expect.objectContaining({ memberDisplayNumber: 4 }),
      ]),
    });
  });

  it('expires signed identity leases and atomically rotates reused room-code generations', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z'));
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });

    await room.fetch(wsRequest('123456', 'host', 'host-first'));
    const firstHost = lastServer();
    await room.webSocketMessage(
      firstHost,
      JSON.stringify({
        type: 'host-auth',
        secret: 'first-room-secret',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
        accountAssertion: await standardAccountAssertion({
          peerId: 'host-first',
          role: 'host',
        }),
      }),
    );
    const firstMemberId = (firstHost.deserializeAttachment() as Record<string, unknown>).memberId;
    expect(firstMemberId).toMatch(/^member_[A-Za-z0-9_-]{22}$/);

    vi.advanceTimersByTime(61_001);
    await room.alarm();
    expect(firstHost.deserializeAttachment()).not.toHaveProperty('memberId');
    expect(sent(firstHost).at(-1)).toEqual({
      type: 'account-identity',
      memberIdentity: null,
      clearReason: 'expired',
    });

    await room.webSocketClose(firstHost);
    vi.advanceTimersByTime(121_001);
    await room.alarm();
    expect(await state.storage.get('roomMeta')).toEqual({
      v: 2,
      roomSecret: null,
      roomPassword: '',
      roomPasswordVerifier: null,
      hostPeerId: null,
      hostReleaseAt: 0,
    });
    expect(await state.storage.get('standardRoomAccountMembers')).toEqual({ v: 1, entries: [] });
    expect(await state.storage.get('guestReconnectBindings')).toEqual({ v: 1, entries: [] });
    expect(state.storage.transactionCalls).toBeGreaterThan(0);

    await room.fetch(wsRequest('123456', 'host', 'host-second'));
    const secondHost = lastServer();
    await room.webSocketMessage(
      secondHost,
      JSON.stringify({
        type: 'host-auth',
        secret: 'second-room-secret',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
        accountAssertion: await standardAccountAssertion({
          peerId: 'host-second',
          role: 'host',
        }),
      }),
    );
    const secondMemberId = (secondHost.deserializeAttachment() as Record<string, unknown>).memberId;
    expect(secondMemberId).toMatch(/^member_[A-Za-z0-9_-]{22}$/);
    expect(secondMemberId).not.toBe(firstMemberId);
  });

  it('closes a pending guest whose first frame is not a valid guest-auth message', async () => {
    const { room } = await createHostRoom();
    await room.fetch(wsRequest('123456', 'guest', 'invalid-frame-guest'));
    const guest = lastServer();

    await room.webSocketMessage(guest, JSON.stringify({ type: 'signal-offer', to: 'host' }));

    expect(guest.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'GUEST_AUTH_FIRST_FRAME_INVALID',
    });
    expect(sent(guest)).not.toContainEqual(expect.objectContaining({ type: 'peer-open' }));
  });

  it('does not let a later valid guest auth overtake an invalid first frame in maintenance', async () => {
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {};
    const room = new workerModule.MusixquareRoom(state, env);
    await authenticateHost(room, 'host-1', 'secret-a');
    await room.fetch(wsRequest('123456', 'guest', 'invalid-first-maintenance-guest'));
    const guest = lastServer();

    const delayedMaintenance = gatedInactiveMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = delayedMaintenance.binding;

    const invalidFirst = room.webSocketMessage(
      guest,
      JSON.stringify({ type: 'signal-offer', to: 'host' }),
    );
    await delayedMaintenance.entered;
    env.MUSIXQUARE_SERVICE_CONTROL = maintenanceBinding(false);
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: '3'.repeat(43),
      }),
    );

    expect(sent(guest)).not.toContainEqual(expect.objectContaining({ type: 'peer-open' }));
    delayedMaintenance.release();
    await invalidFirst;

    expect(guest.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'GUEST_AUTH_FIRST_FRAME_INVALID',
    });
    expect(sent(guest)).not.toContainEqual(expect.objectContaining({ type: 'peer-open' }));
  });

  it('includes only the deployed Worker version in the host, guest and PRO member peer-open', async () => {
    // Old-version removal train 3 (survey OV-F08): no liveness, assertion or
    // PIN membership marker. The release smokes and diagnostics keep reading
    // workerVersionId.
    const env = { CF_VERSION_METADATA: { id: 'worker-version-123' } };
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), env);
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    const guest = await joinGuest(room, 'guest-1');
    const proRoom = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {
      ...env,
      PRO_SIGNALING_SECRET,
    });
    const member = await joinProMember(proRoom, { participantId: 'version-member' });

    expect([sent(host)[0], sent(guest)[0], sent(member)[0]]).toEqual([
      {
        type: 'peer-open',
        peerId: '123456',
        roomId: '123456',
        workerVersionId: 'worker-version-123',
        roomPasswordMutationId: TEST_PIN_MUTATION_ID,
        roomPasswordApplied: true,
      },
      {
        type: 'peer-open',
        peerId: 'guest-1',
        roomId: '123456',
        workerVersionId: 'worker-version-123',
      },
      {
        type: 'peer-open',
        peerId: 'version-member',
        roomId: '000001',
        roomGeneration: 0,
        workerVersionId: 'worker-version-123',
      },
    ]);
  });

  it('keeps peer-open compatible when Worker version metadata is unavailable', async () => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');

    expect(sent(host)[0]).not.toHaveProperty('workerVersionId');
    expect(sent(guest)[0]).not.toHaveProperty('workerVersionId');
    expect(sent(host)[0]).not.toHaveProperty('signalingLivenessVersion');
    expect(sent(guest)[0]).not.toHaveProperty('signalingLivenessVersion');
  });

  it('records aggregate room and guest metrics when a D1 binding exists', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);

    await authenticateHost(room, 'host-1', 'secret-a');
    await joinGuest(room, 'guest-1');
    await state.flushWaitUntil();

    expect(metrics.events).toEqual([
      { bucketMinute: Math.floor(Date.now() / 60000), event: 'room_opened' },
      { bucketMinute: Math.floor(Date.now() / 60000), event: 'guest_joined' },
    ]);
  });

  it('records a pre-claimed room and its guest as status probe events, never as counted ones', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);

    expect(await claimStatusProbe(room)).toEqual({ status: 200, body: { ok: true } });
    expect(await state.storage.get('status-probe-claim')).toEqual({
      v: 1,
      until: Date.now() + 120_000,
    });
    const host = await authenticateHost(room, 'probe-host', 'probe-secret');
    const guest = await joinGuest(room, 'probe-guest');
    await state.flushWaitUntil();

    expect(sent(host)[0]).toMatchObject({ type: 'peer-open', roomId: '123456' });
    expect(sent(guest)[0]).toEqual({ type: 'peer-open', peerId: 'probe-guest', roomId: '123456' });
    expect(metrics.events).toEqual([
      { bucketMinute: Math.floor(Date.now() / 60000), event: 'status_probe_room_opened' },
      { bucketMinute: Math.floor(Date.now() / 60000), event: 'status_probe_guest_joined' },
    ]);
    // The claim is single-use; the flag belongs to this room epoch.
    expect(await state.storage.get('status-probe-claim')).toBeUndefined();
    expect(await state.storage.get('status-probe-room')).toEqual({
      v: 1,
      until: Date.now() + 30 * 60_000,
    });
  });

  it.each([
    ['without a claim', 'none'],
    ['after its claim expired', 'expired-claim'],
    ['with a claim of an unknown shape', 'unknown-claim'],
    ['with a probe flag left by a host accept that never opened its room', 'leftover-flag'],
  ] as const)('counts a room and its guest as usual %s', async (_label, setup) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    if (setup === 'expired-claim') {
      expect((await claimStatusProbe(room)).status).toBe(200);
      vi.advanceTimersByTime(120_000);
    } else if (setup === 'unknown-claim') {
      await state.storage.put('status-probe-claim', { v: 2, until: Date.now() + 120_000 });
    } else if (setup === 'leftover-flag') {
      // A host accept consumes the claim before its room is committed, so a
      // rolled-back accept can leave the flag behind without a room.
      await state.storage.put('status-probe-room', { v: 1, until: Date.now() + 30 * 60_000 });
    }

    await authenticateHost(room, 'host-1', 'secret-a');
    await joinGuest(room, 'guest-1');
    await state.flushWaitUntil();

    expect(metrics.events.map(({ event }) => event)).toEqual(['room_opened', 'guest_joined']);
    expect(await state.storage.get('status-probe-claim')).toBeUndefined();
    expect(await state.storage.get('status-probe-room')).toBeUndefined();
  });

  it('refuses a status probe claim while a host is pending, live or in its reclaim grace', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    const roomActive = { status: 409, body: { error: 'ROOM_ACTIVE' } };

    await room.fetch(wsRequest('123456', 'host', 'pending-host'));
    const pendingHost = lastServer();
    expect(await claimStatusProbe(room)).toEqual(roomActive);
    pendingHost.close();
    await room.webSocketClose(pendingHost);

    const host = await authenticateHost(room, 'host-1', 'secret-a');
    expect(await claimStatusProbe(room)).toEqual(roomActive);
    host.close();
    await room.webSocketClose(host);
    expect(await claimStatusProbe(room)).toEqual(roomActive);
    expect(await state.storage.get('status-probe-claim')).toBeUndefined();

    // Once the reclaim grace has passed, the claim ends the old epoch first.
    vi.advanceTimersByTime(120_000);
    expect(await claimStatusProbe(room)).toEqual({ status: 200, body: { ok: true } });
    await state.flushWaitUntil();
    expect(await state.storage.get('roomMeta')).toMatchObject({ roomSecret: null });
    expect(metrics.events.map(({ event }) => event)).toEqual([
      'room_opened',
      'standard_room_expired',
    ]);
  });

  it('refuses a status probe claim for another room code or a quarantined room', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);
    expect(await claimStatusProbe(room)).toEqual({ status: 200, body: { ok: true } });
    const claimed = await state.storage.get('status-probe-claim');

    expect(await claimStatusProbe(room, { v: 1, roomId: '654321' })).toEqual({
      status: 409,
      body: { error: 'ROOM_STATE_INVALID' },
    });
    expect(await state.storage.get('status-probe-claim')).toEqual(claimed);

    const quarantinedState = new FakeDurableObjectState();
    await quarantinedState.storage.put('roomMeta', {
      v: 2,
      roomSecret: 'secret-corrupt',
      roomPassword: '',
      roomPasswordVerifier: null,
      hostPeerId: null,
      hostReleaseAt: 0,
      ambiguousFutureField: true,
    });
    const quarantined = new workerModule.MusixquareRoom(quarantinedState);
    expect(await claimStatusProbe(quarantined)).toEqual({
      status: 409,
      body: { error: 'ROOM_STATE_INVALID' },
    });
    expect(await quarantinedState.storage.get('status-probe-claim')).toBeUndefined();
  });

  it.each([
    ['a missing room code', { v: 1 }, 'application/json'],
    ['an unknown version', { v: 2, roomId: '123456' }, 'application/json'],
    ['an extra key', { v: 1, roomId: '123456', role: 'host' }, 'application/json'],
    ['a PRO namespace code', { v: 1, roomId: '012345' }, 'application/json'],
    ['a short code', { v: 1, roomId: '12345' }, 'application/json'],
    ['a numeric code', { v: 1, roomId: 123456 }, 'application/json'],
    ['malformed JSON', '{"v":1,"roomId":', 'application/json'],
    ['a non-JSON body type', { v: 1, roomId: '123456' }, 'text/plain'],
  ] as const)('rejects a status probe claim with %s', async (_label, body, contentType) => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);

    expect(await claimStatusProbe(room, body, { contentType })).toEqual({
      status: 400,
      body: { error: 'INVALID_REQUEST' },
    });
    expect([...state.storage.data.keys()]).toEqual([]);
    // A rejected body never binds the object to a room code.
    expect((await claimStatusProbe(room, { v: 1, roomId: '654321' })).status).toBe(200);
  });

  it('serves the status probe claim only as a query-free POST and closes it in maintenance', async () => {
    const env: Record<string, unknown> = {};
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, env);
    const notFound = { status: 404, body: { error: 'NOT_FOUND' } };

    expect(await claimStatusProbe(room, undefined, { method: 'GET' })).toEqual(notFound);
    expect(
      await claimStatusProbe(room, undefined, { url: `${STATUS_PROBE_CLAIM_URL}?roomId=123456` }),
    ).toEqual(notFound);

    env.MUSIXQUARE_SERVICE_CONTROL = maintenanceBinding();
    const maintenance = await claimStatusProbe(room);
    expect(maintenance.status).toBe(503);
    expect(maintenance.body).toMatchObject({ error: 'SERVICE_MAINTENANCE', maintenance: true });
    expect([...state.storage.data.keys()]).toEqual([]);

    // An unreadable control plane also fails closed, with its own error, so
    // the App can tell a control outage from maintenance.
    env.MUSIXQUARE_SERVICE_CONTROL = {
      getByName: vi.fn(() => ({
        fetch: vi.fn(async () => {
          throw new Error('service control unavailable');
        }),
      })),
    };
    const controlOutage = await claimStatusProbe(room);
    expect(controlOutage.status).toBe(503);
    expect(controlOutage.body).toMatchObject({
      error: 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE',
      maintenance: true,
    });
    expect([...state.storage.data.keys()]).toEqual([]);
  });

  it.each(['signal.example.test', 'signal-alt.musixquare.com'])(
    'keeps the status probe claim off the public signaling host %s',
    async (host) => {
      const routed = workerEnv();
      const response = await workerModule.default.fetch(
        statusProbeClaimRequest(undefined, {
          url: `https://${host}/internal/status-probe/v1/claim`,
        }),
        routed.env,
      );

      expect(response.status).toBe(404);
      expect(routed.idFromName).not.toHaveBeenCalled();
      expect(routed.roomFetch).not.toHaveBeenCalled();
    },
  );

  it.each(['grace alarm', 'last guest close'] as const)(
    'skips the expiry of a status probe room at its %s and counts the next real room',
    async (reset) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
      const metrics = createMetricsEnv();
      const state = new FakeDurableObjectState();
      const room = new workerModule.MusixquareRoom(state, metrics.env);
      expect((await claimStatusProbe(room)).status).toBe(200);
      const host = await authenticateHost(room, 'probe-host', 'probe-secret');
      const guest = await joinGuest(room, 'probe-guest');

      host.close();
      await room.webSocketClose(host);
      vi.advanceTimersByTime(120_000);
      if (reset === 'grace alarm') {
        await room.alarm();
      } else {
        guest.close();
        await room.webSocketClose(guest);
      }
      await state.flushWaitUntil();

      expect(await state.storage.get('roomMeta')).toMatchObject({ roomSecret: null });
      expect(await state.storage.get('status-probe-room')).toBeUndefined();
      expect(metrics.events.map(({ event }) => event)).toEqual([
        'status_probe_room_opened',
        'status_probe_guest_joined',
      ]);

      metrics.events.length = 0;
      await authenticateHost(room, 'real-host', 'real-secret');
      await joinGuest(room, 'real-guest');
      await state.flushWaitUntil();
      expect(metrics.events.map(({ event }) => event)).toEqual(['room_opened', 'guest_joined']);
    },
  );

  it('clears the status probe flag with its epoch on storage without transactions', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    // The epoch reset's compatibility fallback for a storage without transactions.
    Object.defineProperty(state.storage, 'transaction', { value: undefined });
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    expect((await claimStatusProbe(room)).status).toBe(200);
    const host = await authenticateHost(room, 'probe-host', 'probe-secret');

    host.close();
    await room.webSocketClose(host);
    vi.advanceTimersByTime(120_000);
    await room.alarm();
    await state.flushWaitUntil();

    expect(state.storage.transactionCalls).toBe(0);
    expect(await state.storage.get('roomMeta')).toMatchObject({ roomSecret: null });
    expect(await state.storage.get('status-probe-room')).toBeUndefined();
    expect(metrics.events.map(({ event }) => event)).toEqual(['status_probe_room_opened']);
  });

  it('records a host reconnect in a status probe room as host_reconnected', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    expect((await claimStatusProbe(room)).status).toBe(200);
    const host = await authenticateHost(room, 'probe-host', 'probe-secret');
    host.close();
    await room.webSocketClose(host);

    const reconnected = await authenticateHost(room, 'probe-host-again', 'probe-secret');
    await joinGuest(room, 'probe-guest');
    await state.flushWaitUntil();

    expect(sent(reconnected)[0]).toMatchObject({ type: 'peer-open', roomId: '123456' });
    expect(metrics.events.map(({ event }) => event)).toEqual([
      'status_probe_room_opened',
      'host_reconnected',
      'status_probe_guest_joined',
    ]);
  });

  it('keeps a status probe room uncounted after Durable Object hibernation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    expect((await claimStatusProbe(room)).status).toBe(200);
    const host = await authenticateHost(room, 'probe-host', 'probe-secret');
    await state.flushWaitUntil();

    const rehydrated = new workerModule.MusixquareRoom(state, metrics.env);
    const guest = await joinGuest(rehydrated, 'probe-guest-after-wake');
    await state.flushWaitUntil();

    expect(sent(guest)[0]).toMatchObject({ type: 'peer-open', peerId: 'probe-guest-after-wake' });
    expect(metrics.events.map(({ event }) => event)).toEqual([
      'status_probe_room_opened',
      'status_probe_guest_joined',
    ]);

    // The grace alarm of a later wake also reads the flag from storage.
    host.close();
    await rehydrated.webSocketClose(host);
    vi.advanceTimersByTime(120_000);
    const expiring = new workerModule.MusixquareRoom(state, metrics.env);
    await expiring.alarm();
    await state.flushWaitUntil();

    expect(guest.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'ROOM_EXPIRED' });
    expect(await state.storage.get('roomMeta')).toMatchObject({ roomSecret: null });
    expect(await state.storage.get('status-probe-room')).toBeUndefined();
    expect(metrics.events.map(({ event }) => event)).toEqual([
      'status_probe_room_opened',
      'status_probe_guest_joined',
    ]);
  });

  it('does not delay peer-open while a D1 metric write is pending', async () => {
    let finishMetric!: () => void;
    const pendingMetric = new Promise<void>((resolve) => {
      finishMetric = resolve;
    });
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MUSIXQUARE_ADMIN_DB: {
        prepare: vi.fn(() => ({
          bind: vi.fn(() => ({
            run: vi.fn(() => pendingMetric),
          })),
        })),
      },
    });

    const host = await authenticateHost(room, 'host-1', 'secret-a');
    const guest = await joinGuest(room, 'guest-1');

    expect(sent(host)[0]).toMatchObject({
      type: 'peer-open',
      peerId: '123456',
      roomId: '123456',
    });
    expect(sent(guest)[0]).toEqual({ type: 'peer-open', peerId: 'guest-1', roomId: '123456' });
    expect(state.waitUntilTasks.length).toBeGreaterThan(0);

    finishMetric();
    await state.flushWaitUntil();
  });

  it('keeps the host-missing total and classifies reclaim grace before pending authentication', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    host.close();
    await room.webSocketClose(host);
    await room.fetch(wsRequest('123456', 'host', 'pending-reclaim-host'));
    await state.flushWaitUntil();
    metrics.events.length = 0;
    metrics.env.MUSIXQUARE_ADMIN_DB.prepare.mockClear();

    const guest = await joinGuest(room, 'guest-during-reclaim');
    await state.flushWaitUntil();

    // The room is held for its host, so the guest hears that it may be back.
    expect(guest.closeEvents.at(-1)?.reason).toBe('HOST_AWAY');
    expect(metrics.events).toEqual([
      { bucketMinute: Math.floor(Date.now() / 60000), event: 'guest_host_unavailable' },
      {
        bucketMinute: Math.floor(Date.now() / 60000),
        event: 'guest_host_unavailable_reclaim_grace',
      },
    ]);
    // One D1 statement writes the total and detail together.
    expect(metrics.env.MUSIXQUARE_ADMIN_DB.prepare).toHaveBeenCalledTimes(1);
  });

  it('tells a guest whose host drops during its sign-in that the host is away', async () => {
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), {});
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    await room.fetch(wsRequest('123456', 'guest', 'guest-signing-in'));
    const guest = lastServer();
    host.close();
    await room.webSocketClose(host);

    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    expect(guest.closeEvents.at(-1)?.reason).toBe('HOST_AWAY');
  });

  it('distinguishes live pending host authentication from no active host without inferring an ended room', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);

    await joinGuest(room, 'guest-before-host');
    await room.fetch(wsRequest('123456', 'host', 'pending-host'));
    await joinGuest(room, 'guest-during-host-auth');
    vi.advanceTimersByTime(10_001);
    // An unswept but expired pending socket is not current authentication.
    await joinGuest(room, 'guest-after-auth-timeout');
    await state.flushWaitUntil();

    expect(metrics.events.map(({ event }) => event)).toEqual([
      'guest_host_unavailable',
      'guest_host_unavailable_no_active_host',
      'guest_host_unavailable',
      'guest_host_unavailable_host_auth_pending',
      'guest_host_unavailable',
      'guest_host_unavailable_no_active_host',
    ]);
  });

  it('records one completed room expiry and leaves subsequent missing-host joins unclassified by intent', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    const guest = await joinGuest(room, 'guest-1');
    await state.flushWaitUntil();
    metrics.events.length = 0;
    host.close();
    await room.webSocketClose(host);

    vi.advanceTimersByTime(120_000);
    await room.alarm();
    await room.alarm();
    await joinGuest(room, 'guest-after-expiry');
    await state.flushWaitUntil();

    expect(guest.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'ROOM_EXPIRED' });
    expect(await state.storage.get('roomMeta')).toMatchObject({ roomSecret: null });
    expect(metrics.events.map(({ event }) => event)).toEqual([
      'standard_room_expired',
      'guest_host_unavailable',
      'guest_host_unavailable_no_active_host',
    ]);
  });

  it('counts expiry once when the last guest closes before the overdue grace alarm runs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const metrics = createMetricsEnv();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, metrics.env);
    const host = await authenticateHost(room, 'host-1', 'secret-a');
    const guest = await joinGuest(room, 'guest-1');
    await state.flushWaitUntil();
    metrics.events.length = 0;
    host.close();
    await room.webSocketClose(host);

    vi.advanceTimersByTime(120_000);
    guest.close();
    await room.webSocketClose(guest);
    await state.flushWaitUntil();

    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: null,
      hostReleaseAt: 0,
    });
    expect(metrics.events.map(({ event }) => event)).toEqual(['standard_room_expired']);

    await room.webSocketClose(guest);
    await room.alarm();
    await state.flushWaitUntil();
    expect(metrics.events.map(({ event }) => event)).toEqual(['standard_room_expired']);
  });

  it('preserves guest-to-host and host-to-guest signaling wire shapes', async () => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');

    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'offer-sdp' },
        metadata: { label: 'data' },
      }),
    );
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'signal-answer',
        to: 'guest-1',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'answer', sdp: 'answer-sdp' },
      }),
    );
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'media-offer',
        to: 'guest-1',
        negotiationId: NEGOTIATION_ID,
        callId: 'call-1',
        sdp: { type: 'offer', sdp: 'media-sdp' },
      }),
    );

    expect(sent(host).at(-1)).toEqual({
      type: 'signal-offer',
      from: 'guest-1',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'offer', sdp: 'offer-sdp' },
      metadata: { label: 'data' },
    });
    expect(sent(guest).slice(-2)).toEqual([
      {
        type: 'signal-answer',
        from: 'host-1',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'answer', sdp: 'answer-sdp' },
      },
      {
        type: 'media-offer',
        from: 'host-1',
        negotiationId: NEGOTIATION_ID,
        callId: 'call-1',
        sdp: { type: 'offer', sdp: 'media-sdp' },
      },
    ]);
  });

  it('relays additive ICE restart capability and exact binding only across authenticated roles', async () => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');
    const restart = {
      type: 'signal-offer',
      to: 'host',
      negotiationId: NEGOTIATION_ID,
      iceRestartVersion: 1,
      restartOf: 'initial_exchange_000001',
      sdp: { type: 'offer', sdp: 'restart-sdp' },
    };
    await room.webSocketMessage(guest, JSON.stringify(restart));
    expect(sent(host).at(-1)).toMatchObject({
      type: 'signal-offer',
      from: 'guest-1',
      iceRestartVersion: 1,
      restartOf: restart.restartOf,
      negotiationId: NEGOTIATION_ID,
    });
    const hostCount = sent(host).length;
    for (const invalid of [
      { ...restart, iceRestartVersion: 2 },
      { ...restart, iceRestartVersion: undefined },
      { ...restart, restartOf: 'short' },
      { ...restart, restartOf: NEGOTIATION_ID },
    ])
      await room.webSocketMessage(guest, JSON.stringify(invalid));
    expect(sent(host)).toHaveLength(hostCount);
    const answer = {
      type: 'signal-answer',
      to: 'guest-1',
      negotiationId: NEGOTIATION_ID,
      iceRestartVersion: 1,
      sdp: { type: 'answer', sdp: 'restart-answer' },
    };
    await room.webSocketMessage(host, JSON.stringify(answer));
    expect(sent(guest).at(-1)).toMatchObject({ type: 'signal-answer', iceRestartVersion: 1 });
    const guestCount = sent(guest).length;
    await room.webSocketMessage(host, JSON.stringify({ ...answer, iceRestartVersion: 2 }));
    await room.webSocketMessage(guest, JSON.stringify(answer));
    expect(sent(guest)).toHaveLength(guestCount);
  });

  it('relays a valid optional negotiation ID and rejects malformed IDs on every SDP/ICE path', async () => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');
    const negotiationId = 'negotiation_0001';
    const guestFrames = [
      {
        type: 'signal-offer',
        to: 'host',
        sdp: { type: 'offer', sdp: 'offer-sdp' },
        negotiationId,
      },
      {
        type: 'signal-candidate',
        to: 'host',
        candidate: { candidate: 'candidate:guest' },
        negotiationId,
      },
      {
        type: 'media-answer',
        to: 'host',
        callId: 'call-1',
        sdp: { type: 'answer', sdp: 'media-answer-sdp' },
        negotiationId,
      },
    ];
    const hostFrames = [
      {
        type: 'signal-answer',
        to: 'guest-1',
        sdp: { type: 'answer', sdp: 'answer-sdp' },
        negotiationId,
      },
      {
        type: 'signal-candidate',
        to: 'guest-1',
        candidate: { candidate: 'candidate:host' },
        negotiationId,
      },
      {
        type: 'media-offer',
        to: 'guest-1',
        callId: 'call-1',
        sdp: { type: 'offer', sdp: 'media-offer-sdp' },
        negotiationId,
      },
    ];

    for (const frame of guestFrames) await room.webSocketMessage(guest, JSON.stringify(frame));
    for (const frame of hostFrames) await room.webSocketMessage(host, JSON.stringify(frame));
    expect(sent(host).filter((frame) => frame.negotiationId === negotiationId)).toHaveLength(3);
    expect(sent(guest).filter((frame) => frame.negotiationId === negotiationId)).toHaveLength(3);

    const hostMessageCount = host.sent.length;
    const guestMessageCount = guest.sent.length;
    for (const frame of guestFrames) {
      await room.webSocketMessage(guest, JSON.stringify({ ...frame, negotiationId: 'too-short' }));
    }
    for (const frame of hostFrames) {
      await room.webSocketMessage(
        host,
        JSON.stringify({ ...frame, negotiationId: 'contains.invalid.chars' }),
      );
    }
    expect(host.sent).toHaveLength(hostMessageCount);
    expect(guest.sent).toHaveLength(guestMessageCount);
  });

  it('allows forward-compatible extra fields and ignores one unknown or malformed message', async () => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');
    const hostMessagesBefore = host.sent.length;

    await room.webSocketMessage(
      guest,
      JSON.stringify({ type: 'future-client-hint', to: 'host', enabled: true }),
    );
    await room.webSocketMessage(
      guest,
      JSON.stringify({ type: 'signal-candidate', to: 'host', candidate: { sdpMid: '0' } }),
    );
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'answer', sdp: 'wrong-required-type' },
      }),
    );

    expect(guest.closed).toBe(false);
    expect(host.sent).toHaveLength(hostMessagesBefore);

    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'offer-sdp', futureSdpField: true },
        metadata: { label: 'data' },
        futureMessageField: 'preserved',
      }),
    );

    expect(guest.closed).toBe(false);
    expect(sent(host).at(-1)).toEqual({
      type: 'signal-offer',
      from: 'guest-1',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'offer', sdp: 'offer-sdp', futureSdpField: true },
      metadata: { label: 'data' },
      futureMessageField: 'preserved',
    });

    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'signal-answer',
        to: 'guest-1',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'answer', sdp: 'answer-sdp', futureSdpField: true },
        futureMessageField: 'preserved',
      }),
    );
    expect(sent(guest).at(-1)).toEqual({
      type: 'signal-answer',
      from: 'host-1',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'answer', sdp: 'answer-sdp', futureSdpField: true },
      futureMessageField: 'preserved',
    });
  });

  it('closes an oversized UTF-8 WebSocket frame with an explicit policy code', async () => {
    const { room } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');

    await room.webSocketMessage(
      guest,
      // Fewer than 64 Ki JavaScript code units, but more than 64 Ki on wire.
      JSON.stringify({ type: 'future-message', padding: '가'.repeat(22 * 1024) }),
    );

    expect(sent(guest).at(-1)).toEqual({
      type: 'error',
      errorType: 'message-too-large',
      message: 'SIGNALING_MESSAGE_TOO_LARGE',
    });
    expect(guest.closeEvents.at(-1)).toEqual({
      code: 1009,
      reason: 'SIGNALING_MESSAGE_TOO_LARGE',
    });
  });

  it.each([
    {
      label: 'SDP',
      message: {
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 's'.repeat(48 * 1024 + 1) },
      },
    },
    {
      label: 'ICE candidate',
      message: {
        type: 'signal-candidate',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'c'.repeat(4 * 1024 + 1) },
      },
    },
    {
      label: 'ICE candidate metadata',
      message: {
        type: 'signal-candidate',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'candidate:1', sdpMid: 'm'.repeat(4 * 1024) },
      },
    },
  ])('closes an oversized $label payload instead of relaying it', async ({ message }) => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');

    await room.webSocketMessage(guest, JSON.stringify(message));

    expect(
      sent(host).some(
        (relayed) => (relayed as { type?: string }).type === (message as { type: string }).type,
      ),
    ).toBe(false);
    expect(guest.closeEvents.at(-1)?.code).toBe(1009);
    expect(sent(guest).at(-1)).toMatchObject({
      type: 'error',
      errorType: 'message-too-large',
    });
  });

  it('rate-limits one abusive guest without closing the host or another guest', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T00:00:00.000Z'));
    const { room, host } = await createHostRoom();
    const noisy = await joinGuest(room, 'noisy');
    const healthy = await joinGuest(room, 'healthy');

    for (let index = 0; index < 119; index++) {
      await room.webSocketMessage(
        noisy,
        JSON.stringify({
          type: 'signal-candidate',
          to: 'host',
          negotiationId: NEGOTIATION_ID,
          candidate: { candidate: `candidate-${index}` },
        }),
      );
    }
    vi.advanceTimersByTime(500);
    await room.webSocketMessage(
      noisy,
      JSON.stringify({
        type: 'signal-candidate',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'candidate-after-refill' },
      }),
    );
    expect(noisy.closed).toBe(false);

    await room.webSocketMessage(
      noisy,
      JSON.stringify({
        type: 'signal-candidate',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'candidate-over-limit' },
      }),
    );

    expect(noisy.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'SIGNALING_RATE_LIMITED',
    });
    expect(host.closed).toBe(false);
    expect(healthy.closed).toBe(false);

    await room.webSocketMessage(
      healthy,
      JSON.stringify({
        type: 'signal-candidate',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'healthy-candidate' },
      }),
    );
    expect(sent(host).at(-1)).toMatchObject({
      type: 'signal-candidate',
      from: 'healthy',
      candidate: { candidate: 'healthy-candidate' },
    });
  });

  it('preserves a depleted guest message bucket across DO hibernation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T00:00:00.000Z'));
    const { room, state } = await createHostRoom();
    const noisy = await joinGuest(room, 'noisy');
    const ignoredFrame = JSON.stringify({ type: 'future-client-hint', to: 'host' });

    for (let index = 0; index < 119; index++) {
      await room.webSocketMessage(noisy, ignoredFrame);
    }

    const rehydratedRoom = new workerModule.MusixquareRoom(state);
    await rehydratedRoom.webSocketMessage(noisy, ignoredFrame);

    expect(noisy.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'SIGNALING_RATE_LIMITED',
    });
  });

  it('carries a guest message bucket onto a same-peer replacement socket', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T00:00:00.000Z'));
    const { room } = await createHostRoom();
    const firstSocket = await joinGuest(room, 'noisy');
    const ignoredFrame = JSON.stringify({ type: 'future-client-hint', to: 'host' });

    for (let index = 0; index < 119; index++) {
      await room.webSocketMessage(firstSocket, ignoredFrame);
    }
    const replacement = await joinGuest(room, 'noisy');
    await room.webSocketMessage(replacement, ignoredFrame);

    expect(firstSocket.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
    expect(replacement.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'SIGNALING_RATE_LIMITED',
    });
  });

  it('rejects a guest auth frame without its reconnect secret', async () => {
    const { room, host } = await createHostRoom();
    const original = await joinGuest(room, 'guest-1');
    const attacker = await joinGuest(room, 'guest-1', { reconnectSecret: null });

    expect(original.closed).toBe(false);
    expect(sent(attacker).at(-1)).toEqual({
      type: 'error',
      errorType: 'invalid-id',
      message: 'GUEST_AUTH_FIRST_FRAME_INVALID',
    });
    expect(attacker.closeEvents.at(-1)).toEqual({
      code: 1008,
      reason: 'GUEST_AUTH_FIRST_FRAME_INVALID',
    });

    await room.webSocketMessage(
      original,
      JSON.stringify({
        type: 'signal-candidate',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'original-still-live' },
      }),
    );
    expect(sent(host).at(-1)).toMatchObject({
      type: 'signal-candidate',
      from: 'guest-1',
      candidate: { candidate: 'original-still-live' },
    });
  });

  it('allows a same-peer replacement only with the matching reconnect secret', async () => {
    const { room } = await createHostRoom();
    const original = await joinGuest(room, 'guest-1');
    const wrongSecret = await joinGuest(room, 'guest-1', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(wrongSecret.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');
    expect(original.closed).toBe(false);

    const replacement = await joinGuest(room, 'guest-1');

    expect(original.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
    expect(replacement.closed).toBe(false);
  });

  it('preserves reconnect-secret ownership across socket close and DO hibernation', async () => {
    const { room, state } = await createHostRoom();
    const original = await joinGuest(room, 'guest-1');
    original.close();
    await room.webSocketClose(original);

    const rehydratedRoom = new workerModule.MusixquareRoom(state);
    const attacker = await joinGuest(rehydratedRoom, 'guest-1', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(attacker.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');
    const legacyDowngrade = await joinGuest(rehydratedRoom, 'guest-1', {
      reconnectSecret: null,
    });
    expect(legacyDowngrade.closeEvents.at(-1)?.reason).toBe('GUEST_AUTH_FIRST_FRAME_INVALID');

    const replacement = await joinGuest(rehydratedRoom, 'guest-1');

    expect(replacement.closed).toBe(false);
  });

  it.each(['missing', 'malformed', 'future'] as const)(
    'fails reconnect ownership closed without rewriting %s binding state',
    async (stateShape) => {
      const { room, state } = await createHostRoom();
      const original = await joinGuest(room, 'binding-state-guest');
      if (stateShape === 'missing') {
        await state.storage.delete('guestReconnectBindings');
      } else {
        await state.storage.put(
          'guestReconnectBindings',
          stateShape === 'malformed'
            ? {
                v: 1,
                entries: [
                  {
                    peerId: 'binding-state-guest',
                    secretHash: 'corrupt',
                    updatedAt: Date.now(),
                  },
                ],
              }
            : {
                v: 2,
                entries: [],
                reconnectAuthority: { revision: 1 },
              },
        );
      }
      const storedBefore = await state.storage.get('guestReconnectBindings');

      const rehydrated = new workerModule.MusixquareRoom(state, {
        MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      });
      const attacker = await joinGuest(rehydrated, 'binding-state-guest', {
        reconnectSecret: OTHER_RECONNECT_SECRET,
      });

      expect(attacker.closeEvents.at(-1)).toEqual({ code: 1011, reason: 'ROOM_STATE_INVALID' });
      expect(original.closed).toBe(false);
      expect(await state.storage.get('guestReconnectBindings')).toEqual(storedBefore);
    },
  );

  it('shares the hibernation-time reconnect binding read with the first guest admission', async () => {
    const { state } = await createHostRoom();
    const originalGet = state.storage.get.bind(state.storage);
    let bindingReads = 0;
    let markFirstReadEntered!: () => void;
    let releaseFirstRead!: () => void;
    const firstReadEntered = new Promise<void>((resolve) => {
      markFirstReadEntered = resolve;
    });
    const firstReadGate = new Promise<void>((resolve) => {
      releaseFirstRead = resolve;
    });
    state.storage.get = vi.fn(async (key: string) => {
      const snapshot = await originalGet(key);
      if (key !== 'guestReconnectBindings') return snapshot;
      bindingReads += 1;
      if (bindingReads === 1) {
        markFirstReadEntered();
        await firstReadGate;
      }
      return snapshot;
    });

    const rehydrated = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    await firstReadEntered;
    await rehydrated.fetch(wsRequest('123456', 'guest', 'single-flight-binding'));
    const guest = lastServer();
    let admissionSettled = false;
    const admission = rehydrated
      .webSocketMessage(
        guest,
        JSON.stringify({
          type: 'guest-auth',
          password: '',
          reconnectSecret: DEFAULT_RECONNECT_SECRET,
        }),
      )
      .finally(() => {
        admissionSettled = true;
      });
    await Promise.resolve();
    await Promise.resolve();
    const readsWhileBlocked = bindingReads;
    const settledWhileBlocked = admissionSettled;

    releaseFirstRead();
    await Promise.all([admission, state.flushWaitUntil()]);

    expect(readsWhileBlocked).toBe(1);
    expect(settledWhileBlocked).toBe(false);
    const attacker = await joinGuest(rehydrated, 'single-flight-binding', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(attacker.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');
  });

  it('retains the room epoch and guest ownership when its last guest leaves during host grace', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const { room, state, host } = await createHostRoom();
    const originalGuest = await joinGuest(room, 'guest-1');

    await room.webSocketClose(host);
    originalGuest.close();
    await room.webSocketClose(originalGuest);

    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'secret-a',
      hostPeerId: null,
      hostReleaseAt: Date.now() + 120_000,
    });
    expect(await state.storage.get('guestReconnectBindings')).toMatchObject({
      entries: [{ peerId: 'guest-1' }],
    });
    expect(state.storage.alarmTime).toBe(Date.now() + 120_000);

    const rejectedHost = await authenticateHost(room, 'host-2', 'secret-b');
    expect(rejectedHost.closeEvents.at(-1)?.reason).toBe('ROOM_ALREADY_ACTIVE');

    const restoredHost = await authenticateHost(room, 'host-1', 'secret-a');
    expect(sent(restoredHost)).toContainEqual(
      expect.objectContaining({ type: 'peer-open', roomId: '123456' }),
    );

    const attacker = await joinGuest(room, 'guest-1', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(attacker.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');

    const recoveredGuest = await joinGuest(room, 'guest-1');
    expect(recoveredGuest.closed).toBe(false);
    expect(sent(recoveredGuest)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('preserves room ownership and reports the departure when the host reconnects during cleanup', async () => {
    const { room, state, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');
    await room.webSocketClose(host);

    const internals = room as unknown as {
      loadRoomMeta(): Promise<RoomMeta>;
    };
    const originalLoadRoomMeta = internals.loadRoomMeta.bind(room);
    let releaseCleanup!: () => void;
    let markCleanupEntered!: () => void;
    const cleanupEntered = new Promise<void>((resolve) => {
      markCleanupEntered = resolve;
    });
    const cleanupGate = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    let blockNextLoad = true;
    internals.loadRoomMeta = async () => {
      const meta = await originalLoadRoomMeta();
      if (blockNextLoad) {
        blockNextLoad = false;
        markCleanupEntered();
        await cleanupGate;
      }
      return meta;
    };

    // Release the cleanup only once the reconnect waits in the admission
    // queue, so the host reclaims the room first however many reads the
    // pending-auth path awaits before admission.
    const admission = room as unknown as {
      enqueueHostAdmission<T>(task: () => Promise<T>): Promise<T>;
    };
    const originalEnqueueHostAdmission = admission.enqueueHostAdmission.bind(room);
    let markReconnectQueued!: () => void;
    const reconnectQueued = new Promise<void>((resolve) => {
      markReconnectQueued = resolve;
    });
    admission.enqueueHostAdmission = (task) => {
      const queued = originalEnqueueHostAdmission(task);
      markReconnectQueued();
      return queued;
    };

    guest.close();
    const cleanup = room.webSocketClose(guest);
    await cleanupEntered;

    await room.fetch(wsRequest('123456', 'host', 'host-1'));
    const reconnectedHost = lastServer();
    const reconnect = room.webSocketMessage(
      reconnectedHost,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );

    await reconnectQueued;
    releaseCleanup();
    await Promise.all([cleanup, reconnect]);

    expect(sent(reconnectedHost)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'peer-open' }),
        { type: 'peer-left', peerId: 'guest-1' },
      ]),
    );

    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'secret-a',
      hostPeerId: 'host-1',
      hostReleaseAt: 0,
    });
    expect(await state.storage.get('guestReconnectBindings')).toMatchObject({
      entries: [{ peerId: 'guest-1' }],
    });
  });

  it('protects a disconnected binding for five minutes, then releases its inactive identity', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const { room, state } = await createHostRoom();
    const original = await joinGuest(room, 'guest-1');
    // The reconnect window begins when a guest actually disconnects, not when
    // it first joined what may be a many-hour listening session.
    vi.advanceTimersByTime(60 * 60_000);
    original.close();
    await room.webSocketClose(original);

    vi.advanceTimersByTime(5 * 60_000 - 1);
    const rehydratedRoom = new workerModule.MusixquareRoom(state);
    const attacker = await joinGuest(rehydratedRoom, 'guest-1', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(attacker.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');

    const recovered = await joinGuest(rehydratedRoom, 'guest-1');
    expect(recovered.closed).toBe(false);
    recovered.close();
    await rehydratedRoom.webSocketClose(recovered);

    vi.advanceTimersByTime(5 * 60_000 + 1);
    const reclaimed = await joinGuest(rehydratedRoom, 'guest-1', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(reclaimed.closed).toBe(false);
  });

  it('alarms an idle disconnected guest binding out of durable storage after five minutes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-09T00:00:00.000Z'));
    const { room, state } = await createHostRoom();
    const guest = await joinGuest(room, 'idle-binding-guest');
    const disconnectedAt = Date.now();

    guest.close();
    await room.webSocketClose(guest);

    expect(state.storage.alarmTime).toBe(disconnectedAt + 5 * 60_000 + 1);
    expect(await state.storage.get('guestReconnectBindings')).toMatchObject({
      entries: [{ peerId: 'idle-binding-guest', updatedAt: disconnectedAt }],
    });

    vi.advanceTimersByTime(5 * 60_000 + 1);
    await room.alarm();

    expect(await state.storage.get('guestReconnectBindings')).toEqual({ v: 1, entries: [] });
    expect(state.storage.alarmTime).toBeNull();
  });

  it('fails closed at identity capacity, then admits new guests after inactive bindings expire', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const { room, state } = await createHostRoom();
    const active = await joinGuest(room, 'active-guest');

    // Make the live binding older than the reconnect TTL. Hibernation recovery
    // must still identify it from the accepted WebSocket attachment and keep it.
    vi.advanceTimersByTime(5 * 60_000 + 1);
    const recent = await joinGuest(room, 'recent-guest', {
      reconnectSecret: RECENT_RECONNECT_SECRET,
    });
    recent.close();
    await room.webSocketClose(recent);

    // Fill the bounded store with unexpired ownership. A new identity must be
    // rejected rather than evicting a guest that is still inside its promise.
    for (let index = 0; index < 254; index++) {
      const churnGuest = await joinGuest(room, `departed-${index}`);
      churnGuest.close();
      await room.webSocketClose(churnGuest);
      vi.advanceTimersByTime(1);
    }

    const rehydratedRoom = new workerModule.MusixquareRoom(state);
    const capacityBlocked = await joinGuest(rehydratedRoom, 'capacity-blocked');
    expect(capacityBlocked.closeEvents.at(-1)?.reason).toBe('ROOM_IDENTITY_LIMIT_REACHED');

    const activeAttacker = await joinGuest(rehydratedRoom, 'active-guest', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(activeAttacker.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');
    expect(active.closed).toBe(false);

    const recentAttacker = await joinGuest(rehydratedRoom, 'recent-guest', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(recentAttacker.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');

    const recentReconnect = await joinGuest(rehydratedRoom, 'recent-guest', {
      reconnectSecret: RECENT_RECONNECT_SECRET,
    });
    expect(recentReconnect.closed).toBe(false);
    recentReconnect.close();
    await rehydratedRoom.webSocketClose(recentReconnect);

    vi.advanceTimersByTime(5 * 60_000 + 1);
    const legitimateNewGuest = await joinGuest(rehydratedRoom, 'legitimate-new-guest');
    expect(legitimateNewGuest.closed).toBe(false);
    expect(await state.storage.get('guestReconnectBindings')).toMatchObject({
      entries: expect.arrayContaining([
        expect.objectContaining({ peerId: 'active-guest' }),
        expect.objectContaining({ peerId: 'legitimate-new-guest' }),
      ]),
    });
  });

  it('treats __proto__ as an ordinary peerId without corrupting binding storage', async () => {
    const { room, state } = await createHostRoom();
    const original = await joinGuest(room, '__proto__');
    const attacker = await joinGuest(room, '__proto__', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });

    expect(original.closed).toBe(false);
    expect(attacker.closeEvents.at(-1)?.reason).toBe('GUEST_RECONNECT_DENIED');
    expect(await state.storage.get('guestReconnectBindings')).toMatchObject({
      entries: [{ peerId: '__proto__', secretHash: expect.any(String) }],
    });
  });

  it('keeps pending sockets bounded by rotating the oldest silent candidate', async () => {
    const { room, host } = await createHostRoom();
    let oldest!: FakeSocket;
    for (let index = 0; index < 99; index++) {
      await room.fetch(wsRequest('123456', 'guest', 'same-peer'));
      if (index === 0) oldest = lastServer();
      expect(lastServer().closed).toBe(false);
    }

    await room.fetch(wsRequest('123456', 'guest', 'same-peer'));
    const newest = lastServer();

    expect(oldest.closeEvents.at(-1)).toEqual({
      code: 1013,
      reason: 'PENDING_GUEST_SLOT_ROTATED',
    });
    expect(newest.closed).toBe(false);
    expect(sent(newest)).toEqual([]);
    expect(host.closed).toBe(false);
  });

  it('does not let 99 silent pending sockets starve a valid new guest', async () => {
    const { room } = await createHostRoom();
    const silent: FakeSocket[] = [];
    for (let index = 0; index < 99; index++) {
      await room.fetch(wsRequest('123456', 'guest', `silent-${index}`));
      silent.push(lastServer());
    }

    const valid = await joinGuest(room, 'valid-after-silent');

    expect(silent[0]?.closeEvents.at(-1)?.reason).toBe('PENDING_GUEST_SLOT_ROTATED');
    expect(valid.closed).toBe(false);
    expect(sent(valid)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('preserves bounded guest auth already in flight instead of rotating it', async () => {
    const { room } = await createHostRoom();
    const authenticating: FakeSocket[] = [];
    for (let index = 0; index < 99; index++) {
      await room.fetch(wsRequest('123456', 'guest', `auth-started-${index}`));
      const candidate = lastServer();
      candidate.serializeAttachment({
        ...(candidate.deserializeAttachment() as Record<string, unknown>),
        authStarted: true,
      });
      authenticating.push(candidate);
    }

    await room.fetch(wsRequest('123456', 'guest', 'overflow-while-authenticating'));
    const overflow = lastServer();

    expect(authenticating.every((socket) => !socket.closed)).toBe(true);
    expect(overflow.closeEvents.at(-1)?.reason).toBe('ROOM_PENDING_LIMIT_REACHED');
  });

  it('does not let silent pending sockets starve an authenticated reconnect', async () => {
    const { room } = await createHostRoom();
    const original = await joinGuest(room, 'returning-guest');
    const silent: FakeSocket[] = [];
    for (let index = 0; index < 99; index++) {
      await room.fetch(wsRequest('123456', 'guest', `silent-reconnect-${index}`));
      silent.push(lastServer());
    }

    const reconnect = await joinGuest(room, 'returning-guest');

    expect(silent[0]?.closeEvents.at(-1)?.reason).toBe('PENDING_GUEST_SLOT_ROTATED');
    expect(original.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
    expect(reconnect.closed).toBe(false);
  });

  it('allows a bound guest to reconnect while all 99 unique room slots are occupied', async () => {
    const { room } = await createHostRoom();
    const guests: FakeSocket[] = [];
    for (let index = 0; index < 99; index++) {
      guests.push(await joinGuest(room, `guest-${index}`));
    }

    const replacement = await joinGuest(room, 'guest-0');

    expect(guests[0].closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
    expect(replacement.closed).toBe(false);

    await room.fetch(wsRequest('123456', 'guest', 'guest-over-limit'));
    const rejected = lastServer();
    expect(rejected.closeEvents.at(-1)?.reason).toBe('ROOM_GUEST_LIMIT_REACHED');
  });

  it('does not let an unauthenticated pending candidate displace a valid reconnect', async () => {
    const { room } = await createHostRoom();
    const original = await joinGuest(room, 'guest-1');

    await room.fetch(wsRequest('123456', 'guest', 'guest-1'));
    const attacker = lastServer();
    await room.fetch(wsRequest('123456', 'guest', 'guest-1'));
    const reconnect = lastServer();
    await room.webSocketMessage(
      reconnect,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    expect(attacker.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
    expect(original.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
    expect(reconnect.closed).toBe(false);
    expect(sent(reconnect)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('serializes simultaneous first claims so exactly one secret owns the peerId', async () => {
    const { room } = await createHostRoom();
    await room.fetch(wsRequest('123456', 'guest', 'racing-peer'));
    const first = lastServer();
    await room.fetch(wsRequest('123456', 'guest', 'racing-peer'));
    const second = lastServer();

    await Promise.all([
      room.webSocketMessage(
        first,
        JSON.stringify({
          type: 'guest-auth',
          password: '',
          reconnectSecret: DEFAULT_RECONNECT_SECRET,
        }),
      ),
      room.webSocketMessage(
        second,
        JSON.stringify({
          type: 'guest-auth',
          password: '',
          reconnectSecret: OTHER_RECONNECT_SECRET,
        }),
      ),
    ]);

    expect(
      [first, second].filter((socket) =>
        sent(socket).some((item) => (item as { type?: string }).type === 'peer-open'),
      ),
    ).toHaveLength(1);
    expect([first, second].filter((socket) => socket.closed)).toHaveLength(1);
  });

  it('does not enqueue duplicate guest-auth frames while persistence is in flight', async () => {
    const { room, state } = await createHostRoom();
    const originalPut = state.storage.put.bind(state.storage);
    let releaseBindingWrite!: () => void;
    let markBindingWriteEntered!: () => void;
    const bindingWriteEntered = new Promise<void>((resolve) => {
      markBindingWriteEntered = resolve;
    });
    const bindingWriteGate = new Promise<void>((resolve) => {
      releaseBindingWrite = resolve;
    });
    let bindingWriteCount = 0;
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'guestReconnectBindings') {
        bindingWriteCount += 1;
        markBindingWriteEntered();
        await bindingWriteGate;
      }
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'guest', 'single-attempt-guest'));
    const guest = lastServer();
    const frame = JSON.stringify({
      type: 'guest-auth',
      password: '',
      reconnectSecret: DEFAULT_RECONNECT_SECRET,
    });
    const firstAttempt = room.webSocketMessage(guest, frame);
    await bindingWriteEntered;
    await room.webSocketMessage(guest, frame);

    expect(bindingWriteCount).toBe(1);
    releaseBindingWrite();
    await firstAttempt;
    expect(sent(guest)).toContainEqual({
      type: 'peer-open',
      peerId: 'single-attempt-guest',
      roomId: '123456',
    });
  });

  it('removes a guest that closes while its authentication write is in flight', async () => {
    const { room, state } = await createHostRoom();
    const originalPut = state.storage.put.bind(state.storage);
    let releaseBindingWrite!: () => void;
    let markBindingWriteEntered!: () => void;
    const bindingWriteEntered = new Promise<void>((resolve) => {
      markBindingWriteEntered = resolve;
    });
    const bindingWriteGate = new Promise<void>((resolve) => {
      releaseBindingWrite = resolve;
    });
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'guestReconnectBindings') {
        markBindingWriteEntered();
        await bindingWriteGate;
      }
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'guest', 'closing-during-auth'));
    const guest = lastServer();
    const authenticate = room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );
    await bindingWriteEntered;
    guest.close(1000, 'client disconnected');
    const close = room.webSocketClose(guest);

    releaseBindingWrite();
    await Promise.all([authenticate, close]);

    const internals = room as unknown as { guests: Map<string, FakeSocket> };
    expect(internals.guests.has('closing-during-auth')).toBe(false);
    const legitimateGuest = await joinGuest(room, 'legitimate-after-close-race');
    expect(legitimateGuest.closed).toBe(false);
    expect(sent(legitimateGuest)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('keeps the live guest when a reconnect candidate closes during its binding write', async () => {
    const { room, state, host } = await createHostRoom();
    const original = await joinGuest(room, 'stable-guest');
    const originalPut = state.storage.put.bind(state.storage);
    let releaseBindingWrite!: () => void;
    let markBindingWriteEntered!: () => void;
    const bindingWriteEntered = new Promise<void>((resolve) => {
      markBindingWriteEntered = resolve;
    });
    const bindingWriteGate = new Promise<void>((resolve) => {
      releaseBindingWrite = resolve;
    });
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'guestReconnectBindings') {
        markBindingWriteEntered();
        await bindingWriteGate;
      }
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'guest', 'stable-guest'));
    const candidate = lastServer();
    const authenticate = room.webSocketMessage(
      candidate,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );
    await bindingWriteEntered;
    candidate.close(1000, 'candidate disconnected');
    const close = room.webSocketClose(candidate);

    releaseBindingWrite();
    await Promise.all([authenticate, close]);

    const internals = room as unknown as { guests: Map<string, FakeSocket> };
    expect(internals.guests.get('stable-guest')).toBe(original);
    expect(original.closed).toBe(false);
    expect(sent(candidate)).not.toContainEqual(expect.objectContaining({ type: 'peer-open' }));

    const hostFrameCount = sent(host).length;
    await room.webSocketMessage(
      original,
      JSON.stringify({
        type: 'media-answer',
        to: 'host',
        callId: 'call-still-live',
        sdp: { type: 'answer', sdp: 'stable-answer-sdp' },
        negotiationId: NEGOTIATION_ID,
      }),
    );
    expect(sent(host).slice(hostFrameCount)).toContainEqual({
      type: 'media-answer',
      from: 'stable-guest',
      callId: 'call-still-live',
      sdp: { type: 'answer', sdp: 'stable-answer-sdp' },
      negotiationId: NEGOTIATION_ID,
    });
  });

  it('promotes a replacement guest attachment only after peer-open is sent', async () => {
    const { room } = await createHostRoom();
    const original = await joinGuest(room, 'attachment-order-guest');
    await room.fetch(wsRequest('123456', 'guest', 'attachment-order-guest'));
    const candidate = lastServer();
    let attachmentDuringPeerOpen: unknown = null;
    vi.spyOn(candidate, 'send').mockImplementation((data) => {
      if ((JSON.parse(data) as { type?: unknown }).type === 'peer-open') {
        attachmentDuringPeerOpen = candidate.deserializeAttachment();
      }
      candidate.sent.push(data);
    });

    await room.webSocketMessage(
      candidate,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    expect(attachmentDuringPeerOpen).toMatchObject({
      role: 'guest',
      peerId: 'attachment-order-guest',
      auth: 'pending',
      authStarted: true,
    });
    expect(candidate.deserializeAttachment()).toMatchObject({
      role: 'guest',
      peerId: 'attachment-order-guest',
      auth: 'ok',
    });
    expect(original.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
  });

  it('fails closed when the reconnect binding cannot be persisted', async () => {
    const { room, state } = await createHostRoom();
    const originalPut = state.storage.put.bind(state.storage);
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'guestReconnectBindings') throw new Error('storage unavailable');
      await originalPut(key, value);
    });

    await room.fetch(wsRequest('123456', 'guest', 'guest-1'));
    const guest = lastServer();
    await expect(
      room.webSocketMessage(
        guest,
        JSON.stringify({
          type: 'guest-auth',
          password: '',
          reconnectSecret: DEFAULT_RECONNECT_SECRET,
        }),
      ),
    ).rejects.toThrow('storage unavailable');

    expect(sent(guest)).toEqual([]);
    expect(guest.deserializeAttachment()).toMatchObject({ auth: 'pending', authStarted: false });
    expect(await state.storage.get('guestReconnectBindings')).toEqual({ v: 1, entries: [] });

    state.storage.put = originalPut;
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: OTHER_RECONNECT_SECRET,
      }),
    );
    expect(sent(guest)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('keeps password-pending handshakes separate from admitted guest capacity', async () => {
    const { room, host } = await createHostRoom();

    for (let index = 0; index < 49; index++) {
      expect((await joinGuest(room, `guest-${index}`)).closed).toBe(false);
    }
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: '12345678',
        pinMutationId: 'pending-capacity-pin-0001',
      }),
    );
    expect(sent(host).at(-1)).toEqual({
      type: 'room-password-result',
      mutationId: 'pending-capacity-pin-0001',
      applied: true,
    });
    for (let index = 49; index < 99; index++) {
      await room.fetch(wsRequest('123456', 'guest', `guest-${index}`));
      expect(lastServer().closed).toBe(false);
    }

    await room.fetch(wsRequest('123456', 'guest', 'guest-over-limit'));
    const additionalPending = lastServer();

    expect(additionalPending.closed).toBe(false);
    expect(additionalPending.deserializeAttachment()).toMatchObject({ auth: 'pending' });
    expect(host.closed).toBe(false);
  });

  it('rechecks the 99-guest ceiling while simultaneous pending auth is serialized', async () => {
    const { room, host } = await createHostRoom();
    for (let index = 0; index < 98; index++) {
      expect((await joinGuest(room, `accepted-${index}`)).closed).toBe(false);
    }
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: '12345678',
        pinMutationId: 'serialized-ceiling-pin-0001',
      }),
    );
    expect(sent(host).at(-1)).toEqual({
      type: 'room-password-result',
      mutationId: 'serialized-ceiling-pin-0001',
      applied: true,
    });
    await room.fetch(wsRequest('123456', 'guest', 'candidate-a'));
    const first = lastServer();
    await room.fetch(wsRequest('123456', 'guest', 'candidate-b'));
    const second = lastServer();

    await Promise.all([
      room.webSocketMessage(
        first,
        JSON.stringify({
          type: 'guest-auth',
          password: '12345678',
          reconnectSecret: DEFAULT_RECONNECT_SECRET,
        }),
      ),
      room.webSocketMessage(
        second,
        JSON.stringify({
          type: 'guest-auth',
          password: '12345678',
          reconnectSecret: OTHER_RECONNECT_SECRET,
        }),
      ),
    ]);

    expect([first, second].filter((socket) => !socket.closed)).toHaveLength(1);
    expect([first, second].find((socket) => socket.closed)?.closeEvents.at(-1)?.reason).toBe(
      'ROOM_GUEST_LIMIT_REACHED',
    );
  });

  it('stores new Standard room PINs only as a versioned peppered HMAC verifier', async () => {
    const { state } = await createPasswordRoom();

    const stored = (await state.storage.get('roomMeta')) as Record<string, unknown>;
    expect(stored).toEqual({
      v: 2,
      roomSecret: 'secret-a',
      roomPassword: expect.stringMatching(/^mxqr-pin-v2:[A-Za-z0-9_-]{43}$/),
      roomPasswordVerifier: {
        v: 1,
        algorithm: 'HMAC-SHA-256',
        digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      },
      hostPeerId: 'host-1',
      hostReleaseAt: 0,
    });
    expect(stored.roomPassword).not.toBe('12345678');
    expect(JSON.stringify(stored)).not.toContain('12345678');
  });

  it('keeps a host fenced until its post-open PIN confirmation survives rehydration', async () => {
    const state = new FakeDurableObjectState();
    const env = { MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER };
    const room = new workerModule.MusixquareRoom(state, env);

    await room.fetch(wsRequest('123456', 'host', 'fenced-host'));
    const firstHost = lastServer();
    const hostAuth = JSON.stringify({
      type: 'host-auth',
      secret: 'fenced-secret',
      desiredRoomPassword: '12345678',
      pinMutationId: TEST_PIN_MUTATION_ID,
    });
    const confirmation = JSON.stringify({
      type: 'room-password-set',
      password: '12345678',
      pinMutationId: TEST_PIN_MUTATION_ID,
    });
    await room.webSocketMessage(firstHost, hostAuth);

    expect(sent(firstHost)[0]).toMatchObject({
      type: 'peer-open',
      roomPasswordMutationId: TEST_PIN_MUTATION_ID,
      roomPasswordApplied: true,
    });
    expect(firstHost.deserializeAttachment()).toMatchObject({
      auth: 'ok',
      pinConfigurationPending: true,
    });
    const beforeConfirmation = await joinGuest(room, 'guest-before-confirmation', {
      password: '12345678',
    });
    expect(beforeConfirmation.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_MUTATION_PENDING');

    const rehydratedBeforeConfirmation = new workerModule.MusixquareRoom(state, env);
    expect(firstHost.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_CONFIGURATION_RETRY_REQUIRED');

    await rehydratedBeforeConfirmation.fetch(wsRequest('123456', 'host', 'fenced-host'));
    const secondHost = lastServer();
    await rehydratedBeforeConfirmation.webSocketMessage(secondHost, hostAuth);
    const pendingAttachment = secondHost.deserializeAttachment();
    await rehydratedBeforeConfirmation.webSocketMessage(secondHost, confirmation);
    expect(secondHost.deserializeAttachment()).not.toHaveProperty('pinConfigurationPending');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPasswordVerifier: { v: 1, algorithm: 'HMAC-SHA-256' },
    });

    // Model a crash after the durable PIN write but before the attachment
    // marker clear. The stale marker must force one replay, never infer a
    // passwordless or configured state from ambiguous metadata.
    secondHost.serializeAttachment(pendingAttachment);
    const rehydratedAfterCommit = new workerModule.MusixquareRoom(state, env);
    expect(secondHost.closeEvents.at(-1)?.reason).toBe(
      'ROOM_PASSWORD_CONFIGURATION_RETRY_REQUIRED',
    );
    await rehydratedAfterCommit.fetch(wsRequest('123456', 'host', 'fenced-host'));
    const convergedHost = lastServer();
    await rehydratedAfterCommit.webSocketMessage(convergedHost, hostAuth);
    await rehydratedAfterCommit.webSocketMessage(convergedHost, confirmation);

    const admitted = await joinGuest(rehydratedAfterCommit, 'configured-guest', {
      password: '12345678',
    });
    expect(admitted.closed).toBe(false);
  });

  it('reconciles a crash-committed host replacement against durable authority on wake', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-26T02:00:00.000Z'));
    const { room, state, host: predecessor } = await createPasswordRoom();
    const guest = await joinGuest(room, 'replacement-crash-guest', { password: '12345678' });
    predecessor.sent.length = 0;

    const committed = (await state.storage.get('roomMeta')) as CurrentRoomMeta;
    await state.storage.put('roomMeta', {
      ...committed,
      hostPeerId: 'replacement-after-crash',
      hostReleaseAt: 0,
    });
    const interruptedCandidate = new FakeSocket();
    interruptedCandidate.serializeAttachment({
      v: 1,
      role: 'host',
      roomId: '123456',
      peerId: 'replacement-after-crash',
      auth: 'pending',
      authDeadline: Date.now() + 10_000,
      authStarted: true,
    });
    state.sockets.push(interruptedCandidate);

    const rehydrated = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    await state.flushWaitUntil();

    expect(predecessor.closeEvents.at(-1)?.reason).toBe('STANDARD_ROOM_AUTHORITY_STALE');
    expect(interruptedCandidate.closeEvents.at(-1)?.reason).toBe('HOST_AUTH_RETRY_REQUIRED');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'secret-a',
      hostPeerId: null,
      hostReleaseAt: Date.now() + 120_000,
    });

    await rehydrated.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'must-not-reach-stale-host' },
      }),
    );
    expect(sent(predecessor)).toEqual([]);

    const recovered = await authenticateHost(
      rehydrated,
      'replacement-after-crash',
      'secret-a',
      undefined,
      '12345678',
    );
    expect(recovered.closed).toBe(false);
    expect(await state.storage.get('roomMeta')).toMatchObject({
      hostPeerId: 'replacement-after-crash',
      hostReleaseAt: 0,
    });
  });

  describe('a room that wakes while a replaced socket has not finished closing', () => {
    /** Cloudflare still lists a socket the room closed until its peer answers. */
    function keepListedWhileClosing(
      state: FakeDurableObjectState,
      socket: FakeSocket,
      position: 'first' | 'last',
    ): void {
      expect(socket.closed).toBe(true);
      socket.closed = false;
      socket.readyState = 2;
      socket.sent.length = 0;
      const others = state.sockets.filter((entry) => entry !== socket);
      state.sockets = position === 'first' ? [socket, ...others] : [...others, socket];
    }

    function wake(state: FakeDurableObjectState): InstanceType<WorkerModule['MusixquareRoom']> {
      return new workerModule.MusixquareRoom(state, {
        MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      });
    }

    const restartOffer = JSON.stringify({
      type: 'signal-offer',
      to: 'host',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'offer', sdp: 'offer-after-wake' },
    });

    it.each(['first', 'last'] as const)(
      'keeps the reconnected host when its predecessor is listed %s',
      async (position) => {
        const { room, state, host: predecessor } = await createHostRoom();
        const guest = await joinGuest(room, 'guest-in-room');
        const host = await authenticateHost(room, 'host-1', 'secret-a');
        expect(predecessor.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
        keepListedWhileClosing(state, predecessor, position);
        host.sent.length = 0;

        const awake = wake(state);
        await awake.webSocketMessage(guest, restartOffer);
        await state.flushWaitUntil();
        expect(host.closed).toBe(false);
        expect(sent(host)).toContainEqual(
          expect.objectContaining({ type: 'signal-offer', from: 'guest-in-room' }),
        );
        expect(sent(predecessor)).toEqual([]);

        // The late end of the old socket releases neither the room nor its host.
        predecessor.closed = true;
        await awake.webSocketClose(predecessor);
        expect(await state.storage.get('roomMeta')).toMatchObject({
          hostPeerId: 'host-1',
          hostReleaseAt: 0,
        });
        const newcomer = await joinGuest(awake, 'guest-after-wake');
        expect(sent(newcomer)[0]).toMatchObject({ type: 'peer-open' });
      },
    );

    it.each(['first', 'last'] as const)(
      'keeps the reconnected guest when its predecessor is listed %s',
      async (position) => {
        const { room, state, host } = await createHostRoom();
        const predecessor = await joinGuest(room, 'moving-guest');
        const guest = await joinGuest(room, 'moving-guest');
        expect(predecessor.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
        keepListedWhileClosing(state, predecessor, position);
        host.sent.length = 0;

        const awake = wake(state);
        await awake.webSocketMessage(guest, restartOffer);
        expect(sent(host)).toContainEqual(
          expect.objectContaining({ type: 'signal-offer', from: 'moving-guest' }),
        );
        predecessor.closed = true;
        await awake.webSocketClose(predecessor);
        expect(sent(host).some((message) => message.type === 'peer-left')).toBe(false);
        await awake.webSocketMessage(guest, restartOffer);
        expect(sent(host).filter((message) => message.type === 'signal-offer')).toHaveLength(2);

        // The end of the guest's current socket is still a departure.
        guest.closed = true;
        await awake.webSocketClose(guest);
        expect(sent(host)).toContainEqual({ type: 'peer-left', peerId: 'moving-guest' });
      },
    );

    it.each(['first', 'last'] as const)(
      'keeps the rejoined guest when a socket the room refused is listed %s',
      async (position) => {
        const { room, state, host } = await createHostRoom();
        const refused = await joinGuest(room, 'refused-guest');
        await room.webSocketMessage(refused, 'x'.repeat(4 * 1024 * 1024));
        await state.flushWaitUntil();
        const guest = await joinGuest(room, 'refused-guest');
        expect(sent(guest)[0]).toMatchObject({ type: 'peer-open' });
        keepListedWhileClosing(state, refused, position);
        host.sent.length = 0;

        await wake(state).webSocketMessage(guest, restartOffer);
        expect(sent(host)).toContainEqual(
          expect.objectContaining({ type: 'signal-offer', from: 'refused-guest' }),
        );
      },
    );

    it('does not hand the room back to the replaced host while its successor is still fenced', async () => {
      const { room, state, host: predecessor } = await createHostRoom();
      await room.fetch(wsRequest('123456', 'host', 'host-1'));
      const fenced = lastServer();
      await room.webSocketMessage(
        fenced,
        JSON.stringify({
          type: 'host-auth',
          secret: 'secret-a',
          desiredRoomPassword: '',
          pinMutationId: TEST_PIN_MUTATION_ID,
        }),
      );
      expect(predecessor.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
      keepListedWhileClosing(state, predecessor, 'last');

      const awake = wake(state);
      expect(fenced.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_CONFIGURATION_RETRY_REQUIRED');
      const early = await joinGuest(awake, 'early-guest');
      expect(early.closeEvents.at(-1)?.reason).toBe('HOST_AWAY');
      const host = await authenticateHost(awake, 'host-1', 'secret-a');
      expect(host.closed).toBe(false);
      expect(sent(await joinGuest(awake, 'later-guest'))[0]).toMatchObject({ type: 'peer-open' });
    });
  });

  it('replays a failed PIN change in host-auth without reopening the old room', async () => {
    const state = new FakeDurableObjectState();
    const env = { MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER };
    const room = new workerModule.MusixquareRoom(state, env);
    const firstHost = await authenticateHost(room, 'pin-retry-host', 'pin-retry-secret');
    const changeMutationId = 'pin-retry-change-0001';

    const originalPut = state.storage.put.bind(state.storage);
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'roomMeta' && (value as Partial<CurrentRoomMeta>)?.roomPasswordVerifier) {
        throw new Error('simulated PIN storage outage');
      }
      await originalPut(key, value);
    });
    await expect(
      room.webSocketMessage(
        firstHost,
        JSON.stringify({
          type: 'room-password-set',
          password: '12345678',
          pinMutationId: changeMutationId,
        }),
      ),
    ).rejects.toThrow('simulated PIN storage outage');
    expect(sent(firstHost)).toContainEqual({
      type: 'room-password-result',
      mutationId: changeMutationId,
      applied: false,
      errorType: 'ROOM_PASSWORD_STORAGE_UNAVAILABLE',
    });
    expect(firstHost.closeEvents.at(-1)?.reason).toBe('ROOM_SECURITY_CONFIG_UNAVAILABLE');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPassword: '',
      roomPasswordVerifier: null,
    });

    state.storage.put = originalPut;
    const recoveredRoom = new workerModule.MusixquareRoom(state, env);
    const unavailableGuest = await joinGuest(recoveredRoom, 'guest-during-pin-retry');
    expect(unavailableGuest.closeEvents.at(-1)?.reason).toBe('HOST_AWAY');
    // The App keeps the failed change and replays it as its desired PIN.
    await recoveredRoom.fetch(wsRequest('123456', 'host', 'pin-retry-host'));
    const recoveredHost = lastServer();
    await recoveredRoom.webSocketMessage(
      recoveredHost,
      JSON.stringify({
        type: 'host-auth',
        secret: 'pin-retry-secret',
        desiredRoomPassword: '12345678',
        pinMutationId: changeMutationId,
      }),
    );
    await recoveredRoom.webSocketMessage(
      recoveredHost,
      JSON.stringify({
        type: 'room-password-set',
        password: '12345678',
        pinMutationId: changeMutationId,
      }),
    );
    const admitted = await joinGuest(recoveredRoom, 'guest-after-pin-retry', {
      password: '12345678',
    });
    expect(admitted.closed).toBe(false);
  });

  it('clears only the PIN marker from the latest concurrent host attachment', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: REMOTE_SHARE_UPLOAD_ASSERTION_SECRET,
    });
    const host = await authenticateHost(room, 'concurrent-pin-host', 'concurrent-pin-secret');

    const originalPut = state.storage.put.bind(state.storage);
    let releasePinWrite!: () => void;
    let markPinWriteEntered!: () => void;
    const pinWriteEntered = new Promise<void>((resolve) => {
      markPinWriteEntered = resolve;
    });
    const pinWriteGate = new Promise<void>((resolve) => {
      releasePinWrite = resolve;
    });
    let blocked = false;
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (
        !blocked &&
        key === 'roomMeta' &&
        (value as Partial<CurrentRoomMeta>)?.roomPasswordVerifier
      ) {
        blocked = true;
        markPinWriteEntered();
        await pinWriteGate;
      }
      await originalPut(key, value);
    });

    const configure = room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: '12345678',
        pinMutationId: 'concurrent-pin-change-0001',
      }),
    );
    await pinWriteEntered;
    await room.webSocketMessage(host, JSON.stringify(REMOTE_SHARE_UPLOAD_ASSERTION_REQUEST));
    const afterAssertion = host.deserializeAttachment() as Record<string, unknown>;
    expect(afterAssertion.remoteShareUploadAssertionTokens).toEqual(expect.any(Number));

    releasePinWrite();
    await configure;
    const afterConfiguration = host.deserializeAttachment() as Record<string, unknown>;
    expect(afterConfiguration).not.toHaveProperty('pinConfigurationPending');
    expect(afterConfiguration.remoteShareUploadAssertionTokens).toBe(
      afterAssertion.remoteShareUploadAssertionTokens,
    );
  });

  it('keeps protected v2 rooms fail-closed for the legacy plaintext reader', async () => {
    const protectedRoom = await createPasswordRoom();
    const passwordlessRoom = await createHostRoom();
    const protectedMeta = (await protectedRoom.state.storage.get('roomMeta')) as Record<
      string,
      unknown
    >;
    const passwordlessMeta = (await passwordlessRoom.state.storage.get('roomMeta')) as Record<
      string,
      unknown
    >;
    const legacyWorkerAccepts = (meta: Record<string, unknown>, password: string): boolean => {
      const storedPassword = typeof meta.roomPassword === 'string' ? meta.roomPassword : '';
      if (storedPassword && !password) return false;
      return !storedPassword || password === storedPassword;
    };

    for (const candidate of ['', '12345678', '87654321']) {
      expect(legacyWorkerAccepts(protectedMeta, candidate), candidate || '<empty>').toBe(false);
    }
    expect(legacyWorkerAccepts(passwordlessMeta, '')).toBe(true);
    expect(protectedMeta.roomPassword).toMatch(/^mxqr-pin-v2:[A-Za-z0-9_-]{43}$/);
  });

  it('restores a protected verifier after an old Worker rewrites v2 metadata as v1', async () => {
    const { state } = await createPasswordRoom();
    const current = (await state.storage.get('roomMeta')) as CurrentRoomMeta;

    // The retired Worker normalized every record to v1 before persisting an
    // unrelated host lifecycle update. Model that exact rollback round trip.
    await state.storage.put('roomMeta', {
      v: 1,
      roomSecret: current.roomSecret,
      roomPassword: current.roomPassword,
      hostPeerId: current.hostPeerId,
      hostReleaseAt: current.hostReleaseAt,
    } satisfies LegacyRoomMeta);

    const forwardFixedRoom = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    const accepted = await joinGuest(forwardFixedRoom, 'rollback-round-trip', {
      password: '12345678',
    });

    expect(accepted.closed).toBe(false);
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPassword: current.roomPassword,
      roomPasswordVerifier: current.roomPasswordVerifier,
    });
  });

  it.each(['1234567', '123456789', 'abcdefgh', '１２３４５６７８'])(
    'rejects a protected-room PIN outside the exact eight-ASCII-digit contract: %s',
    async (password) => {
      const { room } = await createPasswordRoom();

      const guest = await joinGuest(room, `invalid-pin-shape-${password.length}`, { password });

      expect(guest.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_INVALID');
    },
  );

  it('eagerly replaces a legacy plaintext PIN before admitting the host or any guest', async () => {
    const { room, state } = await createLegacyPasswordRoom();
    const migratedBeforeGuest = (await state.storage.get('roomMeta')) as Record<string, unknown>;
    expect(migratedBeforeGuest).toMatchObject({
      v: 2,
      roomPassword: expect.stringMatching(/^mxqr-pin-v2:[A-Za-z0-9_-]{43}$/),
      roomPasswordVerifier: { v: 1, algorithm: 'HMAC-SHA-256' },
    });
    expect(JSON.stringify(migratedBeforeGuest)).not.toContain('12345678');

    const rejected = await joinGuest(room, 'wrong-pin-first', { password: '87654321' });
    expect(rejected.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_INVALID');
    expect(await state.storage.get('roomMeta')).toEqual(migratedBeforeGuest);

    const accepted = await joinGuest(room, 'legacy-pin-valid', { password: '12345678' });
    expect(accepted.closed).toBe(false);
    const migrated = (await state.storage.get('roomMeta')) as Record<string, unknown>;
    expect(migrated).toMatchObject({
      v: 2,
      roomPassword: expect.stringMatching(/^mxqr-pin-v2:[A-Za-z0-9_-]{43}$/),
      roomPasswordVerifier: {
        v: 1,
        algorithm: 'HMAC-SHA-256',
        digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      },
    });
    expect(migrated.roomPassword).not.toBe('12345678');
    expect(JSON.stringify(migrated)).not.toContain('12345678');
  });

  it('makes eager legacy PIN migration durable before admitting the host', async () => {
    const state = new FakeDurableObjectState();
    await state.storage.put('roomMeta', {
      v: 1,
      roomSecret: 'secret-a',
      roomPassword: '12345678',
      hostPeerId: null,
      hostReleaseAt: 0,
    } satisfies LegacyRoomMeta);
    const originalPut = state.storage.put.bind(state.storage);
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (key === 'roomMeta' && (value as { v?: unknown })?.v === 2) {
        throw new Error('simulated PIN migration write failure');
      }
      await originalPut(key, value);
    });

    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    await room.fetch(wsRequest('123456', 'host', 'migration-retry'));
    const host = lastServer();
    const authFrame = JSON.stringify({
      type: 'host-auth',
      secret: 'secret-a',
      desiredRoomPassword: '12345678',
      pinMutationId: TEST_PIN_MUTATION_ID,
    });
    await expect(room.webSocketMessage(host, authFrame)).rejects.toThrow(
      'simulated PIN migration write failure',
    );

    expect(sent(host)).toEqual([]);
    expect(host.deserializeAttachment()).toMatchObject({ auth: 'pending', authStarted: false });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 1,
      roomPassword: '12345678',
    });

    state.storage.put = originalPut;
    await room.webSocketMessage(host, authFrame);
    expect(sent(host)[0]).toMatchObject({ type: 'peer-open' });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPasswordVerifier: { v: 1, algorithm: 'HMAC-SHA-256' },
    });
  });

  it('shares an in-flight legacy migration so maintenance cannot overwrite a newer host PIN', async () => {
    const state = new FakeDurableObjectState();
    const host = new FakeSocket();
    host.serializeAttachment({
      v: 1,
      role: 'host',
      roomId: '123456',
      peerId: 'host-1',
      secret: 'secret-a',
      auth: 'ok',
    });
    state.sockets.push(host);
    await state.storage.put('roomMeta', {
      v: 1,
      roomSecret: 'secret-a',
      roomPassword: '12345678',
      hostPeerId: 'host-1',
      hostReleaseAt: 0,
    } satisfies LegacyRoomMeta);

    vi.restoreAllMocks();
    const originalSign = crypto.subtle.sign.bind(crypto.subtle);
    let releaseFirstSign!: () => void;
    let firstSignStarted!: () => void;
    const firstSignGate = new Promise<void>((resolve) => {
      releaseFirstSign = resolve;
    });
    const enteredFirstSign = new Promise<void>((resolve) => {
      firstSignStarted = resolve;
    });
    let signCount = 0;
    vi.spyOn(crypto.subtle, 'sign').mockImplementation(
      async (algorithm: AlgorithmIdentifier, key: CryptoKey, data: BufferSource) => {
        signCount += 1;
        if (signCount === 1) {
          firstSignStarted();
          await firstSignGate;
        }
        return originalSign(algorithm, key, data);
      },
    );

    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    await enteredFirstSign;
    const pinChange = room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: '87654321',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
    let pinChangeSettled = false;
    const pinChangeObservation = pinChange.then(
      () => {
        pinChangeSettled = true;
      },
      () => {
        pinChangeSettled = true;
      },
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(signCount).toBe(1);
    expect(pinChangeSettled).toBe(false);

    releaseFirstSign();
    try {
      await Promise.all([pinChange, pinChangeObservation, state.flushWaitUntil()]);
    } finally {
      vi.restoreAllMocks();
    }
    expect(sent(host)).toContainEqual({
      type: 'room-password-result',
      mutationId: TEST_PIN_MUTATION_ID,
      applied: true,
    });

    const oldPin = await joinGuest(room, 'stale-migration-pin', { password: '12345678' });
    expect(oldPin.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_INVALID');
    const newPin = await joinGuest(room, 'newer-host-pin', { password: '87654321' });
    expect(newPin.closed).toBe(false);
  });

  it('persists a live PIN mutation fence before maintenance and fails it closed on wake', async () => {
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    };
    const room = new workerModule.MusixquareRoom(state, env);
    const host = await authenticateHost(room, 'pin-fence-host', 'pin-fence-secret');
    const mutationId = 'pin-fence-current-0001';
    const delayedMaintenance = gatedInactiveMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = delayedMaintenance.binding;

    const mutation = room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: '12345678',
        pinMutationId: mutationId,
      }),
    );

    try {
      // The attachment claim is synchronous: it exists before the first
      // maintenance await can resolve and therefore survives hibernation.
      expect(host.deserializeAttachment()).toMatchObject({
        pinConfigurationPending: true,
        pinConfigurationMutationId: mutationId,
      });
      expect(
        (room as unknown as { standardRoomPinMutationFence: string | null })
          .standardRoomPinMutationFence,
      ).toBe(mutationId);
      await delayedMaintenance.entered;

      const crashState = new FakeDurableObjectState();
      crashState.storage.data = new Map(
        [...state.storage.data.entries()].map(([key, value]) => [key, structuredClone(value)]),
      );
      const interruptedHost = new FakeSocket();
      interruptedHost.serializeAttachment(host.deserializeAttachment());
      crashState.sockets.push(interruptedHost);

      const rehydrated = new workerModule.MusixquareRoom(crashState, {
        MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      });
      await crashState.flushWaitUntil();
      expect(interruptedHost.closeEvents.at(-1)?.reason).toBe(
        'ROOM_PASSWORD_CONFIGURATION_RETRY_REQUIRED',
      );
      const staleSettingGuest = await joinGuest(rehydrated, 'pin-fence-stale-setting');
      expect(staleSettingGuest.closeEvents.at(-1)?.reason).toBe('HOST_AWAY');
    } finally {
      delayedMaintenance.release();
      await mutation;
    }
  });

  it('keeps a replacement host fence owned across a stale host PIN preclaim and release', async () => {
    const { room, state, host: previousHost } = await createHostRoom();
    await room.fetch(wsRequest('123456', 'host', 'replacement-fence-host'));
    const replacementHost = lastServer();
    const replacementMutationId = 'replacement-fence-0001';
    const staleMutationId = 'stale-host-fence-0001';

    const originalPut = state.storage.put.bind(state.storage);
    let markReplacementWriteEntered!: () => void;
    let releaseReplacementWrite!: () => void;
    const replacementWriteEntered = new Promise<void>((resolve) => {
      markReplacementWriteEntered = resolve;
    });
    const replacementWriteGate = new Promise<void>((resolve) => {
      releaseReplacementWrite = resolve;
    });
    let blockedReplacementWrite = false;
    state.storage.put = vi.fn(async (key: string, value: unknown) => {
      if (
        !blockedReplacementWrite &&
        key === 'roomMeta' &&
        (value as Partial<CurrentRoomMeta>)?.hostPeerId === 'replacement-fence-host'
      ) {
        blockedReplacementWrite = true;
        markReplacementWriteEntered();
        await replacementWriteGate;
      }
      await originalPut(key, value);
    });

    const replacementAuth = room.webSocketMessage(
      replacementHost,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '',
        pinMutationId: replacementMutationId,
      }),
    );
    await replacementWriteEntered;

    const internals = room as unknown as {
      standardRoomPinMutationFence: string | null;
      standardRoomPinMutationFenceOwner: FakeSocket | null;
    };
    expect(internals.standardRoomPinMutationFence).toBe(replacementMutationId);
    expect(internals.standardRoomPinMutationFenceOwner).toBe(replacementHost);

    // This claim is persisted on H1 for crash safety, but H1 belongs to the
    // older authority generation and must not replace H2's global fence.
    const staleMutation = room.webSocketMessage(
      previousHost,
      JSON.stringify({
        type: 'room-password-set',
        password: '',
        pinMutationId: staleMutationId,
      }),
    );
    expect(previousHost.deserializeAttachment()).toMatchObject({
      pinConfigurationPending: true,
      pinConfigurationMutationId: staleMutationId,
    });
    expect(internals.standardRoomPinMutationFence).toBe(replacementMutationId);
    expect(internals.standardRoomPinMutationFenceOwner).toBe(replacementHost);

    releaseReplacementWrite();
    await Promise.all([replacementAuth, staleMutation]);
    expect(previousHost.closeEvents.at(-1)?.reason).toBe('HOST_REPLACED');
    expect(internals.standardRoomPinMutationFence).toBe(replacementMutationId);
    expect(internals.standardRoomPinMutationFenceOwner).toBe(replacementHost);

    const prematureGuest = await joinGuest(room, 'replacement-fence-premature');
    expect(prematureGuest.closeEvents.at(-1)).toEqual({
      code: 1013,
      reason: 'ROOM_PASSWORD_MUTATION_PENDING',
    });

    await room.webSocketMessage(
      replacementHost,
      JSON.stringify({
        type: 'room-password-set',
        password: '',
        pinMutationId: replacementMutationId,
      }),
    );
    expect(internals.standardRoomPinMutationFence).toBeNull();
    expect(internals.standardRoomPinMutationFenceOwner).toBeNull();
    const admittedGuest = await joinGuest(room, 'replacement-fence-confirmed');
    expect(admittedGuest.closed).toBe(false);
  });

  it('preserves receive order when an older PIN mutation has a slower maintenance read', async () => {
    const state = new FakeDurableObjectState();
    const env: Record<string, unknown> = {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    };
    const room = new workerModule.MusixquareRoom(state, env);
    const host = await authenticateHost(room, 'ordered-pin-host', 'ordered-pin-secret');
    host.sent.length = 0;

    const delayedMaintenance = gatedInactiveMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = delayedMaintenance.binding;
    const olderMutation = room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: '11111111',
        pinMutationId: 'pin-order-older-0001',
      }),
    );
    expect(host.deserializeAttachment()).toMatchObject({
      pinConfigurationPending: true,
      pinConfigurationMutationId: 'pin-order-older-0001',
    });
    await delayedMaintenance.entered;

    const newerMaintenance = gatedInactiveMaintenanceBinding();
    env.MUSIXQUARE_SERVICE_CONTROL = newerMaintenance.binding;
    const newerMutation = room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password: '22222222',
        pinMutationId: 'pin-order-newer-0002',
      }),
    );
    expect(host.deserializeAttachment()).toMatchObject({
      pinConfigurationPending: true,
      pinConfigurationMutationId: 'pin-order-newer-0002',
    });

    delayedMaintenance.release();
    await newerMaintenance.entered;
    expect(host.deserializeAttachment()).toMatchObject({
      pinConfigurationPending: true,
      pinConfigurationMutationId: 'pin-order-newer-0002',
    });
    expect(
      (room as unknown as { standardRoomPinMutationFence: string | null })
        .standardRoomPinMutationFence,
    ).toBe('pin-order-newer-0002');
    newerMaintenance.release();
    await Promise.all([olderMutation, newerMutation]);

    expect(host.deserializeAttachment()).not.toHaveProperty('pinConfigurationPending');
    expect(
      (room as unknown as { standardRoomPinMutationFence: string | null })
        .standardRoomPinMutationFence,
    ).toBeNull();

    expect(
      sent(host)
        .filter((message) => message.type === 'room-password-result')
        .map((message) => message.mutationId),
    ).toEqual(['pin-order-older-0001', 'pin-order-newer-0002']);
    const currentPin = await joinGuest(room, 'ordered-pin-current', { password: '22222222' });
    expect(currentPin.closed).toBe(false);
    const stalePin = await joinGuest(room, 'ordered-pin-stale', { password: '11111111' });
    expect(stalePin.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_INVALID');
  });

  it('verifies the previous PIN pepper once and durably rewraps with the current key', async () => {
    const { state } = await createPasswordRoom();
    const before = (await state.storage.get('roomMeta')) as CurrentRoomMeta;

    const rotatingRoom = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER_KEYRING,
    });
    const rejected = await joinGuest(rotatingRoom, 'rotation-wrong', { password: '87654321' });
    expect(rejected.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_INVALID');
    expect(await state.storage.get('roomMeta')).toEqual(before);

    const accepted = await joinGuest(rotatingRoom, 'rotation-valid', { password: '12345678' });
    expect(accepted.closed).toBe(false);
    const rewrapped = (await state.storage.get('roomMeta')) as CurrentRoomMeta;
    expect(rewrapped.roomPasswordVerifier).toMatchObject({
      v: 1,
      algorithm: 'HMAC-SHA-256',
      digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    expect(rewrapped.roomPasswordVerifier?.digest).not.toBe(before.roomPasswordVerifier?.digest);
    expect(rewrapped.roomPassword).not.toBe(before.roomPassword);

    const currentOnlyRoom = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_NEXT_PEPPER,
    });
    const afterRetirement = await joinGuest(currentOnlyRoom, 'rotation-current-only', {
      password: '12345678',
    });
    expect(afterRetirement.closed).toBe(false);
  });

  it('fails protected Standard rooms closed when the dedicated PIN pepper is unavailable', async () => {
    const { state, host: legacyHost } = await createLegacyPasswordRoom({});

    expect(legacyHost.closeEvents.at(-1)?.reason).toBe('ROOM_SECURITY_CONFIG_UNAVAILABLE');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 1,
      roomPassword: '12345678',
      hostPeerId: null,
    });

    // Configuration failure is not corruption. Preserve the protected legacy
    // record for a later retry, then remove the plaintext before admission as
    // soon as a valid key is available.
    const recoveredRoom = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    const recoveredHost = await authenticateHost(
      recoveredRoom,
      'host-after-pepper-recovery',
      'secret-a',
      undefined,
      '12345678',
    );
    expect(recoveredHost.closed).toBe(false);
    const recoveredMeta = (await state.storage.get('roomMeta')) as Record<string, unknown>;
    expect(recoveredMeta).toMatchObject({
      v: 2,
      roomPasswordVerifier: { v: 1, algorithm: 'HMAC-SHA-256' },
    });
    expect(JSON.stringify(recoveredMeta)).not.toContain('12345678');

    const newState = new FakeDurableObjectState();
    const newRoom = new workerModule.MusixquareRoom(newState);
    const host = await authenticateHost(newRoom, 'host-without-pepper', 'secret-without-pepper');
    await expect(
      newRoom.webSocketMessage(
        host,
        JSON.stringify({
          type: 'room-password-set',
          password: '12345678',
          pinMutationId: TEST_PIN_MUTATION_ID,
        }),
      ),
    ).rejects.toThrow('STANDARD_ROOM_PIN_PEPPER_UNAVAILABLE');
    expect(host.closeEvents.at(-1)?.reason).toBe('ROOM_SECURITY_CONFIG_UNAVAILABLE');
    expect(sent(host)).toContainEqual(
      expect.objectContaining({
        type: 'room-password-result',
        mutationId: TEST_PIN_MUTATION_ID,
        applied: false,
        errorType: 'STANDARD_ROOM_PIN_PEPPER_UNAVAILABLE',
      }),
    );
    expect(await newState.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPassword: '',
      roomPasswordVerifier: null,
    });
    const failClosedGuest = await joinGuest(newRoom, 'guest-after-pin-config-failure');
    expect(failClosedGuest.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_MUTATION_PENDING');
  });

  it('rejects reuse of the account assertion secret as the Standard PIN pepper', async () => {
    const { state, host } = await createLegacyPasswordRoom({
      MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ACCOUNT_ASSERTION_SECRET,
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ACCOUNT_ASSERTION_SECRET,
    });

    expect(host.closeEvents.at(-1)?.reason).toBe('ROOM_SECURITY_CONFIG_UNAVAILABLE');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 1,
      roomPassword: '12345678',
    });
  });

  it.each([
    ['current', REMOTE_SHARE_UPLOAD_ASSERTION_CURRENT_SECRET],
    ['previous', REMOTE_SHARE_UPLOAD_ASSERTION_SECRET],
  ])(
    'rejects reuse of the Remote Share keyring %s key as the Standard PIN pepper',
    async (_keySlot, reusedSecret) => {
      const { state, host } = await createLegacyPasswordRoom({
        MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET: REMOTE_SHARE_UPLOAD_ASSERTION_KEYRING,
        MXQR_STANDARD_ROOM_PIN_PEPPER: reusedSecret,
      });

      expect(host.closeEvents.at(-1)?.reason).toBe('ROOM_SECURITY_CONFIG_UNAVAILABLE');
      expect(await state.storage.get('roomMeta')).toMatchObject({
        v: 1,
        roomPassword: '12345678',
      });
    },
  );

  it.each([
    ['null', null],
    ['scalar', 42],
    ['missing-password', { v: 1, roomSecret: 'secret-a', hostPeerId: null, hostReleaseAt: 0 }],
    [
      'non-string-room-secret',
      {
        v: 1,
        roomSecret: 123,
        roomPassword: '',
        hostPeerId: null,
        hostReleaseAt: 0,
      },
    ],
    [
      'empty-room-secret',
      {
        v: 1,
        roomSecret: '',
        roomPassword: '',
        hostPeerId: null,
        hostReleaseAt: 0,
      },
    ],
    [
      'invalid-host-peer-id',
      {
        v: 1,
        roomSecret: 'secret-a',
        roomPassword: '',
        hostPeerId: 42,
        hostReleaseAt: 0,
      },
    ],
    [
      'invalid-host-release-at',
      {
        v: 1,
        roomSecret: 'secret-a',
        roomPassword: '',
        hostPeerId: null,
        hostReleaseAt: -1,
      },
    ],
    [
      'non-string-password',
      {
        v: 1,
        roomSecret: 'secret-a',
        roomPassword: 12345678,
        hostPeerId: null,
        hostReleaseAt: 0,
      },
    ],
    [
      'ambiguous-security-fields',
      {
        v: 1,
        roomSecret: 'secret-a',
        roomPassword: '',
        roomPasswordVerifier: {
          v: 1,
          algorithm: 'HMAC-SHA-256',
          digest: 'A'.repeat(43),
        },
        hostPeerId: null,
        hostReleaseAt: 0,
      },
    ],
  ])('keeps malformed Standard room metadata fail-closed: %s', async (label, malformedMeta) => {
    const state = new FakeDurableObjectState();
    await state.storage.put('roomMeta', malformedMeta);
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    const host = await authenticateHost(room, `host-malformed-${label}`, 'secret-a');

    expect(host.closeEvents.at(-1)?.reason).toBe('ROOM_STATE_INVALID');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPassword: expect.stringMatching(/^mxqr-pin-invalid:[A-Za-z0-9_-]{43}$/),
      roomPasswordVerifier: {
        v: 0,
        algorithm: 'INVALID',
        digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      },
    });
  });

  it('recovers malformed current-schema metadata after one host reclaim grace window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-26T00:00:00.000Z'));
    const startedAt = Date.now();
    const state = new FakeDurableObjectState();
    await state.storage.put('roomMeta', {
      v: 2,
      roomSecret: 'secret-corrupt',
      roomPassword: '',
      roomPasswordVerifier: null,
      hostPeerId: null,
      hostReleaseAt: 0,
      ambiguousFutureField: true,
    });
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });

    const rejected = await authenticateHost(room, 'host-before-quarantine-grace', 'secret-new');
    expect(rejected.closeEvents.at(-1)?.reason).toBe('ROOM_STATE_INVALID');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      hostPeerId: null,
      hostReleaseAt: startedAt + 120_000,
      roomPasswordVerifier: { v: 0, algorithm: 'INVALID' },
    });

    vi.setSystemTime(startedAt + 120_001);
    const reclaimed = await authenticateHost(room, 'host-after-quarantine-grace', 'secret-new');
    expect(reclaimed.closed).toBe(false);
    expect(sent(reclaimed)[0]).toMatchObject({ type: 'peer-open', roomId: '123456' });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomSecret: 'secret-new',
      hostPeerId: 'host-after-quarantine-grace',
      hostReleaseAt: 0,
      roomPassword: '',
      roomPasswordVerifier: null,
    });
  });

  it.each(['already-expired', 'effectively-unbounded'] as const)(
    'replaces an untrusted malformed quarantine deadline with one bounded grace: %s',
    async (deadlineShape) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-26T00:30:00.000Z'));
      const now = Date.now();
      const state = new FakeDurableObjectState();
      await state.storage.put('roomMeta', {
        v: 2,
        roomSecret: 'secret-corrupt-deadline',
        roomPassword: '',
        roomPasswordVerifier: null,
        hostPeerId: null,
        hostReleaseAt: deadlineShape === 'already-expired' ? now - 1 : Number.MAX_VALUE,
        malformedExtraField: true,
      });
      const room = new workerModule.MusixquareRoom(state, {
        MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      });

      const rejected = await authenticateHost(
        room,
        `host-untrusted-deadline-${deadlineShape}`,
        'secret-new',
      );

      expect(rejected.closeEvents.at(-1)?.reason).toBe('ROOM_STATE_INVALID');
      expect(await state.storage.get('roomMeta')).toMatchObject({
        v: 2,
        hostPeerId: null,
        hostReleaseAt: now + 120_000,
        roomPasswordVerifier: { v: 0, algorithm: 'INVALID' },
      });
    },
  );

  it('rejects but never rewrites a future room metadata schema', async () => {
    const state = new FakeDurableObjectState();
    const futureMeta = {
      v: 3,
      roomSecret: 'future-secret',
      roomPassword: 'future-owned-format',
      hostPeerId: null,
      hostReleaseAt: 0,
      futureVerifier: { version: 7, opaque: 'preserve-exactly' },
    };
    await state.storage.put('roomMeta', futureMeta);
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });

    const rejected = await authenticateHost(room, 'host-future-schema', 'future-secret');

    expect(rejected.closeEvents.at(-1)?.reason).toBe('STANDARD_ROOM_PROTOCOL_UPGRADED');
    await room.webSocketClose(rejected);
    await room.alarm();
    expect(await state.storage.get('roomMeta')).toEqual(futureMeta);
  });

  it('revokes hibernated Standard sockets before relaying against a future room schema', async () => {
    const state = new FakeDurableObjectState();
    const host = new FakeSocket();
    const guest = new FakeSocket();
    host.serializeAttachment({
      v: 1,
      role: 'host',
      roomId: '123456',
      peerId: 'future-host',
      secret: 'future-secret',
      auth: 'ok',
    });
    guest.serializeAttachment({
      v: 1,
      role: 'guest',
      roomId: '123456',
      peerId: 'future-guest',
      auth: 'ok',
    });
    state.sockets.push(host, guest);
    const futureMeta = {
      v: 3,
      roomSecret: 'future-secret',
      roomPassword: 'future-owned-format',
      hostPeerId: 'future-host',
      hostReleaseAt: 0,
      futureAuthority: { revision: 7 },
    };
    await state.storage.put('roomMeta', futureMeta);

    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'must-not-relay' },
      }),
    );

    expect(host.closeEvents.at(-1)).toEqual({
      code: 1012,
      reason: 'STANDARD_ROOM_PROTOCOL_UPGRADED',
    });
    expect(guest.closeEvents.at(-1)).toEqual({
      code: 1012,
      reason: 'STANDARD_ROOM_PROTOCOL_UPGRADED',
    });
    expect(sent(host)).toEqual([]);
    expect(await state.storage.get('roomMeta')).toEqual(futureMeta);
  });

  it.each(['close', 'alarm'] as const)(
    'fences a hibernated Standard %s event behind future-schema validation',
    async (event) => {
      const state = new FakeDurableObjectState();
      const host = new FakeSocket();
      const guest = new FakeSocket();
      host.serializeAttachment({
        v: 1,
        role: 'host',
        roomId: '123456',
        peerId: 'future-host',
        secret: 'future-secret',
        auth: 'ok',
        identityExpiresAt: Date.now() - 1,
      });
      guest.serializeAttachment({
        v: 1,
        role: 'guest',
        roomId: '123456',
        peerId: 'future-guest',
        auth: 'ok',
        identityExpiresAt: Date.now() - 1,
      });
      state.sockets.push(host, guest);
      const futureMeta = {
        v: 3,
        roomSecret: 'future-secret',
        roomPassword: 'future-owned-format',
        hostPeerId: 'future-host',
        hostReleaseAt: 0,
        futureAuthority: { revision: 8 },
      };
      const bindings = {
        v: 1,
        entries: [
          {
            peerId: 'future-guest',
            secretHash: 'A'.repeat(43),
            updatedAt: 1,
          },
        ],
      };
      await state.storage.put('roomMeta', futureMeta);
      await state.storage.put('guestReconnectBindings', bindings);
      const room = new workerModule.MusixquareRoom(state, {
        MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      });

      if (event === 'close') await room.webSocketClose(guest);
      else await room.alarm();

      expect(host.closeEvents.at(-1)?.reason).toBe('STANDARD_ROOM_PROTOCOL_UPGRADED');
      expect(guest.closeEvents.at(-1)?.reason).toBe('STANDARD_ROOM_PROTOCOL_UPGRADED');
      expect(sent(host)).toEqual([]);
      expect(sent(guest)).toEqual([]);
      expect(await state.storage.get('roomMeta')).toEqual(futureMeta);
      expect(await state.storage.get('guestReconnectBindings')).toEqual(bindings);
    },
  );

  it('uses an unguessable quarantine lock and restores quarantine after a legacy rewrite', async () => {
    const quarantine = async () => {
      const state = new FakeDurableObjectState();
      await state.storage.put('roomMeta', null);
      const room = new workerModule.MusixquareRoom(state, {
        MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      });
      const host = await authenticateHost(
        room,
        `host-quarantine-${crypto.randomUUID()}`,
        'secret-a',
      );
      expect(host.closeEvents.at(-1)?.reason).toBe('ROOM_STATE_INVALID');
      return { state, meta: (await state.storage.get('roomMeta')) as CurrentRoomMeta };
    };

    const first = await quarantine();
    const second = await quarantine();
    expect(first.meta.roomPassword).toMatch(/^mxqr-pin-invalid:[A-Za-z0-9_-]{43}$/);
    expect(first.meta.roomPassword).not.toBe(second.meta.roomPassword);

    const legacyWorkerAccepts = (password: string): boolean =>
      !first.meta.roomPassword || password === first.meta.roomPassword;
    for (const predictableCandidate of [
      '',
      '12345678',
      'mxqr-pin-v2:invalid',
      'mxqr-pin-invalid:invalid',
    ]) {
      expect(legacyWorkerAccepts(predictableCandidate), predictableCandidate || '<empty>').toBe(
        false,
      );
    }

    await first.state.storage.put('roomMeta', {
      v: 1,
      roomSecret: first.meta.roomSecret,
      roomPassword: first.meta.roomPassword,
      hostPeerId: first.meta.hostPeerId,
      hostReleaseAt: first.meta.hostReleaseAt,
    } satisfies LegacyRoomMeta);
    const forwardFixedRoom = new workerModule.MusixquareRoom(first.state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    const forwardHost = await authenticateHost(
      forwardFixedRoom,
      'host-quarantine-forward-fix',
      'secret-a',
    );

    expect(forwardHost.closeEvents.at(-1)?.reason).toBe('ROOM_STATE_INVALID');
    expect(await first.state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPassword: first.meta.roomPassword,
      roomPasswordVerifier: first.meta.roomPasswordVerifier,
      hostPeerId: null,
      hostReleaseAt: expect.any(Number),
    });
  });

  it('does not recreate a live protected room as passwordless when metadata disappears', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-26T01:00:00.000Z'));
    const startedAt = Date.now();
    const { state } = await createPasswordRoom();
    await state.storage.delete('roomMeta');

    const rehydratedRoom = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    const rehydratedHost = state.sockets.find(
      (socket) =>
        (socket.deserializeAttachment() as { role?: unknown } | null)?.role === 'host' &&
        !socket.closed,
    );
    expect(rehydratedHost).toBeDefined();
    const sentBeforeClear = sent(rehydratedHost!).length;
    await rehydratedRoom.webSocketMessage(
      rehydratedHost!,
      JSON.stringify({
        type: 'room-password-set',
        password: '',
        pinMutationId: 'missing-meta-pin-clear-0001',
      }),
    );
    expect(sent(rehydratedHost!).slice(sentBeforeClear)).not.toContainEqual(
      expect.objectContaining({ type: 'room-password-result', applied: true }),
    );
    const guest = await joinGuest(rehydratedRoom, 'missing-live-room-meta', {
      password: '12345678',
    });

    expect(guest.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_INVALID');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPassword: expect.stringMatching(/^mxqr-pin-invalid:[A-Za-z0-9_-]{43}$/),
      roomPasswordVerifier: {
        v: 0,
        algorithm: 'INVALID',
        digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      },
    });

    await rehydratedRoom.webSocketClose(rehydratedHost!);
    expect(await state.storage.get('roomMeta')).toMatchObject({
      hostPeerId: null,
      hostReleaseAt: startedAt + 120_000,
      roomPasswordVerifier: { v: 0, algorithm: 'INVALID' },
    });
    vi.setSystemTime(startedAt + 120_001);
    const recoveredHost = await authenticateHost(
      rehydratedRoom,
      'host-after-missing-meta-grace',
      'secret-after-missing-meta',
    );
    expect(recoveredHost.closed).toBe(false);
    expect(sent(recoveredHost)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('treats malformed v2 PIN verifier state as protected and fails it closed', async () => {
    const state = new FakeDurableObjectState();
    await state.storage.put('roomMeta', {
      v: 2,
      roomSecret: 'secret-a',
      roomPasswordVerifier: {
        v: 1,
        algorithm: 'HMAC-SHA-256',
        digest: 'malformed',
      },
      hostPeerId: null,
      hostReleaseAt: 0,
    });
    const room = new workerModule.MusixquareRoom(state, {
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
    });
    const host = await authenticateHost(room, 'host-1', 'secret-a');

    expect(host.closeEvents.at(-1)?.reason).toBe('ROOM_STATE_INVALID');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      v: 2,
      roomPassword: expect.stringMatching(/^mxqr-pin-invalid:[A-Za-z0-9_-]{43}$/),
      roomPasswordVerifier: {
        v: 0,
        algorithm: 'INVALID',
        digest: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      },
    });
  });

  it('keeps password-protected guests pending until valid guest-auth', async () => {
    const { room } = await createPasswordRoom();

    await room.fetch(wsRequest('123456', 'guest', 'guest-1'));
    const guest = lastServer();

    expect(sent(guest)).toEqual([]);
    expect(guest.deserializeAttachment()).toMatchObject({
      v: 1,
      role: 'guest',
      roomId: '123456',
      peerId: 'guest-1',
      auth: 'pending',
    });

    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'guest-auth',
        password: '12345678',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    expect(guest.deserializeAttachment()).toMatchObject({
      v: 1,
      role: 'guest',
      roomId: '123456',
      peerId: 'guest-1',
      auth: 'ok',
      guestMessageTokens: 119,
      guestMessageUpdatedAt: expect.any(Number),
    });
    expect(sent(guest)[0]).toEqual({ type: 'peer-open', peerId: 'guest-1', roomId: '123456' });
  });

  it('does not evict an accepted password-room guest before replacement auth succeeds', async () => {
    const { room } = await createPasswordRoom();
    const original = await joinGuest(room, 'guest-1', { password: '12345678' });

    await room.fetch(wsRequest('123456', 'guest', 'guest-1'));
    const replacement = lastServer();
    await room.webSocketMessage(
      replacement,
      JSON.stringify({
        type: 'guest-auth',
        password: 'wrong-password',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    expect(replacement.closeEvents.at(-1)?.reason).toBe('ROOM_PASSWORD_INVALID');
    expect(original.closed).toBe(false);
  });

  it('returns existing password auth errors for missing, invalid, and expired auth', async () => {
    const { room } = await createPasswordRoom();

    await room.fetch(wsRequest('123456', 'guest', 'missing'));
    const missing = lastServer();
    await room.webSocketMessage(
      missing,
      JSON.stringify({
        type: 'guest-auth',
        password: '',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    await room.fetch(wsRequest('123456', 'guest', 'invalid'));
    const invalid = lastServer();
    await room.webSocketMessage(
      invalid,
      JSON.stringify({
        type: 'guest-auth',
        password: 'bad',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    await room.fetch(wsRequest('123456', 'guest', 'expired'));
    const expired = lastServer();
    expired.serializeAttachment({
      ...(expired.deserializeAttachment() as Record<string, unknown>),
      authDeadline: Date.now() - 1,
    });
    await room.webSocketMessage(
      expired,
      JSON.stringify({
        type: 'guest-auth',
        password: '12345678',
        reconnectSecret: DEFAULT_RECONNECT_SECRET,
      }),
    );

    expect(sent(missing).at(-1)).toEqual({
      type: 'error',
      errorType: 'room-password-required',
      message: 'ROOM_PASSWORD_REQUIRED',
    });
    expect(sent(invalid).at(-1)).toEqual({
      type: 'error',
      errorType: 'room-password-invalid',
      message: 'ROOM_PASSWORD_INVALID',
    });
    expect(sent(expired).at(-1)).toEqual({
      type: 'error',
      errorType: 'room-password-auth-timeout',
      message: 'ROOM_PASSWORD_AUTH_TIMEOUT',
    });
  });

  it('sweeps an expired pending host without disturbing a later valid claim', async () => {
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);
    await room.fetch(wsRequest('123456', 'host', 'silent-host'));
    const silent = lastServer();
    silent.serializeAttachment({
      ...(silent.deserializeAttachment() as Record<string, unknown>),
      authDeadline: Date.now() - 1,
    });

    await room.alarm();

    expect(silent.closeEvents.at(-1)?.reason).toBe('host auth timeout (sweep)');
    await room.fetch(wsRequest('123456', 'host', 'valid-host'));
    const valid = lastServer();
    await room.webSocketMessage(
      valid,
      JSON.stringify({
        type: 'host-auth',
        secret: 'valid-host-secret',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
    expect(valid.closed).toBe(false);
    expect(sent(valid)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('sweeps an expired pending guest via the DO alarm with no further messages', async () => {
    const { room } = await createPasswordRoom();

    await room.fetch(wsRequest('123456', 'guest', 'silent-guest'));
    const guest = lastServer();

    // Expire a silent guest without delivering another message; the alarm must
    // enforce the authentication deadline independently of socket traffic.
    guest.serializeAttachment({
      ...(guest.deserializeAttachment() as Record<string, unknown>),
      authDeadline: Date.now() - 1,
    });

    await room.alarm();

    expect(guest.closed).toBe(true);
    expect(guest.closeEvents.at(-1)).toMatchObject({ reason: 'auth timeout (sweep)' });
  });

  it('rehydrates host and guest indexes from WebSocket attachments', async () => {
    const state = new FakeDurableObjectState();
    const host = new FakeSocket();
    const guest = new FakeSocket();
    host.serializeAttachment({
      v: 1,
      role: 'host',
      roomId: '123456',
      peerId: 'host-1',
      secret: 'secret-a',
      auth: 'ok',
    });
    guest.serializeAttachment({
      v: 1,
      role: 'guest',
      roomId: '123456',
      peerId: 'guest-1',
      auth: 'ok',
    });
    state.sockets.push(host, guest);
    await state.storage.put('roomMeta', {
      v: 1,
      roomSecret: 'secret-a',
      roomPassword: '',
      hostPeerId: 'host-1',
      hostReleaseAt: 0,
    } satisfies RoomMeta);

    const room = new workerModule.MusixquareRoom(state);
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'signal-offer',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        sdp: { type: 'offer', sdp: 'x' },
      }),
    );

    expect(sent(host).at(-1)).toEqual({
      type: 'signal-offer',
      from: 'guest-1',
      negotiationId: NEGOTIATION_ID,
      sdp: { type: 'offer', sdp: 'x' },
    });
  });

  it('stores host release deadline and lazily allows different-secret reclaim after grace', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const { room, state, host } = await createHostRoom();

    await room.webSocketClose(host);
    const releasedMeta = (await state.storage.get('roomMeta')) as RoomMeta;
    expect(releasedMeta).toMatchObject({
      roomSecret: 'secret-a',
      hostPeerId: null,
      hostReleaseAt: Date.now() + 120_000,
    });

    const rejected = await authenticateHost(room, 'host-2', 'secret-b');
    expect(sent(rejected).at(-1)).toEqual({
      type: 'error',
      errorType: 'id-taken',
      message: 'ROOM_ALREADY_ACTIVE',
    });

    vi.setSystemTime(new Date('2026-05-16T00:02:01.000Z'));
    const reclaimed = await authenticateHost(room, 'host-3', 'secret-b');
    expect(sent(reclaimed)).toContainEqual(
      expect.objectContaining({
        type: 'peer-open',
        peerId: '123456',
        roomId: '123456',
      }),
    );
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'secret-b',
      hostPeerId: 'host-3',
      hostReleaseAt: 0,
    });
  });

  it('lets a current first-frame host claim the room as its prior epoch expires', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const { room, state, host } = await createHostRoom();

    await room.webSocketClose(host);
    vi.setSystemTime(new Date('2026-05-16T00:02:01.000Z'));
    await room.fetch(wsRequest('123456', 'host', 'host-frame-after-grace'));
    const reclaimed = lastServer();

    await room.webSocketMessage(
      reclaimed,
      JSON.stringify({
        type: 'host-auth',
        secret: 'frame-secret-after-grace',
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );

    expect(reclaimed.closed).toBe(false);
    expect(sent(reclaimed)[0]).toMatchObject({ type: 'peer-open', roomId: '123456' });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: 'frame-secret-after-grace',
      hostPeerId: 'host-frame-after-grace',
      hostReleaseAt: 0,
    });
  });

  it('clears host-only room secrets with an alarm after reconnect grace', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const { room, state, host } = await createPasswordRoom();

    await room.webSocketClose(host);
    expect(state.storage.alarmTime).toBe(Date.now() + 120_000);

    vi.advanceTimersByTime(120_000);
    await room.alarm();

    expect(await state.storage.get('roomMeta')).toEqual({
      v: 2,
      roomSecret: null,
      roomPassword: '',
      roomPasswordVerifier: null,
      hostPeerId: null,
      hostReleaseAt: 0,
    });
    expect(state.storage.alarmTime).toBeNull();
  });

  it('closes prior-epoch guests when host reconnect grace expires', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const { room, state, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');

    await room.webSocketClose(host);
    expect(await state.storage.get('guestReconnectBindings')).toMatchObject({
      entries: [{ peerId: 'guest-1' }],
    });
    vi.advanceTimersByTime(120_000);
    await room.alarm();

    expect(guest.closed).toBe(true);
    expect(guest.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'ROOM_EXPIRED' });
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: null,
      hostReleaseAt: 0,
    });
    expect(await state.storage.get('guestReconnectBindings')).toEqual({ v: 1, entries: [] });

    await authenticateHost(room, 'host-2', 'secret-b');
    const newEpochGuest = await joinGuest(room, 'guest-1', {
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(newEpochGuest.closed).toBe(false);
    expect(sent(newEpochGuest)[0]).toMatchObject({ type: 'peer-open' });
  });

  it('shares one alarm between pending auth timeout and host metadata cleanup', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const startedAt = Date.now();
    const { room, state, host } = await createPasswordRoom();

    await room.fetch(wsRequest('123456', 'guest', 'silent-guest'));
    const guest = lastServer();
    await state.flushWaitUntil();
    expect(state.storage.alarmTime).toBe(startedAt + 11_000);

    await room.webSocketClose(host);
    expect(state.storage.alarmTime).toBe(startedAt + 11_000);

    vi.setSystemTime(startedAt + 12_000);
    await room.alarm();
    expect(guest.closed).toBe(true);
    expect(state.storage.alarmTime).toBe(startedAt + 120_000);

    vi.setSystemTime(startedAt + 120_000);
    await room.alarm();
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomSecret: null,
      roomPassword: '',
      roomPasswordVerifier: null,
      hostReleaseAt: 0,
    });
    expect(state.storage.alarmTime).toBeNull();
  });

  it('surfaces transient alarm storage failures, arms a durable retry, and later converges', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-16T00:00:00.000Z'));
    const now = Date.now();
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state);
    await room.fetch(wsRequest('123456', 'host', 'alarm-retry-host'));
    await state.flushWaitUntil();
    const internal = room as unknown as { scheduleMaintenanceAlarm(): Promise<void> };
    const authDeadlineAlarm = now + 11_000;
    expect(state.storage.alarmTime).toBe(authDeadlineAlarm);

    const originalGetAlarm = state.storage.getAlarm.bind(state.storage);
    let failGetOnce = true;
    state.storage.getAlarm = vi.fn(async () => {
      if (failGetOnce) {
        failGetOnce = false;
        throw new Error('transient getAlarm failure');
      }
      return originalGetAlarm();
    });
    await expect(internal.scheduleMaintenanceAlarm()).rejects.toThrow('transient getAlarm failure');
    expect(state.storage.alarmTime).toBe(now + 100);
    await internal.scheduleMaintenanceAlarm();
    expect(state.storage.alarmTime).toBe(authDeadlineAlarm);

    const originalSetAlarm = state.storage.setAlarm.bind(state.storage);
    state.storage.alarmTime = null;
    let failSetOnce = true;
    state.storage.setAlarm = vi.fn(async (time: number) => {
      if (failSetOnce) {
        failSetOnce = false;
        throw new Error('transient setAlarm failure');
      }
      return originalSetAlarm(time);
    });
    await expect(internal.scheduleMaintenanceAlarm()).rejects.toThrow('transient setAlarm failure');
    expect(state.storage.alarmTime).toBe(now + 100);
    await internal.scheduleMaintenanceAlarm();
    expect(state.storage.alarmTime).toBe(authDeadlineAlarm);

    const idleState = new FakeDurableObjectState();
    const idleRoom = new workerModule.MusixquareRoom(idleState) as unknown as {
      scheduleMaintenanceAlarm(): Promise<void>;
    };
    idleState.storage.alarmTime = now + 5_000;
    const originalDeleteAlarm = idleState.storage.deleteAlarm.bind(idleState.storage);
    let failDeleteOnce = true;
    idleState.storage.deleteAlarm = vi.fn(async () => {
      if (failDeleteOnce) {
        failDeleteOnce = false;
        throw new Error('transient deleteAlarm failure');
      }
      return originalDeleteAlarm();
    });
    await expect(idleRoom.scheduleMaintenanceAlarm()).rejects.toThrow(
      'transient deleteAlarm failure',
    );
    expect(idleState.storage.alarmTime).toBe(now + 100);
    await idleRoom.scheduleMaintenanceAlarm();
    expect(idleState.storage.alarmTime).toBeNull();
  });

  it('reports the aggregate failure when background alarm sync and durable retry both fail', async () => {
    const state = new FakeDurableObjectState();
    state.storage.getAlarm = vi.fn(async () => {
      throw new Error('alarm read unavailable');
    });
    state.storage.setAlarm = vi.fn(async () => {
      throw new Error('alarm retry write unavailable');
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const room = new workerModule.MusixquareRoom(state);

    await room.fetch(wsRequest('123456', 'host', 'background-alarm-double-failure'));
    await state.flushWaitUntil();

    const backgroundFailure = log.mock.calls.find(
      ([message, record]) =>
        message === '[SignalingDiagnostic]' && record.errorType === 'AggregateError',
    )?.[1];
    expect(backgroundFailure).toMatchObject({
      objectKind: 'room',
      operation: 'maintenance_alarm',
      disposition: 'handled',
      errorType: 'AggregateError',
      related: [
        expect.objectContaining({ errorType: 'Error', errorCode: 'unknown' }),
        expect.objectContaining({ errorType: 'Error', errorCode: 'unknown' }),
      ],
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('unavailable');
    expect(state.storage.alarmTime).toBeNull();
    log.mockRestore();
  });

  it('does not use non-hibernatable WebSocket or timer APIs', async () => {
    const source = await readFile(resolve(process.cwd(), 'cloudflare/signaling-worker.ts'), 'utf8');

    expect(source).not.toContain('server.accept(');
    expect(source).not.toContain('addEventListener(');
    expect(source).not.toContain('setTimeout(');
    expect(source).toContain('acceptWebSocket(');
  });
});

describe('Standard-room PIN membership and wrong-PIN limit', () => {
  const MEMBERSHIP_KEY = 'standard-room-pin-membership-v1';
  const FAILURES_KEY = 'standard-room-pin-failures-v1';
  const STALE_PIN = '12345678';
  let mutationCounter = 0;

  type MembershipRecord = {
    v: 1;
    roomSecretHash: string;
    verifierDigest: string;
    kept: Array<{ peerId: string; secretHash: string }>;
  };

  function nextMutationId(): string {
    mutationCounter += 1;
    return `membership-mutation-${String(mutationCounter).padStart(16, '0')}`;
  }

  function guestRequest(peerId: string, ip?: string): Request {
    return requestLike(
      `https://signal.example.test/api/rooms/123456/ws?role=guest&peerId=${peerId}`,
      { Upgrade: 'websocket', ...(ip ? { 'CF-Connecting-IP': ip } : {}) },
    );
  }

  async function joinFrom(
    room: InstanceType<WorkerModule['MusixquareRoom']>,
    peerId: string,
    options: { password?: string; reconnectSecret?: string; ip?: string } = {},
  ): Promise<FakeSocket> {
    await room.fetch(guestRequest(peerId, options.ip));
    const guest = lastServer();
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'guest-auth',
        password: options.password ?? '',
        reconnectSecret: options.reconnectSecret ?? DEFAULT_RECONNECT_SECRET,
      }),
    );
    return guest;
  }

  async function setPin(
    room: InstanceType<WorkerModule['MusixquareRoom']>,
    host: FakeSocket,
    password: string,
    membership: Record<string, unknown> = {},
    mutationId = nextMutationId(),
  ): Promise<Record<string, unknown> | undefined> {
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'room-password-set',
        password,
        pinMutationId: mutationId,
        ...membership,
      }),
    );
    return sent(host)
      .filter(
        (message) => message.type === 'room-password-result' && message.mutationId === mutationId,
      )
      .at(-1);
  }

  function keep(...peerIds: string[]): Record<string, unknown> {
    return { existingParticipants: 'keep_present', keptPeerIds: peerIds };
  }

  function admitted(socket: FakeSocket): boolean {
    return !socket.closed && sent(socket)[0]?.type === 'peer-open';
  }

  function closeReason(socket: FakeSocket): string | undefined {
    return socket.closeEvents.at(-1)?.reason;
  }

  async function dropSignaling(
    room: InstanceType<WorkerModule['MusixquareRoom']>,
    socket: FakeSocket,
  ): Promise<void> {
    socket.close(1006, 'network');
    await room.webSocketClose(socket);
  }

  function reopen(state: FakeDurableObjectState, pepper = STANDARD_ROOM_PIN_PEPPER) {
    return new workerModule.MusixquareRoom(state, { MXQR_STANDARD_ROOM_PIN_PEPPER: pepper });
  }

  async function membershipRecord(state: FakeDurableObjectState): Promise<MembershipRecord> {
    return (await state.storage.get(MEMBERSHIP_KEY)) as MembershipRecord;
  }

  it('advertises no membership marker on the host or guest peer-open', async () => {
    // Old-version removal train 3 (survey OV-F08). Since train 2 (OV-A19) the
    // App sends the membership choice without reading a marker.
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'guest-1');
    expect([sent(host)[0], sent(guest)[0]]).toEqual([
      {
        type: 'peer-open',
        peerId: '123456',
        roomId: '123456',
        roomPasswordMutationId: TEST_PIN_MUTATION_ID,
        roomPasswordApplied: true,
      },
      { type: 'peer-open', peerId: 'guest-1', roomId: '123456' },
    ]);
  });

  it('keeps chosen guests across a change with their old PIN and their reconnect secret', async () => {
    const { room, state, host } = await createPasswordRoom();
    const kept = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    const other = await joinGuest(room, 'other-guest', {
      password: STALE_PIN,
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });

    const result = await setPin(room, host, '87654321', keep('kept-guest', 'never-bound'));
    expect(result).toEqual({
      type: 'room-password-result',
      mutationId: expect.any(String),
      applied: true,
      existingParticipants: 'keep_present',
    });
    expect(kept.closed).toBe(false);
    expect(other.closed).toBe(false);
    const record = await membershipRecord(state);
    expect(record).toEqual({
      v: 1,
      roomSecretHash: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      verifierDigest: ((await state.storage.get('roomMeta')) as CurrentRoomMeta)
        .roomPasswordVerifier?.digest,
      kept: [{ peerId: 'kept-guest', secretHash: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) }],
    });

    await dropSignaling(room, kept);
    const keptReconnect = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    expect(admitted(keptReconnect)).toBe(true);

    await dropSignaling(room, other);
    const otherReconnect = await joinGuest(room, 'other-guest', {
      password: STALE_PIN,
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(closeReason(otherReconnect)).toBe('ROOM_PASSWORD_INVALID');

    const impostor = await joinGuest(room, 'kept-guest', {
      password: STALE_PIN,
      reconnectSecret: RECENT_RECONNECT_SECRET,
    });
    expect(closeReason(impostor)).toBe('ROOM_PASSWORD_INVALID');
    const impostorWithNewPin = await joinGuest(room, 'kept-guest', {
      password: '87654321',
      reconnectSecret: RECENT_RECONNECT_SECRET,
    });
    expect(closeReason(impostorWithNewPin)).toBe('GUEST_RECONNECT_DENIED');
    expect(admitted(keptReconnect)).toBe(true);

    const neverBound = await joinGuest(room, 'never-bound', { password: STALE_PIN });
    expect(closeReason(neverBound)).toBe('ROOM_PASSWORD_INVALID');
  });

  it('keeps the exemption beyond the reconnect-binding lifetime with the same secret', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-11T00:00:00.000Z'));
    const { room, state, host } = await createPasswordRoom();
    const kept = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    await setPin(room, host, '87654321', keep('kept-guest'));
    await dropSignaling(room, kept);

    vi.setSystemTime(Date.now() + 6 * 60_000);
    const late = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    expect(admitted(late)).toBe(true);
    expect(await state.storage.get('guestReconnectBindings')).toMatchObject({
      entries: [expect.objectContaining({ peerId: 'kept-guest' })],
    });
  });

  it('carries a kept device into the next keep change after its binding expired', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-11T00:00:00.000Z'));
    const { room, state, host } = await createPasswordRoom();
    const kept = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    await setPin(room, host, '87654321', keep('kept-guest'));
    const first = await membershipRecord(state);
    // Its signaling socket stays down past the reconnect window while its data
    // channel lives, so the host still lists it at the next change.
    await dropSignaling(room, kept);
    vi.setSystemTime(Date.now() + 6 * 60_000);

    await setPin(room, host, '24681357', keep('kept-guest'));
    const second = await membershipRecord(state);
    expect(second.kept).toEqual(first.kept);
    expect(second.verifierDigest).not.toBe(first.verifierDigest);
    expect(admitted(await joinGuest(room, 'kept-guest', { password: STALE_PIN }))).toBe(true);
    const impostor = await joinGuest(room, 'kept-guest', {
      password: STALE_PIN,
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(closeReason(impostor)).toBe('ROOM_PASSWORD_INVALID');
  });

  it('carries nothing from a kept set that no longer exempts anyone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-11T00:00:00.000Z'));
    const { room, state, host } = await createPasswordRoom();
    const kept = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    await setPin(room, host, '87654321', keep('kept-guest'));
    const record = await membershipRecord(state);
    await dropSignaling(room, kept);
    vi.setSystemTime(Date.now() + 6 * 60_000);

    for (const stale of [
      { ...record, roomSecretHash: 'A'.repeat(43) },
      { ...record, verifierDigest: 'A'.repeat(43) },
    ]) {
      await state.storage.put(MEMBERSHIP_KEY, stale);
      const reopened = reopen(state);
      const reclaimed = await authenticateHost(
        reopened,
        'host-1',
        'secret-a',
        undefined,
        '87654321',
      );
      expect(sent(reclaimed)[0]).toMatchObject({ type: 'peer-open' });
      await state.storage.put(MEMBERSHIP_KEY, stale);
      await setPin(reopened, reclaimed, '24681357', keep('kept-guest'));
      expect(await state.storage.get(MEMBERSHIP_KEY)).toBeUndefined();
      await setPin(reopened, reclaimed, '87654321');
    }
  });

  it('lets kept guests of an open room reconnect without a PIN after the first enable', async () => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'open-guest');

    const result = await setPin(room, host, '24681357', keep('open-guest'));
    expect(result).toMatchObject({ applied: true, existingParticipants: 'keep_present' });

    await dropSignaling(room, guest);
    expect(admitted(await joinGuest(room, 'open-guest', { password: '' }))).toBe(true);
    const stranger = await joinGuest(room, 'stranger', {
      password: '',
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(closeReason(stranger)).toBe('ROOM_PASSWORD_REQUIRED');
  });

  it('stores no record when no kept device has a reconnect binding', async () => {
    const { room, state, host } = await createPasswordRoom();
    const result = await setPin(room, host, '87654321', keep());
    expect(result).toMatchObject({ applied: true, existingParticipants: 'keep_present' });
    const unbound = await setPin(room, host, '11223344', keep('ghost'));
    expect(unbound).toMatchObject({ applied: true, existingParticipants: 'keep_present' });
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeUndefined();
  });

  it('voids the kept set on a later change, on disable and on a room epoch reset', async () => {
    const { room, state, host } = await createPasswordRoom();
    const guest = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    await setPin(room, host, '87654321', keep('kept-guest'));
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeDefined();

    const legacy = await setPin(room, host, '11112222');
    expect(legacy).toEqual({
      type: 'room-password-result',
      mutationId: expect.any(String),
      applied: true,
    });
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeUndefined();
    await dropSignaling(room, guest);
    expect(closeReason(await joinGuest(room, 'kept-guest', { password: STALE_PIN }))).toBe(
      'ROOM_PASSWORD_INVALID',
    );

    const keeper = await joinGuest(room, 'keeper', {
      password: '11112222',
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    await setPin(room, host, '33334444', keep('keeper'));
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeDefined();
    await setPin(room, host, '');
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeUndefined();
    expect(keeper.closed).toBe(false);
    expect(
      admitted(
        await joinGuest(room, 'anyone', { password: '', reconnectSecret: RECENT_RECONNECT_SECRET }),
      ),
    ).toBe(true);

    await setPin(room, host, '55556666', keep('keeper'));
    await state.storage.put(FAILURES_KEY, {
      v: 1,
      entries: [{ key: 'K'.repeat(43), count: 3, resetAt: Date.now() + 60_000 }],
    });
    await (room as unknown as { clearRoomMeta(): Promise<unknown> }).clearRoomMeta();
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeUndefined();
    expect(await state.storage.get(FAILURES_KEY)).toBeUndefined();
  });

  it('ignores a kept set whose room epoch or verifier digest no longer matches', async () => {
    const { room, state, host } = await createPasswordRoom();
    const guest = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    await setPin(room, host, '87654321', keep('kept-guest'));
    const record = await membershipRecord(state);
    await dropSignaling(room, guest);

    // A retired Worker can rewrite the PIN without knowing this record.
    for (const forged of [
      { ...record, roomSecretHash: 'A'.repeat(43) },
      { ...record, verifierDigest: 'A'.repeat(43) },
      { ...record, kept: [{ peerId: 'kept-guest', secretHash: 'A'.repeat(43) }] },
      { ...record, extra: true },
    ]) {
      await state.storage.put(MEMBERSHIP_KEY, forged);
      const attempt = await joinGuest(reopen(state), 'kept-guest', { password: STALE_PIN });
      expect(closeReason(attempt)).toBe('ROOM_PASSWORD_INVALID');
    }
    await state.storage.put(MEMBERSHIP_KEY, record);
    expect(admitted(await joinGuest(reopen(state), 'kept-guest', { password: STALE_PIN }))).toBe(
      true,
    );
  });

  it('keeps the choice across same-PIN replays and re-stamps it for a new host-auth PIN', async () => {
    const { room, state, host } = await createPasswordRoom();
    const guest = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    const mutationId = nextMutationId();
    await setPin(room, host, '87654321', keep('kept-guest'), mutationId);
    const stamped = await membershipRecord(state);

    expect(await setPin(room, host, '87654321', {}, mutationId)).toEqual({
      type: 'room-password-result',
      mutationId,
      applied: true,
    });
    expect(await membershipRecord(state)).toEqual(stamped);

    const reclaimed = await authenticateHost(room, 'host-1', 'secret-a', undefined, '87654321');
    expect(sent(reclaimed)[0]).toMatchObject({ type: 'peer-open' });
    expect(await membershipRecord(state)).toEqual(stamped);
    await dropSignaling(room, guest);
    const back = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    expect(admitted(back)).toBe(true);

    await room.fetch(wsRequest('123456', 'host', 'host-1'));
    const nextHost = lastServer();
    const nextMutation = nextMutationId();
    await room.webSocketMessage(
      nextHost,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '55556666',
        pinMutationId: nextMutation,
      }),
    );
    expect(
      await setPin(room, nextHost, '55556666', keep('kept-guest'), nextMutation),
    ).toMatchObject({ applied: true, existingParticipants: 'keep_present' });
    const restamped = await membershipRecord(state);
    expect(restamped.verifierDigest).not.toBe(stamped.verifierDigest);
    expect(restamped.verifierDigest).toBe(
      ((await state.storage.get('roomMeta')) as CurrentRoomMeta).roomPasswordVerifier?.digest,
    );
    await dropSignaling(room, back);
    expect(admitted(await joinGuest(room, 'kept-guest', { password: '87654321' }))).toBe(true);
  });

  it('re-stamps the kept set atomically when a guest rewraps the previous pepper', async () => {
    const { room, state, host } = await createPasswordRoom();
    const kept = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    await setPin(room, host, '87654321', keep('kept-guest'));
    await dropSignaling(room, kept);
    const before = await membershipRecord(state);

    const rotating = reopen(state, STANDARD_ROOM_PIN_PEPPER_KEYRING);
    const transactionsBefore = state.storage.transactionCalls;
    const rewrapper = await joinGuest(rotating, 'fresh-guest', {
      password: '87654321',
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(admitted(rewrapper)).toBe(true);
    expect(state.storage.transactionCalls).toBe(transactionsBefore + 1);
    const meta = (await state.storage.get('roomMeta')) as CurrentRoomMeta;
    const after = await membershipRecord(state);
    expect(after.verifierDigest).toBe(meta.roomPasswordVerifier?.digest);
    expect(after.verifierDigest).not.toBe(before.verifierDigest);
    expect(after.kept).toEqual(before.kept);

    const currentOnly = reopen(state, STANDARD_ROOM_PIN_NEXT_PEPPER);
    expect(admitted(await joinGuest(currentOnly, 'kept-guest', { password: STALE_PIN }))).toBe(
      true,
    );
  });

  it('re-stamps the kept set when a host reconnect commits the same PIN under a new pepper', async () => {
    const { room, state, host } = await createPasswordRoom();
    const kept = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    const mutationId = nextMutationId();
    await setPin(room, host, '87654321', keep('kept-guest'), mutationId);
    await dropSignaling(room, kept);
    const before = await membershipRecord(state);

    const rotating = reopen(state, STANDARD_ROOM_PIN_PEPPER_KEYRING);
    await rotating.fetch(wsRequest('123456', 'host', 'host-1'));
    const reclaimed = lastServer();
    await rotating.webSocketMessage(
      reclaimed,
      JSON.stringify({
        type: 'host-auth',
        secret: 'secret-a',
        desiredRoomPassword: '87654321',
        pinMutationId: mutationId,
      }),
    );
    expect(sent(reclaimed)[0]).toMatchObject({ type: 'peer-open' });
    const after = await membershipRecord(state);
    expect(after.verifierDigest).not.toBe(before.verifierDigest);
    expect(after.verifierDigest).toBe(
      ((await state.storage.get('roomMeta')) as CurrentRoomMeta).roomPasswordVerifier?.digest,
    );
    await setPin(rotating, reclaimed, '87654321', {}, mutationId);
    expect(await membershipRecord(state)).toEqual(after);
    expect(admitted(await joinGuest(rotating, 'kept-guest', { password: STALE_PIN }))).toBe(true);
  });

  it('re-stamps a previous-pepper record on a legacy echo of the same PIN', async () => {
    const { room, state, host } = await createPasswordRoom();
    const kept = await joinGuest(room, 'kept-guest', { password: STALE_PIN });
    const mutationId = nextMutationId();
    await setPin(room, host, '87654321', keep('kept-guest'), mutationId);
    await dropSignaling(room, kept);
    const before = await membershipRecord(state);

    const rotating = reopen(state, STANDARD_ROOM_PIN_PEPPER_KEYRING);
    expect(await setPin(rotating, host, '87654321', {}, mutationId)).toMatchObject({
      applied: true,
    });
    const after = await membershipRecord(state);
    expect(after.verifierDigest).not.toBe(before.verifierDigest);
    expect(admitted(await joinGuest(rotating, 'kept-guest', { password: STALE_PIN }))).toBe(true);
  });

  it('revokes every admitted guest socket and clears reconnect state in one transaction', async () => {
    const { room, state, host } = await createPasswordRoom();
    const first = await joinGuest(room, 'guest-a', { password: STALE_PIN });
    const second = await joinGuest(room, 'guest-b', {
      password: STALE_PIN,
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    await setPin(room, host, '33334444', keep('guest-a'));
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeDefined();
    await room.fetch(wsRequest('123456', 'guest', 'pending-guest'));
    const pending = lastServer();
    const hostFramesBefore = host.sent.length;
    const transactionsBefore = state.storage.transactionCalls;

    const mutationId = nextMutationId();
    const result = await setPin(
      room,
      host,
      '87654321',
      { existingParticipants: 'revoke_all' },
      mutationId,
    );
    expect(result).toEqual({
      type: 'room-password-result',
      mutationId,
      applied: true,
      existingParticipants: 'revoke_all',
    });
    for (const socket of [first, second]) {
      expect(socket.closeEvents.at(-1)).toEqual({ code: 1008, reason: 'ROOM_PASSWORD_CHANGED' });
      expect(sent(socket).at(-1)).toEqual({
        type: 'error',
        errorType: 'room-password-changed',
        message: 'ROOM_PASSWORD_CHANGED',
      });
    }
    expect(sent(host).slice(hostFramesBefore)).toEqual(
      expect.arrayContaining([
        { type: 'peer-left', peerId: 'guest-a' },
        { type: 'peer-left', peerId: 'guest-b' },
      ]),
    );
    expect(host.closed).toBe(false);
    expect(pending.closed).toBe(false);
    expect(state.storage.transactionCalls).toBe(transactionsBefore + 1);
    expect(await state.storage.get('guestReconnectBindings')).toEqual({ v: 1, entries: [] });
    expect(await state.storage.get(MEMBERSHIP_KEY)).toBeUndefined();

    await room.webSocketClose(first);
    await room.webSocketClose(second);
    expect(host.closed).toBe(false);

    await room.webSocketMessage(
      pending,
      JSON.stringify({
        type: 'guest-auth',
        password: '87654321',
        reconnectSecret: RECENT_RECONNECT_SECRET,
      }),
    );
    expect(admitted(pending)).toBe(true);
    expect(closeReason(await joinGuest(room, 'guest-a', { password: STALE_PIN }))).toBe(
      'ROOM_PASSWORD_INVALID',
    );
    const rejoined = await joinGuest(room, 'guest-a', { password: '87654321' });
    expect(admitted(rejoined)).toBe(true);

    // The client re-sends the acknowledged mutation without its one-shot
    // directive after a host reconnect; that echo must not revoke anyone.
    expect(await setPin(room, host, '87654321', {}, mutationId)).toEqual({
      type: 'room-password-result',
      mutationId,
      applied: true,
    });
    expect(rejoined.closed).toBe(false);
    expect(pending.closed).toBe(false);
  });

  it('tells revoked guests whether the PIN was set for the first time', async () => {
    const { room, host } = await createHostRoom();
    const guest = await joinGuest(room, 'open-guest');
    const result = await setPin(room, host, '24681357', { existingParticipants: 'revoke_all' });
    expect(result).toMatchObject({ applied: true, existingParticipants: 'revoke_all' });
    expect(guest.closeEvents.at(-1)).toEqual({ code: 1008, reason: 'ROOM_PASSWORD_ENABLED' });
    expect(sent(guest).at(-1)).toEqual({
      type: 'error',
      errorType: 'room-password-changed',
      message: 'ROOM_PASSWORD_ENABLED',
    });
  });

  it('fences guest admission while a revocation commits and fails closed on storage errors', async () => {
    const { room, state, host } = await createPasswordRoom();
    const guest = await joinGuest(room, 'guest-a', { password: STALE_PIN });
    const originalTransaction = state.storage.transaction.bind(state.storage);
    state.storage.transaction = async () => {
      throw new Error('storage unavailable');
    };
    const mutationId = nextMutationId();
    await expect(
      room.webSocketMessage(
        host,
        JSON.stringify({
          type: 'room-password-set',
          password: '87654321',
          pinMutationId: mutationId,
          existingParticipants: 'revoke_all',
        }),
      ),
    ).rejects.toThrow('storage unavailable');
    state.storage.transaction = originalTransaction;
    expect(sent(host)).toContainEqual({
      type: 'room-password-result',
      mutationId,
      applied: false,
      errorType: 'ROOM_PASSWORD_STORAGE_UNAVAILABLE',
    });
    expect(host.closeEvents.at(-1)?.code).toBe(1011);
    expect(guest.closeEvents.at(-1)).toEqual({ code: 1008, reason: 'ROOM_PASSWORD_CHANGED' });
    const blocked = await joinGuest(room, 'guest-b', { password: STALE_PIN });
    expect(closeReason(blocked)).toBe('ROOM_PASSWORD_MUTATION_PENDING');
    expect(await state.storage.get('roomMeta')).toMatchObject({
      roomPasswordVerifier: expect.objectContaining({ v: 1 }),
    });
  });

  it('drops a room-password-set without its mutation ID, with or without membership fields', async () => {
    const { room, state, host } = await createPasswordRoom();
    const guest = await joinGuest(room, 'guest-a', { password: STALE_PIN });
    const metaBefore = await state.storage.get('roomMeta');
    const framesBefore = host.sent.length;
    // Apps before 8.4.17 could send it without the ID; no App at or above the
    // build floor does. None of these claims the attachment or the fence.
    for (const frame of [
      { type: 'room-password-set', password: '87654321', existingParticipants: 'revoke_all' },
      { type: 'room-password-set', password: '99990000' },
      { type: 'room-password-set', password: '' },
    ]) {
      const label = JSON.stringify(frame);
      expect(signalingProtocol.validateIncomingMessage(frame, 'host'), label).toBe('ignore');
      await room.webSocketMessage(host, JSON.stringify(frame));
      expect(host.deserializeAttachment(), label).not.toHaveProperty('pinConfigurationPending');
      expect(
        (room as unknown as { standardRoomPinMutationFence: string | null })
          .standardRoomPinMutationFence,
        label,
      ).toBeNull();
    }
    expect(host.sent.length).toBe(framesBefore);
    expect(guest.closed).toBe(false);
    expect(await state.storage.get('roomMeta')).toEqual(metaBefore);
    expect(
      closeReason(
        await joinGuest(room, 'guest-new-pin', {
          password: '99990000',
          reconnectSecret: OTHER_RECONNECT_SECRET,
        }),
      ),
    ).toBe('ROOM_PASSWORD_INVALID');
    expect(
      admitted(
        await joinGuest(room, 'guest-kept-pin', {
          password: STALE_PIN,
          reconnectSecret: RECENT_RECONNECT_SECRET,
        }),
      ),
    ).toBe(true);
  });

  it('limits wrong PINs per room and IPv4 address and reports the wait', async () => {
    const { room, state } = await createPasswordRoom();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const guess = await joinFrom(room, `guess-${attempt}`, {
        password: '00000000',
        ip: '192.0.2.10',
      });
      expect(guess.closeEvents.at(-1)).toEqual({ code: 1011, reason: 'ROOM_PASSWORD_INVALID' });
    }
    const locked = await joinFrom(room, 'guess-correct', { password: STALE_PIN, ip: '192.0.2.10' });
    expect(locked.closeEvents.at(-1)).toEqual({ code: 1008, reason: 'ROOM_PASSWORD_RATE_LIMITED' });
    const frame = sent(locked).at(-1);
    expect(frame).toMatchObject({
      type: 'error',
      errorType: 'room-password-rate-limited',
      message: 'ROOM_PASSWORD_RATE_LIMITED',
    });
    expect(frame?.retryAfterSeconds).toEqual(expect.any(Number));
    expect(Number(frame?.retryAfterSeconds)).toBeGreaterThan(0);
    expect(Number(frame?.retryAfterSeconds)).toBeLessThanOrEqual(600);

    expect(
      admitted(await joinFrom(room, 'other-ip', { password: STALE_PIN, ip: '192.0.2.11' })),
    ).toBe(true);
    expect(
      admitted(
        await joinFrom(room, 'unattributed', {
          password: STALE_PIN,
          reconnectSecret: OTHER_RECONNECT_SECRET,
        }),
      ),
    ).toBe(true);

    const dump = JSON.stringify([...state.storage.data.entries()]);
    expect(dump).not.toContain('192.0.2.10');
    expect(dump).not.toContain(STALE_PIN);
    expect(dump).not.toContain('00000000');
  });

  it('shares one bucket per IPv6 /64 and per unattributed hop', async () => {
    const { room, state } = await createPasswordRoom();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await joinFrom(room, `v6-${attempt}`, {
        password: '00000000',
        ip: `2001:db8:1:2::${attempt + 1}`,
      });
    }
    expect(
      closeReason(
        await joinFrom(room, 'v6-same-block', { password: STALE_PIN, ip: '2001:db8:1:2:ffff::9' }),
      ),
    ).toBe('ROOM_PASSWORD_RATE_LIMITED');
    expect(
      admitted(
        await joinFrom(room, 'v6-other-block', { password: STALE_PIN, ip: '2001:db8:1:3::1' }),
      ),
    ).toBe(true);

    for (let attempt = 0; attempt < 20; attempt += 1) {
      await joinFrom(room, `bridge-${attempt}`, { password: '00000000' });
    }
    expect(closeReason(await joinFrom(room, 'bridge-correct', { password: STALE_PIN }))).toBe(
      'ROOM_PASSWORD_RATE_LIMITED',
    );
    expect(JSON.stringify([...state.storage.data.entries()])).not.toContain('2001:db8');
  });

  it('fails open past 256 tracked address blocks instead of locking newcomers out', async () => {
    const { room, state } = await createPasswordRoom();
    // One routed IPv6 /56 is 256 /64s: one wrong PIN each fills the table.
    for (let block = 0; block < 256; block += 1) {
      const guess = await joinFrom(room, `v6-fill-${block}`, {
        password: '00000000',
        ip: `2001:db8:0:${block.toString(16)}::1`,
      });
      expect(closeReason(guess)).toBe('ROOM_PASSWORD_INVALID');
    }
    const full = (await state.storage.get(FAILURES_KEY)) as { entries: unknown[] };
    expect(full.entries).toHaveLength(256);

    // A 257th block guesses on: refused as wrong, never locked, never stored.
    const originalPut = state.storage.put.bind(state.storage);
    let failureWrites = 0;
    state.storage.put = async (key: string, value: unknown) => {
      if (key === FAILURES_KEY) failureWrites += 1;
      return originalPut(key, value);
    };
    for (let attempt = 0; attempt < 25; attempt += 1) {
      expect(
        closeReason(
          await joinFrom(room, `v6-extra-${attempt}`, {
            password: '00000000',
            ip: `2001:db8:0:100::${attempt + 1}`,
          }),
        ),
      ).toBe('ROOM_PASSWORD_INVALID');
    }
    expect(failureWrites).toBe(0);
    expect(await state.storage.get(FAILURES_KEY)).toEqual(full);

    // Fresh legitimate guests from other networks get in with the right PIN.
    expect(
      admitted(await joinFrom(room, 'v6-guest', { password: STALE_PIN, ip: '2001:db8:0:200::1' })),
    ).toBe(true);
    expect(
      admitted(
        await joinFrom(room, 'v4-guest', {
          password: STALE_PIN,
          ip: '192.0.2.200',
          reconnectSecret: OTHER_RECONNECT_SECRET,
        }),
      ),
    ).toBe(true);

    // A tracked block still locks at 20 and is still stored.
    for (let attempt = 1; attempt < 20; attempt += 1) {
      await joinFrom(room, `v6-tracked-${attempt}`, {
        password: '00000000',
        ip: '2001:db8:0:7::9',
      });
    }
    expect(failureWrites).toBe(19);
    expect(
      closeReason(
        await joinFrom(room, 'v6-tracked-correct', { password: STALE_PIN, ip: '2001:db8:0:7::2' }),
      ),
    ).toBe('ROOM_PASSWORD_RATE_LIMITED');
    state.storage.put = originalPut;
  });

  it('never lets a full table of locked buckets or an oversized record lock a newcomer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-11T00:00:00.000Z'));
    const { state } = await createPasswordRoom();
    const lockedEntry = (index: number) => ({
      key: `k${String(index).padStart(42, '0')}`,
      count: 20,
      resetAt: Date.now() + 5 * 60_000,
    });
    // 256 locked buckets of other blocks: a newcomer is neither locked nor counted.
    const lockedTable = { v: 1, entries: Array.from({ length: 256 }, (_, i) => lockedEntry(i)) };
    await state.storage.put(FAILURES_KEY, lockedTable);
    const room = reopen(state);
    for (let attempt = 0; attempt < 25; attempt += 1) {
      expect(
        closeReason(await joinFrom(room, `newcomer-${attempt}`, { password: '00000000' })),
      ).toBe('ROOM_PASSWORD_INVALID');
    }
    expect(await state.storage.get(FAILURES_KEY)).toEqual(lockedTable);
    expect(
      admitted(await joinFrom(room, 'newcomer', { password: STALE_PIN, ip: '203.0.113.50' })),
    ).toBe(true);

    // An oversized record (for example the old shared bucket as a 257th entry)
    // normalizes to an empty table, so it locks nobody either.
    await state.storage.put(FAILURES_KEY, {
      v: 1,
      entries: Array.from({ length: 257 }, (_, i) => lockedEntry(i)),
    });
    const reopened = reopen(state);
    expect(
      admitted(
        await joinFrom(reopened, 'after-oversized', {
          password: STALE_PIN,
          ip: '203.0.113.51',
          reconnectSecret: OTHER_RECONNECT_SECRET,
        }),
      ),
    ).toBe(true);
  });

  it('counts wrong PINs only and lets kept devices bypass a locked bucket', async () => {
    const { room, host } = await createPasswordRoom();
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const required = await joinFrom(room, `required-${attempt}`, { ip: '198.51.100.7' });
      expect(closeReason(required)).toBe('ROOM_PASSWORD_REQUIRED');
    }
    const kept = await joinFrom(room, 'kept-guest', { password: STALE_PIN, ip: '198.51.100.7' });
    expect(admitted(kept)).toBe(true);
    await setPin(room, host, '87654321', keep('kept-guest'));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await joinFrom(room, `guess-${attempt}`, { password: '00000000', ip: '198.51.100.7' });
    }
    expect(
      closeReason(
        await joinFrom(room, 'correct-but-locked', {
          password: '87654321',
          reconnectSecret: OTHER_RECONNECT_SECRET,
          ip: '198.51.100.7',
        }),
      ),
    ).toBe('ROOM_PASSWORD_RATE_LIMITED');
    await dropSignaling(room, kept);
    expect(
      admitted(await joinFrom(room, 'kept-guest', { password: STALE_PIN, ip: '198.51.100.7' })),
    ).toBe(true);
  });

  it('lets an admitted device recover its signaling past a bucket others locked', async () => {
    const { room } = await createPasswordRoom();
    const admittedGuest = await joinFrom(room, 'admitted', {
      password: STALE_PIN,
      ip: '198.51.100.9',
    });
    expect(admitted(admittedGuest)).toBe(true);
    const bridgeGuest = await joinFrom(room, 'bridge-admitted', {
      password: STALE_PIN,
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(admitted(bridgeGuest)).toBe(true);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await joinFrom(room, `typo-${attempt}`, {
        password: '00000000',
        ip: '198.51.100.9',
        reconnectSecret: RECENT_RECONNECT_SECRET,
      });
      await joinFrom(room, `bridge-typo-${attempt}`, {
        password: '00000000',
        reconnectSecret: RECENT_RECONNECT_SECRET,
      });
    }
    expect(
      closeReason(await joinFrom(room, 'newcomer', { password: STALE_PIN, ip: '198.51.100.9' })),
    ).toBe('ROOM_PASSWORD_RATE_LIMITED');
    expect(closeReason(await joinFrom(room, 'bridge-newcomer', { password: STALE_PIN }))).toBe(
      'ROOM_PASSWORD_RATE_LIMITED',
    );

    await dropSignaling(room, admittedGuest);
    const recovered = await joinFrom(room, 'admitted', { password: STALE_PIN, ip: '198.51.100.9' });
    expect(admitted(recovered)).toBe(true);
    await dropSignaling(room, bridgeGuest);
    const bridgeRecovered = await joinFrom(room, 'bridge-admitted', {
      password: STALE_PIN,
      reconnectSecret: OTHER_RECONNECT_SECRET,
    });
    expect(admitted(bridgeRecovered)).toBe(true);

    // Another device's secret does not pass the lock under an admitted peer id.
    expect(
      closeReason(
        await joinFrom(room, 'admitted', {
          password: STALE_PIN,
          ip: '198.51.100.9',
          reconnectSecret: OTHER_RECONNECT_SECRET,
        }),
      ),
    ).toBe('ROOM_PASSWORD_RATE_LIMITED');
    expect(admitted(recovered)).toBe(true);
  });

  it('lets a reconnect binding carry only one wrong PIN past a locked bucket', async () => {
    const { room, state, host } = await createPasswordRoom();
    const guest = await joinFrom(room, 'bound', { password: STALE_PIN, ip: '192.0.2.77' });
    expect(admitted(guest)).toBe(true);
    await setPin(room, host, '87654321');
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await joinFrom(room, `typo-${attempt}`, {
        password: '00000000',
        ip: '192.0.2.77',
        reconnectSecret: RECENT_RECONNECT_SECRET,
      });
    }
    await dropSignaling(room, guest);
    const stale = await joinFrom(room, 'bound', { password: STALE_PIN, ip: '192.0.2.77' });
    expect(closeReason(stale)).toBe('ROOM_PASSWORD_INVALID');
    expect(await state.storage.get('guestReconnectBindings')).toEqual({ v: 1, entries: [] });
    for (const password of [STALE_PIN, '87654321']) {
      expect(closeReason(await joinFrom(room, 'bound', { password, ip: '192.0.2.77' }))).toBe(
        'ROOM_PASSWORD_RATE_LIMITED',
      );
    }
  });

  it('persists wrong-PIN windows across Durable Object instances until they expire', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-11T00:00:00.000Z'));
    const { room, state } = await createPasswordRoom();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await joinFrom(room, `guess-${attempt}`, { password: '00000000', ip: '203.0.113.5' });
    }
    const fresh = reopen(state);
    expect(
      closeReason(
        await joinFrom(fresh, 'after-restart', { password: STALE_PIN, ip: '203.0.113.5' }),
      ),
    ).toBe('ROOM_PASSWORD_RATE_LIMITED');
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect(
      admitted(await joinFrom(fresh, 'after-window', { password: STALE_PIN, ip: '203.0.113.5' })),
    ).toBe(true);
  });

  it('never blocks a guest when the wrong-PIN table cannot be read or written', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { room, state } = await createPasswordRoom();
    const originalGet = state.storage.get.bind(state.storage);
    const originalPut = state.storage.put.bind(state.storage);
    state.storage.put = async (key: string, value: unknown) => {
      if (key === FAILURES_KEY) throw new Error('failure table unavailable');
      return originalPut(key, value);
    };
    expect(
      closeReason(await joinFrom(room, 'wrong', { password: '00000000', ip: '192.0.2.99' })),
    ).toBe('ROOM_PASSWORD_INVALID');
    const unreadable = reopen(state);
    state.storage.get = async (key: string) => {
      if (key === FAILURES_KEY) throw new Error('failure table unavailable');
      return originalGet(key);
    };
    expect(
      admitted(await joinFrom(unreadable, 'right', { password: STALE_PIN, ip: '192.0.2.99' })),
    ).toBe(true);
    state.storage.get = originalGet;
    state.storage.put = originalPut;
    error.mockRestore();
    warn.mockRestore();
  });

  it('keeps a well-formed wrong-PIN bucket on the pending attachment and drops a malformed one', async () => {
    const { room } = await createPasswordRoom();
    await room.fetch(guestRequest('bucketed', '192.0.2.44'));
    const bucketed = lastServer();
    const attachment = bucketed.deserializeAttachment() as Record<string, unknown>;
    expect(attachment.pinAttemptKey).toEqual(expect.stringMatching(/^[A-Za-z0-9_-]{43}$/));
    expect(JSON.stringify(attachment)).not.toContain('192.0.2.44');

    await room.fetch(guestRequest('malformed', '192.0.2.44'));
    const malformed = lastServer();
    malformed.serializeAttachment({
      ...(malformed.deserializeAttachment() as Record<string, unknown>),
      pinAttemptKey: 'not-a-digest',
    });

    for (let attempt = 0; attempt < 20; attempt += 1) {
      await joinFrom(room, `guess-${attempt}`, { password: '00000000', ip: '192.0.2.44' });
    }
    await room.webSocketMessage(
      bucketed,
      JSON.stringify({
        type: 'guest-auth',
        password: STALE_PIN,
        reconnectSecret: OTHER_RECONNECT_SECRET,
      }),
    );
    expect(closeReason(bucketed)).toBe('ROOM_PASSWORD_RATE_LIMITED');
    await room.webSocketMessage(
      malformed,
      JSON.stringify({
        type: 'guest-auth',
        password: STALE_PIN,
        reconnectSecret: RECENT_RECONNECT_SECRET,
      }),
    );
    expect(admitted(malformed)).toBe(true);
  });
});

describe('Standard signaling App build floor (forced update)', () => {
  // The exact bytes a refused socket hears before close 1008. Old clients
  // read error frames field by field, and only the refused socket gets it.
  const REFUSAL_FRAME =
    '{"type":"error","errorType":"app-update-required","message":"APP_UPDATE_REQUIRED","minAppBuild":785}';
  const ROOM_SECRET = 'floor-room-secret';
  type Room = InstanceType<WorkerModule['MusixquareRoom']>;

  /**
   * A service-control object whose floor status (HEAD) carries a stored floor
   * and a fresh live report at `effectiveMinAppBuild` (0 = never set), with
   * maintenance off. Floor reads are counted, and can wait on `gate`.
   */
  function appBuildFloorBinding(
    effectiveMinAppBuild: number,
    gate?: { entered(): void; release: Promise<void> },
  ): {
    binding: Record<string, unknown>;
    floorReads(): number;
  } {
    let floorReads = 0;
    const changedAt = Date.now();
    const on = effectiveMinAppBuild > 0;
    const header = APP_BUILD_FLOOR_STATUS_HEADERS;
    return {
      binding: {
        getByName: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            if (new URL(request.url).pathname === APP_BUILD_FLOOR_STATUS_PATH) {
              floorReads += 1;
              if (gate) {
                gate.entered();
                await gate.release;
              }
              return new originalResponse(null, {
                headers: {
                  [header.version]: '1',
                  [header.minAppBuild]: String(effectiveMinAppBuild),
                  [header.effectiveMinAppBuild]: String(effectiveMinAppBuild),
                  [header.revision]: on ? '1' : '0',
                  [header.updatedAt]: on ? String(changedAt) : 'null',
                  [header.liveAppBuild]: on ? String(effectiveMinAppBuild) : 'null',
                  [header.liveReportedAt]: on ? String(changedAt) : 'null',
                  [header.state]: 'valid',
                },
              });
            }
            if (request.method === 'HEAD') return new originalResponse(null, { status: 404 });
            return originalResponse.json({
              serviceStatus: { enabled: false, revision: 0, updatedAt: null, activatedAt: null },
            });
          }),
        })),
      },
      floorReads: () => floorReads,
    };
  }

  function floorRoom(binding: Record<string, unknown> | undefined) {
    const state = new FakeDurableObjectState();
    const metrics = createMetricsEnv();
    const env: Record<string, unknown> = {
      ...metrics.env,
      MXQR_STANDARD_ROOM_PIN_PEPPER: STANDARD_ROOM_PIN_PEPPER,
      ...(binding ? { MUSIXQUARE_SERVICE_CONTROL: binding } : {}),
    };
    const room = new workerModule.MusixquareRoom(state, env);
    return { state, env, room, metrics };
  }

  async function openHost(
    room: Room,
    peerId: string,
    appBuild?: unknown,
    desiredRoomPassword = '',
  ): Promise<FakeSocket> {
    await room.fetch(wsRequest('123456', 'host', peerId));
    const host = lastServer();
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'host-auth',
        secret: ROOM_SECRET,
        desiredRoomPassword,
        pinMutationId: TEST_PIN_MUTATION_ID,
        ...(appBuild === undefined ? {} : { appBuild }),
      }),
    );
    if (sent(host).some((message) => message.type === 'peer-open')) {
      await room.webSocketMessage(
        host,
        JSON.stringify({
          type: 'room-password-set',
          password: desiredRoomPassword,
          pinMutationId: TEST_PIN_MUTATION_ID,
        }),
      );
    }
    return host;
  }

  async function openGuest(
    room: Room,
    peerId: string,
    options: { appBuild?: unknown; password?: string; reconnectSecret?: string } = {},
  ): Promise<FakeSocket> {
    await room.fetch(wsRequest('123456', 'guest', peerId));
    const guest = lastServer();
    await room.webSocketMessage(
      guest,
      JSON.stringify({
        type: 'guest-auth',
        password: options.password ?? '',
        reconnectSecret: options.reconnectSecret ?? DEFAULT_RECONNECT_SECRET,
        ...(options.appBuild === undefined ? {} : { appBuild: options.appBuild }),
      }),
    );
    return guest;
  }

  const opened = (ws: FakeSocket) => sent(ws).some((message) => message.type === 'peer-open');
  const pendingSockets = (room: Room) =>
    room as unknown as { pendingHosts: Set<unknown>; pendingGuests: Set<unknown> };

  afterEach(() => {
    clearServiceMaintenanceCacheForTests();
  });

  it('accepts an optional JSON-number appBuild in both first auth frames', () => {
    const hostAuth = {
      type: 'host-auth',
      secret: ROOM_SECRET,
      desiredRoomPassword: '',
      pinMutationId: TEST_PIN_MUTATION_ID,
    };
    const guestAuth = {
      type: 'guest-auth',
      password: '',
      reconnectSecret: DEFAULT_RECONNECT_SECRET,
    };
    const validate = signalingProtocol.validateIncomingMessage;
    expect(validate(hostAuth, 'host-pending')).toBe('valid');
    expect(validate(guestAuth, 'pending')).toBe('valid');
    for (const appBuild of [0, 1, 785, APP_BUILD_MAX]) {
      expect(validate({ ...hostAuth, appBuild }, 'host-pending'), String(appBuild)).toBe('valid');
      expect(validate({ ...guestAuth, appBuild }, 'pending'), String(appBuild)).toBe('valid');
    }
    for (const appBuild of ['785', null, -1, 785.5, APP_BUILD_MAX + 1, true, {}, [785]]) {
      const label = JSON.stringify(appBuild);
      expect(validate({ ...hostAuth, appBuild }, 'host-pending'), label).toBe('ignore');
      expect(validate({ ...guestAuth, appBuild }, 'pending'), label).toBe('ignore');
    }
    // The host frame stays exact-key: only the one new optional key is added.
    expect(validate({ ...hostAuth, appBuild: 785, build: 785 }, 'host-pending')).toBe('ignore');
  });

  it('keeps a malformed appBuild a first-frame failure at every floor', async () => {
    const floor = appBuildFloorBinding(0);
    const { room } = floorRoom(floor.binding);
    const host = await openHost(room, 'malformed-build-host', '785');
    expect(host.closeEvents).toEqual([{ code: 1008, reason: 'HOST_AUTH_FIRST_FRAME_INVALID' }]);

    await openHost(room, 'floor-host', 785);
    const guest = await openGuest(room, 'malformed-build-guest', { appBuild: 785.5 });
    expect(guest.closeEvents).toEqual([{ code: 1008, reason: 'GUEST_AUTH_FIRST_FRAME_INVALID' }]);
    expect(opened(guest)).toBe(false);
  });

  it('refuses a pending host below the effective floor with one frame and close 1008', async () => {
    const floor = appBuildFloorBinding(785);
    expect(
      await readAppBuildFloor({ MUSIXQUARE_SERVICE_CONTROL: floor.binding } as never),
    ).toMatchObject({ effectiveMinAppBuild: 785, source: 'live' });
    clearServiceMaintenanceCacheForTests();

    for (const appBuild of [undefined, 0, 784]) {
      const label = String(appBuild);
      const { state, room, metrics } = floorRoom(floor.binding);
      const host = await openHost(room, 'old-host', appBuild);
      await state.flushWaitUntil();

      expect(host.sent, label).toEqual([REFUSAL_FRAME]);
      expect(sent(host)[0], label).toMatchObject({
        errorType: APP_UPDATE_REQUIRED_ERROR_TYPE,
        message: APP_UPDATE_REQUIRED_CODE,
      });
      expect(host.closeEvents, label).toEqual([{ code: 1008, reason: 'APP_UPDATE_REQUIRED' }]);
      expect(pendingSockets(room).pendingHosts.size, label).toBe(0);
      expect(await state.storage.get('roomMeta'), label).toBeUndefined();
      expect(
        metrics.events.filter((entry) => entry.event === 'app_update_required'),
        label,
      ).toHaveLength(1);
    }
  });

  it('admits a host at or above the floor, and every host while the floor is off', async () => {
    const floor = appBuildFloorBinding(785);
    for (const appBuild of [785, 786]) {
      const { room } = floorRoom(floor.binding);
      const host = await openHost(room, 'current-host', appBuild);
      expect(opened(host), String(appBuild)).toBe(true);
      expect(host.closed, String(appBuild)).toBe(false);
    }
    const off: Array<[string, Record<string, unknown> | undefined]> = [
      ['never set', appBuildFloorBinding(0).binding],
      ['object without the floor routes', maintenanceBinding(false)],
      ['no binding', undefined],
    ];
    for (const [label, binding] of off) {
      for (const appBuild of [undefined, 1]) {
        const { room, metrics } = floorRoom(binding);
        const host = await openHost(room, 'legacy-host', appBuild);
        expect(opened(host), `${label} ${String(appBuild)}`).toBe(true);
        expect(metrics.events.some((entry) => entry.event === 'app_update_required')).toBe(false);
      }
    }
  });

  it('refuses a below-floor guest before any PIN check and keeps the older host room', async () => {
    const { state, env, room, metrics } = floorRoom(appBuildFloorBinding(0).binding);
    // An older host (no build) opened its PIN room before the floor was raised.
    const host = await openHost(room, 'older-host', undefined, '12345678');
    expect(opened(host)).toBe(true);
    env.MUSIXQUARE_SERVICE_CONTROL = appBuildFloorBinding(785).binding;
    host.sent.length = 0;
    const storageBefore = JSON.stringify([...state.storage.data]);

    for (const appBuild of [undefined, 784]) {
      const guest = await openGuest(room, `old-guest-${String(appBuild)}`, {
        appBuild,
        password: '00000000',
      });
      expect(guest.sent).toEqual([REFUSAL_FRAME]);
      expect(guest.closeEvents).toEqual([{ code: 1008, reason: 'APP_UPDATE_REQUIRED' }]);
    }
    await state.flushWaitUntil();
    expect(pendingSockets(room).pendingGuests.size).toBe(0);
    // No wrong-PIN failure, membership or admission was recorded for them.
    expect(JSON.stringify([...state.storage.data])).toBe(storageBefore);
    expect(host.sent).toEqual([]);
    expect(host.closed).toBe(false);
    expect(metrics.events.filter((entry) => entry.event === 'app_update_required')).toHaveLength(2);

    // A current guest joins the older host's room on its own build.
    const guest = await openGuest(room, 'current-guest', {
      appBuild: 785,
      password: '12345678',
    });
    expect(opened(guest)).toBe(true);
    await room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'signal-candidate',
        to: 'current-guest',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'older-host-still-relays' },
      }),
    );
    expect(sent(guest).at(-1)).toMatchObject({
      type: 'signal-candidate',
      candidate: { candidate: 'older-host-still-relays' },
    });
  });

  it('refuses a reconnecting guest with a live binding and keeps its admitted socket', async () => {
    const { env, room } = floorRoom(appBuildFloorBinding(0).binding);
    const host = await openHost(room, 'floor-host', 785);
    const original = await openGuest(room, 'reconnecting-guest');
    expect(opened(original)).toBe(true);
    env.MUSIXQUARE_SERVICE_CONTROL = appBuildFloorBinding(785).binding;

    const refused = await openGuest(room, 'reconnecting-guest');
    expect(refused.sent).toEqual([REFUSAL_FRAME]);
    expect(refused.closeEvents).toEqual([{ code: 1008, reason: 'APP_UPDATE_REQUIRED' }]);
    expect(original.closed).toBe(false);
    await room.webSocketMessage(
      original,
      JSON.stringify({
        type: 'signal-candidate',
        to: 'host',
        negotiationId: NEGOTIATION_ID,
        candidate: { candidate: 'admitted-guest-survives' },
      }),
    );
    expect(sent(host).at(-1)).toMatchObject({
      type: 'signal-candidate',
      from: 'reconnecting-guest',
      candidate: { candidate: 'admitted-guest-survives' },
    });

    const updated = await openGuest(room, 'reconnecting-guest', { appBuild: 785 });
    expect(opened(updated)).toBe(true);
    expect(original.closeEvents.at(-1)?.reason).toBe('GUEST_REPLACED');
  });

  it('reads the floor only for pending auth frames, never for admitted sockets', async () => {
    const floor = appBuildFloorBinding(785);
    const { room } = floorRoom(floor.binding);
    const host = await openHost(room, 'floor-host', 785);
    clearServiceMaintenanceCacheForTests();
    const guest = await openGuest(room, 'floor-guest', { appBuild: 785 });
    expect(opened(guest)).toBe(true);
    expect(floor.floorReads()).toBe(2);

    clearServiceMaintenanceCacheForTests();
    for (const [from, to, peer] of [
      [guest, 'host', 'to-host'],
      [host, 'floor-guest', 'to-guest'],
    ] as const) {
      await room.webSocketMessage(
        from,
        JSON.stringify({
          type: 'signal-candidate',
          to,
          negotiationId: NEGOTIATION_ID,
          candidate: { candidate: peer },
        }),
      );
    }
    expect(sent(host).at(-1)).toMatchObject({ candidate: { candidate: 'to-host' } });
    expect(sent(guest).at(-1)).toMatchObject({ candidate: { candidate: 'to-guest' } });
    expect(floor.floorReads()).toBe(2);
  });

  it('leaves a socket that closed while its floor read was in flight unrefused', async () => {
    let markEntered!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    const floor = appBuildFloorBinding(785, {
      entered: markEntered,
      release: new Promise<void>((resolve) => {
        release = resolve;
      }),
    });
    const { state, room, metrics } = floorRoom(floor.binding);
    await room.fetch(wsRequest('123456', 'host', 'closing-host'));
    const host = lastServer();
    const auth = room.webSocketMessage(
      host,
      JSON.stringify({
        type: 'host-auth',
        secret: ROOM_SECRET,
        desiredRoomPassword: '',
        pinMutationId: TEST_PIN_MUTATION_ID,
      }),
    );
    await entered;
    host.close(1001, 'client gone');
    await room.webSocketClose(host);
    expect(pendingSockets(room).pendingHosts.size).toBe(0);

    release();
    await auth;
    await state.flushWaitUntil();
    expect(host.sent).toEqual([]);
    expect(host.closeEvents).toEqual([{ code: 1001, reason: 'client gone' }]);
    expect(await state.storage.get('roomMeta')).toBeUndefined();
    expect(metrics.events.some((entry) => entry.event === 'app_update_required')).toBe(false);
  });
});

describe('PRO signaling fail-static maintenance gate', () => {
  type ControlMode = 'open' | 'maintenance' | 'error';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Answers the status read from its mode and every PRO open-rate consume as
  // allowed, so only the maintenance read can refuse.
  function switchableProControl(initial: ControlMode = 'open') {
    let mode = initial;
    const statusReads = vi.fn();
    const fetch = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === ABUSE_RATE_CONSUME_PATH) {
        const body = (await request.json()) as { limit: number; windowMs: number };
        return originalResponse.json({
          allowed: true,
          limit: body.limit,
          remaining: body.limit - 1,
          resetAtMs: Date.now() + body.windowMs,
          retryAfterSeconds: 0,
        });
      }
      expect(path).toBe(SERVICE_CONTROL_STATUS_PATH);
      statusReads();
      if (mode === 'error') throw new Error('service control unavailable');
      const enabled = mode === 'maintenance';
      return new originalResponse(null, {
        headers: {
          [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
          [SERVICE_CONTROL_STATUS_ENABLED_HEADER]: enabled ? '1' : '0',
          [SERVICE_CONTROL_STATUS_REVISION_HEADER]: enabled ? '2' : '1',
          [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: '1800000000000',
          [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: enabled ? '1800000000000' : 'null',
        },
      });
    });
    return {
      binding: { getByName: vi.fn(() => ({ fetch })) },
      statusReads,
      set(next: ControlMode) {
        mode = next;
      },
    };
  }

  let eventSequence = 0;
  function clockFrame(requestId: number): string {
    eventSequence += 1;
    return JSON.stringify({
      type: 'pro-realtime',
      version: 1,
      eventId: `fail-static-clock-${String(eventSequence).padStart(6, '0')}`,
      channel: 'clock',
      payload: { requestId, clientSentAtMs: 1234 },
    });
  }

  function diagnosticEvents(log: ReturnType<typeof vi.fn>) {
    return log.mock.calls
      .map(([entry]) => entry as Record<string, unknown>)
      .filter((entry) => entry?.diagnostic === 'pro_room' && entry.kind === 'event');
  }

  it('answers PRO frames from the last known maintenance state while a refresh fails, and closes once a refresh sees maintenance', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
    const log = vi.fn();
    vi.spyOn(console, 'log').mockImplementation(log);
    const env: Record<string, unknown> = { PRO_SIGNALING_SECRET };
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, env);
    const member = await joinProMember(room, {
      participantId: 'fail-static-member',
      presenceIncarnationId: 'fail-static-presence-0001',
      jti: 'fail-static-ticket-000001',
    });
    const control = switchableProControl();
    env.MUSIXQUARE_SERVICE_CONTROL = control.binding;
    await room.webSocketMessage(member, clockFrame(1));
    expect(sent(member).at(-1)).toMatchObject({ type: 'pro-clock', requestId: 1 });

    control.set('error');
    vi.setSystemTime(Date.now() + 1_001);
    await room.webSocketMessage(member, clockFrame(2));
    expect(member.closed).toBe(false);
    expect(sent(member).at(-1)).toMatchObject({ type: 'pro-clock', requestId: 2 });
    await state.flushWaitUntil();
    await room.webSocketMessage(member, clockFrame(3));
    expect(member.closed).toBe(false);
    expect(sent(member).at(-1)).toMatchObject({ type: 'pro-clock', requestId: 3 });
    expect(control.statusReads).toHaveBeenCalledTimes(2);
    expect(diagnosticEvents(log)).toEqual([
      expect.objectContaining({
        scope: 'signaling',
        event: 'maintenance_stale',
        reason: 'error',
        operation: 'maintenance_gate',
      }),
    ]);

    control.set('maintenance');
    vi.setSystemTime(Date.now() + 1_001);
    // The frame that starts the refresh is answered before it lands.
    await room.webSocketMessage(member, clockFrame(4));
    expect(sent(member).at(-1)).toMatchObject({ type: 'pro-clock', requestId: 4 });
    await state.flushWaitUntil();
    await room.webSocketMessage(member, clockFrame(5));
    expect(member.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'SERVICE_MAINTENANCE' });
    expect(sent(member).filter((frame) => frame.type === 'pro-clock')).toHaveLength(4);
  });

  it.each([
    ['message', { kind: 'message', text: 'hello', clientTs: 1 }, true],
    ['automatic event', { kind: 'system', text: 'x', i18nKey: 'chat.cmd_frozen' }, false],
  ])(
    'tells the sender that maintenance dropped a chat %s only when a person sent it',
    async (_name, payload, told) => {
      const env: Record<string, unknown> = { PRO_SIGNALING_SECRET };
      const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), env);
      const sender = await joinProMember(room, {
        participantId: 'maintenance-sender',
        presenceIncarnationId: 'maintenance-sender-presence',
        jti: 'maintenance-sender-ticket',
      });
      const listener = await joinProMember(room, {
        participantId: 'maintenance-listener',
        presenceIncarnationId: 'maintenance-listener-presence',
        jti: 'maintenance-listener-ticket',
      });
      const control = switchableProControl();
      control.set('maintenance');
      env.MUSIXQUARE_SERVICE_CONTROL = control.binding;
      const heardBefore = sent(listener).length;
      const beforeSend = sent(sender).length;

      await room.webSocketMessage(
        sender,
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: 'maintenance-chat-000001',
          channel: 'chat',
          payload,
        }),
      );

      expect(
        sent(sender)
          .slice(beforeSend)
          .filter((frame) => frame.channel === 'chat-status')
          .map((frame) => frame.payload),
      ).toEqual(told ? [{ kind: 'refused', reason: 'unavailable' }] : []);
      expect(sender.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'SERVICE_MAINTENANCE' });
      expect(sent(listener)).toHaveLength(heardBefore);
    },
  );

  it('admits PRO socket upgrades and room broadcasts from the last known state, while Standard admission still fails closed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
    const control = switchableProControl();
    const env: Record<string, unknown> = {
      PRO_SIGNALING_SECRET,
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    };
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, env);
    const upgrade = (participantId: string) =>
      proWsRequest({
        participantId,
        presenceIncarnationId: `${participantId}-presence`,
        jti: `${participantId}-ticket`,
      }).then((request) => room.fetch(request));
    expect((await upgrade('fail-static-upgrade-first')).status).toBe(101);

    control.set('error');
    vi.setSystemTime(Date.now() + 1_001);
    expect((await upgrade('fail-static-upgrade-second')).status).toBe(101);
    await state.flushWaitUntil();
    expect(
      (
        await broadcastProPresence(room, 2, [
          'fail-static-upgrade-first-presence',
          'fail-static-upgrade-second-presence',
        ])
      ).status,
    ).toBe(200);
    expect(control.statusReads).toHaveBeenCalledTimes(2);

    // A Standard room object in the same isolate keeps the blocking rule.
    const standard = new workerModule.MusixquareRoom(new FakeDurableObjectState(), env);
    const refused = await standard.fetch(wsRequest('123456', 'host', 'fail-static-host'));
    expect(refused.status).toBe(503);
    expect(JSON.parse(String(refused.body))).toMatchObject({
      error: 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE',
    });
  });

  function edgeUpgrade(
    routed: ReturnType<typeof workerEnv>,
    context: { waitUntil(task: Promise<unknown>): void },
  ) {
    return async (participantId: string) =>
      workerModule.default.fetch(
        requestLike('https://signal.example.test/api/pro-rooms/000001/ws', {
          Origin: 'https://musixquare.com',
          Upgrade: 'websocket',
          'CF-Connecting-IP': '203.0.113.7',
          'Sec-WebSocket-Protocol': proProtocolHeader(await proTicket({ participantId })),
        }),
        routed.env,
        context,
      );
  }

  it('admits a PRO socket upgrade at the edge from the last known state', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
    const log = vi.fn();
    vi.spyOn(console, 'log').mockImplementation(log);
    const routed = workerEnv();
    const control = switchableProControl();
    routed.env.PRO_SIGNALING_SECRET = PRO_SIGNALING_SECRET;
    routed.env.MUSIXQUARE_SERVICE_CONTROL = control.binding;
    const context = { waitUntil: vi.fn() };
    const upgrade = edgeUpgrade(routed, context);
    expect((await upgrade('edge-fail-static-first')).status).toBe(101);

    control.set('error');
    vi.setSystemTime(Date.now() + 1_001);
    expect((await upgrade('edge-fail-static-second')).status).toBe(101);
    await Promise.all(context.waitUntil.mock.calls.map(([task]) => task as Promise<unknown>));
    expect((await upgrade('edge-fail-static-third')).status).toBe(101);
    expect(routed.roomFetch).toHaveBeenCalledTimes(3);
    expect(control.statusReads).toHaveBeenCalledTimes(2);
    // The edge's own isolate reporter counts the admission from a stale state.
    expect(diagnosticEvents(log)).toEqual([
      expect.objectContaining({
        scope: 'signaling_edge',
        event: 'maintenance_stale',
        reason: 'error',
        operation: 'maintenance_gate',
        status: null,
        roomCode: '000001',
      }),
    ]);

    // A Standard upgrade at the same edge keeps the blocking rule.
    const standard = await workerModule.default.fetch(
      requestLike(
        'https://signal.example.test/api/rooms/123456/ws?role=host&peerId=edge-fail-static-host',
        { Origin: 'https://musixquare.com', Upgrade: 'websocket' },
      ),
      routed.env,
      context,
    );
    expect(standard.status).toBe(503);
    expect(routed.roomFetch).toHaveBeenCalledTimes(3);
  });

  it('names why a cold edge refused a PRO socket upgrade, and writes no metric', async () => {
    vi.useFakeTimers();
    // The edge reporter outlives each test; a later window keeps this line its own.
    vi.setSystemTime(new Date('2026-12-01T01:00:00.000Z'));
    const log = vi.fn();
    vi.spyOn(console, 'log').mockImplementation(log);
    const routed = workerEnv();
    const metrics = createMetricsEnv();
    const control = switchableProControl('error');
    Object.assign(routed.env, metrics.env, {
      PRO_SIGNALING_SECRET,
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    });
    const refused = await edgeUpgrade(routed, { waitUntil: vi.fn() })('edge-cold-refused');
    expect(refused.status).toBe(503);
    expect(JSON.parse(String(refused.body))).toMatchObject({
      error: 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE',
    });
    expect(routed.roomFetch).not.toHaveBeenCalled();
    expect(control.statusReads).toHaveBeenCalledTimes(1);
    expect(diagnosticEvents(log)).toEqual([
      expect.objectContaining({
        scope: 'signaling_edge',
        event: 'maintenance_unavailable',
        reason: 'error',
        operation: 'maintenance_gate',
        status: 503,
        roomCode: '000001',
      }),
    ]);
    expect(metrics.events).toEqual([]);
  });

  it('counts a PRO socket closed on an old maintenance state after a failed refresh apart, and names why', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
    const log = vi.fn();
    vi.spyOn(console, 'log').mockImplementation(log);
    const metrics = createMetricsEnv();
    const env: Record<string, unknown> = { PRO_SIGNALING_SECRET, ...metrics.env };
    const state = new FakeDurableObjectState();
    const room = new workerModule.MusixquareRoom(state, env);
    const member = await joinProMember(room, {
      participantId: 'maintenance-closed-stale',
      presenceIncarnationId: 'maintenance-closed-stale-presence',
      jti: 'maintenance-closed-stale-ticket',
    });
    const control = switchableProControl('maintenance');
    env.MUSIXQUARE_SERVICE_CONTROL = control.binding;
    // The isolate read maintenance before; its next refresh fails.
    await readFailStaticServiceMaintenance(env);
    control.set('error');
    vi.setSystemTime(Date.now() + 1_001);
    await readFailStaticServiceMaintenance(env, { context: { waitUntil: vi.fn() } });
    await vi.advanceTimersByTimeAsync(0);

    await room.webSocketMessage(member, clockFrame(1));
    expect(member.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'SERVICE_MAINTENANCE' });
    await state.flushWaitUntil();
    expect(
      metrics.events
        .map((entry) => entry.event)
        .filter((event) => event.startsWith('pro_realtime_maintenance')),
    ).toEqual(['pro_realtime_maintenance_closed', 'pro_realtime_maintenance_closed_stale']);
    expect(diagnosticEvents(log)).toEqual([
      expect.objectContaining({
        scope: 'signaling',
        event: 'maintenance_stale_refused',
        reason: 'error',
        operation: 'maintenance_gate',
      }),
    ]);
    expect(control.statusReads).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'an unreadable control state',
      'error',
      ['pro_realtime_maintenance_closed', 'pro_realtime_maintenance_closed_unavailable'],
    ],
    ['maintenance', 'maintenance', ['pro_realtime_maintenance_closed']],
  ] as const)(
    'counts a PRO socket the maintenance gate closes for %s, while maintenance reads as enabled',
    async (_label, mode, expected) => {
      const log = vi.fn();
      vi.spyOn(console, 'log').mockImplementation(log);
      const metrics = createMetricsEnv();
      const env: Record<string, unknown> = { PRO_SIGNALING_SECRET, ...metrics.env };
      const state = new FakeDurableObjectState();
      const room = new workerModule.MusixquareRoom(state, env);
      const member = await joinProMember(room, {
        participantId: `maintenance-closed-${mode}`,
        presenceIncarnationId: `maintenance-closed-${mode}-presence`,
        jti: `maintenance-closed-${mode}-ticket`,
      });
      env.MUSIXQUARE_SERVICE_CONTROL = switchableProControl(mode).binding;
      await room.webSocketMessage(member, clockFrame(1));
      expect(member.closeEvents.at(-1)).toEqual({ code: 1012, reason: 'SERVICE_MAINTENANCE' });
      await state.flushWaitUntil();
      expect(
        metrics.events
          .map((entry) => entry.event)
          .filter((event) => event.startsWith('pro_realtime_maintenance')),
      ).toEqual(expected);
      // Only the refusal without a usable state is a diagnostic; known
      // maintenance is the operator's intent.
      expect(diagnosticEvents(log)).toEqual(
        mode === 'error'
          ? [
              expect.objectContaining({
                scope: 'signaling',
                event: 'maintenance_unavailable',
                reason: 'error',
                operation: 'maintenance_gate',
              }),
            ]
          : [],
      );
    },
  );
});

describe('PRO signaling four-timestamp clock replies', () => {
  it('stamps a PRO clock reply with its arrival before any await and with its send', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
    const env: Record<string, unknown> = { PRO_SIGNALING_SECRET };
    const room = new workerModule.MusixquareRoom(new FakeDurableObjectState(), env);
    const member = await joinProMember(room, {
      participantId: 'clock-stamps-member',
      presenceIncarnationId: 'clock-stamps-presence-001',
      jti: 'clock-stamps-ticket-00001',
    });
    const sendTimes: number[] = [];
    const send = member.send.bind(member);
    member.send = (data: string) => {
      sendTimes.push(Date.now());
      send(data);
    };
    // A cold isolate's first maintenance read stands in for any wait between
    // the frame's arrival and the reply: 41 ms here.
    env.MUSIXQUARE_SERVICE_CONTROL = {
      getByName: vi.fn(() => ({
        fetch: vi.fn(async () => {
          vi.setSystemTime(Date.now() + 41);
          return new originalResponse(null, {
            headers: {
              [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
              [SERVICE_CONTROL_STATUS_ENABLED_HEADER]: '0',
              [SERVICE_CONTROL_STATUS_REVISION_HEADER]: '0',
              [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: 'null',
              [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: 'null',
            },
          });
        }),
      })),
    };
    const arrivedAtMs = Date.now();
    await room.webSocketMessage(
      member,
      JSON.stringify({
        type: 'pro-realtime',
        version: 1,
        eventId: 'clock-stamps-event-000001',
        channel: 'clock',
        payload: { requestId: 7, clientSentAtMs: 1234 },
      }),
    );
    expect(Date.now()).toBe(arrivedAtMs + 41);
    // t1 is the arrival, taken before the read; t2 is taken after it, at the
    // send itself. Both are integer milliseconds, and nothing else is sent.
    expect(sent(member).at(-1)).toEqual({
      type: 'pro-clock',
      version: 2,
      requestId: 7,
      clientSentAtMs: 1234,
      serverReceivedAtMs: arrivedAtMs,
      serverSentAtMs: arrivedAtMs + 41,
    });
    expect(sendTimes.at(-1)).toBe(arrivedAtMs + 41);
    // The request frame keeps its exact keys.
    for (const extra of [
      { serverProcessingMs: 0 },
      { serverReceivedAtMs: 0 },
      { serverSentAtMs: 0 },
    ]) {
      expect(
        signalingProtocol.normalizeProRealtimeFrame({
          type: 'pro-realtime',
          version: 1,
          eventId: 'clock-stamps-request-0001',
          channel: 'clock',
          payload: { requestId: 8, clientSentAtMs: 1234, ...extra },
        }),
      ).toBeNull();
    }
    expect(
      signalingProtocol.normalizeProRealtimeFrame({
        type: 'pro-realtime',
        version: 1,
        eventId: 'clock-stamps-request-0002',
        channel: 'clock',
        payload: { requestId: 8, clientSentAtMs: 1234 },
      }),
    ).toMatchObject({ channel: 'clock', payload: { requestId: 8, clientSentAtMs: 1234 } });
  });
});
