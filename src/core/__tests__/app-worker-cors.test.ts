import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash, createHmac } from 'node:crypto';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import appWorker, {
  cleanupExpiredProRoomAdminAuditForTests,
  ensureAdminProRoomRegistryForTests,
  fetchAndConsumeWithTimeout,
  readResponseBodyLimitedForTests,
  purgeProRoomAccountAuthorityForTests,
  reconcileOwnerTransferSagasForTests,
  recordOwnerTransferIntentForTests,
  reconcileStaleAdminProRoomActivationsForTests,
  retireDecommissionedAccountProRoomEdgesForTests,
  sanitizeSoroArticleHtmlForTests,
} from '../../../cloudflare/app-worker.ts';
import { resetWorkerLogForTests } from '../../../cloudflare/worker-log.ts';
import { deriveDeveloperApiKeyDigest } from '../../../cloudflare/developer-api-worker.ts';
import { runDeveloperApiKeyCli } from '../../../scripts/developer-api-key.mts';
import {
  MusixquareProRoom,
  MusixquareServiceControl,
} from '../../../cloudflare/pro-room-worker.ts';
import { createAtomicRateControlBinding } from './service-control-rate-limit-fixture.ts';
import { maintenanceControlResponse } from './service-control-response-fixture.ts';
import {
  readServiceMaintenance,
  updateAdminAnnouncementControl,
  SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_ENABLED_HEADER,
  SERVICE_CONTROL_STATUS_REVISION_HEADER,
  SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_VERSION_HEADER,
} from '../../../cloudflare/service-maintenance.ts';
import { LANGUAGE_OPTIONS } from '../../i18n/locales.ts';
import { COPYRIGHT_YEAR } from '../copyright-year.ts';
import {
  inlineStyles,
  publicFontCssProblems,
  publicFontLinkProblems,
} from '../../../scripts/lib/public-font-pages.mts';
import { accountSessionCookie } from './helpers/account-session-cookie.ts';
import { verifyAccountAssertion } from '../../../cloudflare/account-assertion.ts';

/** A signed-in browser for the stubbed account stores, whose session row names the same time. */
const STUB_SESSION_CREATED_AT = 1_700_000_000_000;
const STUB_SESSION_COOKIE = accountSessionCookie(
  'S'.repeat(43),
  STUB_SESSION_CREATED_AT,
  'session-pepper-for-tests-at-least-32-bytes',
);
const PRODUCT_VERSION = (
  JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;
const NON_ENGLISH_LOCALE_CODES = LANGUAGE_OPTIONS.filter(({ code }) => code !== 'en').map(
  ({ code }) => code,
);
const LOCALIZED_PAGE_ASSET_RE = new RegExp(
  `^/(${NON_ENGLISH_LOCALE_CODES.join('|')})/(index|about)\\.html$`,
);
const CUSTOM_404_HTML = await readFile(
  new URL('../../../public/404.html', import.meta.url),
  'utf8',
);

const proGrantMigration = await readFile(
  new URL('../../../cloudflare/admin-metrics.pro-grants.migration.sql', import.meta.url),
  'utf8',
);
const adminMetricsSchema = await readFile(
  new URL('../../../cloudflare/admin-metrics.schema.sql', import.meta.url),
  'utf8',
);
const authSchema = await readFile(
  new URL('../../../cloudflare/auth.schema.sql', import.meta.url),
  'utf8',
);
const soroVisibilityMigration = await readFile(
  new URL(
    '../../../cloudflare/admin-metrics.soro-article-visibility.migration.sql',
    import.meta.url,
  ),
  'utf8',
);
const sqlite = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const centralEntitlementDatabases = new Set<DatabaseSync>();
const CENTRAL_ENTITLEMENT_SQL_RE =
  /mxqr_pro_(?:grant(?:_|\b)|account_entitlements\b|account_deletion_fences\b)/i;

function projectCanonicalAdminStatusFixture(
  request: Request,
  db: unknown,
  status: string,
  suspensionReason: string | null = null,
) {
  // Reuse the real projection SQL/validation for single-state service fixtures;
  // full DO-lane ordering is exercised in pro-room-worker.test.ts.
  return MusixquareProRoom.prototype.handleInternalStatusProjection.call(
    {
      activeRoom: {
        roomCode: request.headers.get('x-mxqr-pro-room-code'),
        roomGeneration: Number(request.headers.get('x-mxqr-pro-room-generation')),
        provisioned: true,
        status,
        suspensionReason,
      },
      env: { MUSIXQUARE_ADMIN_DB: db },
    } as never,
    request,
  );
}

function createAnnouncementControlBinding(
  beforeFetch?: (request: Request) => void | Promise<void>,
) {
  const controls = new Map<string, MusixquareServiceControl>();
  const controlForName = (name: string) => {
    const existing = controls.get(name);
    if (existing) return existing;
    const data = new Map<string, unknown>();
    const storage = {
      async get(key: string) {
        return structuredClone(data.get(key));
      },
      async put(entries: Record<string, unknown>) {
        for (const [key, value] of Object.entries(entries)) {
          data.set(key, structuredClone(value));
        }
      },
    };
    const control = new MusixquareServiceControl({
      id: { name },
      storage,
      blockConcurrencyWhile: async (callback: () => Promise<void>) => callback(),
    });
    controls.set(name, control);
    return control;
  };
  return {
    idFromName: vi.fn((name: string) => name),
    get: vi.fn((name: string) => ({
      fetch: async (request: Request) => {
        await beforeFetch?.(request);
        return controlForName(name).fetch(request);
      },
    })),
  };
}

type CentralSqlValue = string | number | bigint | Uint8Array | null;

class CentralEntitlementStatement {
  constructor(
    private readonly statement: StatementSync,
    private readonly values: readonly CentralSqlValue[] = [],
  ) {}

  bind(...values: CentralSqlValue[]) {
    return new CentralEntitlementStatement(this.statement, values);
  }

  async first() {
    return (this.statement.get(...this.values) as Record<string, unknown> | undefined) ?? null;
  }

  async all() {
    return { results: this.statement.all(...this.values) as Record<string, unknown>[] };
  }

  async run() {
    const result = this.statement.run(...this.values);
    return { success: true, meta: { changes: Number(result.changes) } };
  }
}

interface CentralEntitlementSeed {
  accountId: string;
  roomCode: string;
  roomGeneration: number;
  sourceKind?: 'grant' | 'legacy_activation' | 'owner_transfer';
  sourceRef: string;
  transferRequestId?: string | null;
  status:
    | 'reserved'
    | 'active'
    | 'suspended'
    | 'transfer_source_reserved'
    | 'transfer_source_active'
    | 'transfer_source_suspended'
    | 'transfer_source_orphaned'
    | 'transfer_target_pending'
    | 'transferred'
    | 'orphaned'
    | 'revoked';
}

function createSoroVisibilityDatabase() {
  const database = new sqlite.DatabaseSync(':memory:');
  database.exec(soroVisibilityMigration);
  centralEntitlementDatabases.add(database);
  return { prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)) };
}

function ownerTransferClaimFixture(input: {
  roomCode: string;
  roomGeneration: number;
  targetAccountId: string;
  claimGeneration: number;
}) {
  const payload = {
    v: 1,
    purpose: 'pro-room-owner-transfer',
    ...input,
    ownerAuthorityEpoch: 1,
    iat: Date.now(),
    exp: Date.now() + 5 * 60_000,
    nonce: 'N'.repeat(22),
  };
  return `v1.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${'S'.repeat(43)}`;
}

type OwnerTransferIssuanceRecorder = (
  db: unknown,
  input: {
    roomCode: string;
    roomGeneration: number;
    claimGeneration: number;
    targetAccountId: string;
    expiresAtMs: number;
  },
  nowMs: number,
) => Promise<boolean>;

interface AppOwnershipTimestampHelpers {
  recordOwnerTransferIssuance: OwnerTransferIssuanceRecorder;
  revokeDeveloperApiKeysForAuthorityChange: (
    env: unknown,
    roomCode: string,
    roomGeneration: number,
    write:
      | {
          source: 'account-delete';
          reason: 'owner_account_deleted';
          fenceDigest: string;
          expected: string | null;
        }
      | {
          source: 'owner-transfer' | 'legacy-owner-detach';
          reason: 'ownership_transfer_pending';
          fenceDigest: string;
          expected: 'any';
        },
  ) => Promise<{ revokedAtMs: number; revokedKeyCount: number; fenceStatus: string }>;
}

let ownershipTimestampHelpers: Promise<AppOwnershipTimestampHelpers> | undefined;
function loadAppOwnershipTimestampHelpers() {
  return (ownershipTimestampHelpers ??= (async () => {
    const sourceUrl = new URL('../../../cloudflare/app-worker.ts', import.meta.url);
    const result = await build({
      stdin: {
        contents: `${await readFile(sourceUrl, 'utf8')}\nexport { recordOwnerTransferIssuance, revokeDeveloperApiKeysForAuthorityChange };`,
        resolveDir: fileURLToPath(new URL('.', sourceUrl)),
        sourcefile: 'app-worker-issuance-test.ts',
        loader: 'ts',
      },
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'es2022',
      write: false,
    });
    const source = result.outputFiles[0]?.text;
    if (!source) throw new Error('Missing compiled App Worker issuance helper');
    return (await import(
      /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
    )) as AppOwnershipTimestampHelpers;
  })());
}

async function loadOwnerTransferIssuanceRecorder() {
  return (await loadAppOwnershipTimestampHelpers()).recordOwnerTransferIssuance;
}

describe('owner-transfer issuance generation ordering', () => {
  it('records the newer claim when its earlier-started D1 update follows the older response', async () => {
    const record = await loadOwnerTransferIssuanceRecorder();
    const now = Date.now();
    const database = new sqlite.DatabaseSync(':memory:');
    database.exec(adminMetricsSchema);
    centralEntitlementDatabases.add(database);
    let arrived!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const db = {
      prepare: (sql: string) => {
        const statement = new CentralEntitlementStatement(database.prepare(sql));
        if (!sql.includes("SET state = 'superseded', updated_at")) return statement;
        return {
          bind: (...values: CentralSqlValue[]) => ({
            run: async () => {
              if (values[2] === 2) {
                arrived();
                await gate;
              }
              return statement.bind(...values).run();
            },
          }),
        };
      },
    };
    const identity = {
      roomCode: '000123',
      roomGeneration: 7,
      targetAccountId: `acct_${'a'.repeat(22)}`,
      expiresAtMs: now + 300_000,
    };
    // An older DO response reaches App later while the newer response's D1
    // UPDATE is still in flight. Both rows use actual tracked CHECK constraints.
    const newer = record(db, { ...identity, claimGeneration: 2 }, now);
    await waiting;
    try {
      expect(await record(db, { ...identity, claimGeneration: 1 }, now + 1)).toBe(true);
    } finally {
      release();
    }
    await expect(newer).resolves.toBe(true);
    expect(
      database
        .prepare(
          'SELECT claim_generation, state, issued_at, updated_at FROM mxqr_pro_room_owner_transfer_issuances ORDER BY claim_generation',
        )
        .all(),
    ).toEqual([
      { claim_generation: 1, state: 'superseded', issued_at: now + 1, updated_at: now + 1 },
      { claim_generation: 2, state: 'issued', issued_at: now, updated_at: now },
    ]);
  });

  it.each([
    [1, 2],
    [2, 1],
  ])('preserves the newest claim when App records arrive %i then %i', async (...order) => {
    const record = await loadOwnerTransferIssuanceRecorder();
    vi.useFakeTimers();
    const now = Date.parse('2026-09-05T00:00:00Z');
    vi.setSystemTime(now);
    const database = new sqlite.DatabaseSync(':memory:');
    database.exec(adminMetricsSchema);
    centralEntitlementDatabases.add(database);
    const db = { prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)) };
    const identity = {
      roomCode: '000123',
      roomGeneration: 7,
      targetAccountId: `acct_${'a'.repeat(22)}`,
      expiresAtMs: now + 5 * 60_000,
    };
    let newest = 0;
    for (const [index, claimGeneration] of order.entries()) {
      // DO generations were issued 1 then 2. Only their App response/ledger
      // arrival order differs, which must never invalidate the newer claim.
      expect(await record(db, { ...identity, claimGeneration }, now + index)).toBe(
        claimGeneration >= newest,
      );
      newest = Math.max(newest, claimGeneration);
    }
    const rows = () =>
      database
        .prepare(
          'SELECT claim_generation, state FROM mxqr_pro_room_owner_transfer_issuances WHERE room_code = ? AND room_generation = ? ORDER BY claim_generation',
        )
        .all(identity.roomCode, identity.roomGeneration);
    expect(rows().find((row) => row.claim_generation === 2)?.state).toBe('issued');
    expect(rows().find((row) => row.claim_generation === 1)?.state).not.toBe('issued');
    expect(await record(db, { ...identity, claimGeneration: 2 }, now + 3)).toBe(true);
    expect(await record(db, { ...identity, claimGeneration: 1 }, now + 4)).toBe(false);
    expect(rows().find((row) => row.claim_generation === 2)?.state).toBe('issued');
    const claimToken = ownerTransferClaimFixture({
      roomCode: identity.roomCode,
      roomGeneration: identity.roomGeneration,
      targetAccountId: identity.targetAccountId,
      claimGeneration: 2,
    });
    await expect(
      recordOwnerTransferIntentForTests(
        db,
        {
          ...identity,
          body: new TextEncoder().encode(
            JSON.stringify({ claimToken, requestId: 'request_current_12345' }),
          ),
        },
        now + 5,
      ),
    ).resolves.toMatchObject({ state: 'intent' });
    // Claim counters are scoped to the immutable room incarnation.
    expect(await record(db, { ...identity, roomGeneration: 8, claimGeneration: 1 }, now + 6)).toBe(
      true,
    );
    expect(await record(db, { ...identity, roomCode: '000124', claimGeneration: 1 }, now + 7)).toBe(
      true,
    );
    expect(rows().find((row) => row.claim_generation === 2)?.state).toBe('issued');
  });
});

describe('owner-transfer authority fence timestamp ordering', () => {
  it.each([null, 'P'.repeat(43)])(
    'keeps a successor transfer fence when old cleanup captured %s',
    async (capturedDigest) => {
      const { revokeDeveloperApiKeysForAuthorityChange: revoke } =
        await loadAppOwnershipTimestampHelpers();
      const database = new sqlite.DatabaseSync(':memory:');
      database.exec(
        await readFile(
          new URL('../../../cloudflare/developer-api.schema.sql', import.meta.url),
          'utf8',
        ),
      );
      centralEntitlementDatabases.add(database);
      const db = {
        prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
        batch: async (statements: CentralEntitlementStatement[]) => {
          database.exec('BEGIN IMMEDIATE');
          try {
            const results = [];
            for (const statement of statements) results.push(await statement.run());
            database.exec('COMMIT');
            return results;
          } catch (error) {
            database.exec('ROLLBACK');
            throw error;
          }
        },
      };
      const now = Date.now();
      const successorDigest = 'T'.repeat(43);
      database
        .prepare(
          `INSERT INTO mxqr_developer_api_room_authority_fences
        (room_code, room_generation, status, reason, fence_digest, fenced_at, updated_at)
        VALUES ('000123', 7, 'cleared', 'ownership_transfer_pending', ?, ?, ?)`,
        )
        .run(successorDigest, now, now);
      database
        .prepare(
          `INSERT INTO mxqr_developer_api_keys
        (key_id, room_code, room_generation, authority_epoch, label, secret_digest, scope_mask,
         status, created_at, updated_at, expires_at)
        VALUES (?, '000123', 7, 3, 'New owner key', ?, 1, 'active', ?, ?, ?)`,
        )
        .run('K'.repeat(16), 'S'.repeat(43), now, now, now + 60000);
      const oldRemovalDigest = 'R'.repeat(43);
      const invoke = (expected: string | null) =>
        revoke({ DEVELOPER_API_DB: db }, '000123', 7, {
          source: 'account-delete',
          reason: 'owner_account_deleted',
          fenceDigest: oldRemovalDigest,
          expected,
        });
      await expect(invoke(capturedDigest)).rejects.toThrow(
        'DEVELOPER_API_AUTHORITY_FENCE_NOT_CONFIRMED',
      );
      expect(
        database
          .prepare('SELECT status, fence_digest FROM mxqr_developer_api_room_authority_fences')
          .get(),
      ).toEqual({ status: 'cleared', fence_digest: successorDigest });
      expect(database.prepare('SELECT status FROM mxqr_developer_api_keys').get()?.status).toBe(
        'active',
      );
      // A current deletion may replace the captured predecessor. Its exact
      // retry stays valid, including after that same removal was cleared.
      await expect(invoke(successorDigest)).resolves.toMatchObject({
        fenceStatus: 'active',
        revokedKeyCount: 1,
      });
      await expect(invoke(successorDigest)).resolves.toMatchObject({
        fenceStatus: 'active',
        revokedKeyCount: 0,
      });
      database
        .prepare("UPDATE mxqr_developer_api_room_authority_fences SET status = 'cleared'")
        .run();
      await expect(invoke(successorDigest)).resolves.toMatchObject({
        fenceStatus: 'cleared',
        revokedKeyCount: 0,
      });
    },
  );

  it('does not call a revocation done while a key of the room is still active', async () => {
    const { revokeDeveloperApiKeysForAuthorityChange: revoke } =
      await loadAppOwnershipTimestampHelpers();
    const database = new sqlite.DatabaseSync(':memory:');
    database.exec(
      await readFile(
        new URL('../../../cloudflare/developer-api.schema.sql', import.meta.url),
        'utf8',
      ),
    );
    centralEntitlementDatabases.add(database);
    const now = Date.now();
    database
      .prepare(
        `INSERT INTO mxqr_developer_api_keys
          (key_id, room_code, room_generation, authority_epoch, label, secret_digest, scope_mask,
           status, created_at, updated_at, expires_at)
         VALUES (?, '000123', 7, 3, 'Old owner key', ?, 1, 'active', ?, ?, ?)`,
      )
      .run('K'.repeat(16), 'S'.repeat(43), now, now, now + 60_000);
    let revokesKeys = false;
    const db = {
      prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
      // Reports every statement as run, although the second one did not reach the keys.
      batch: async (statements: CentralEntitlementStatement[]) => {
        const results = [];
        for (const [index, statement] of statements.entries()) {
          results.push(
            index === 1 && !revokesKeys
              ? { success: true, meta: { changes: 1 } }
              : await statement.run(),
          );
        }
        return results;
      },
    };
    const invoke = () =>
      revoke({ DEVELOPER_API_DB: db }, '000123', 7, {
        source: 'owner-transfer',
        reason: 'ownership_transfer_pending',
        fenceDigest: 'F'.repeat(43),
        expected: 'any',
      });
    await expect(invoke()).rejects.toThrow('DEVELOPER_API_AUTHORITY_REVOCATION_INCOMPLETE');
    revokesKeys = true;
    await expect(invoke()).resolves.toMatchObject({ fenceStatus: 'active', revokedKeyCount: 1 });
  });

  it.each(['active', 'cleared'] as const)(
    'keeps a late identical retry durable after its successor fence becomes %s',
    async (finalStatus) => {
      const { revokeDeveloperApiKeysForAuthorityChange: revoke } =
        await loadAppOwnershipTimestampHelpers();
      vi.useFakeTimers();
      const now = Date.parse('2026-09-05T00:00:00Z');
      vi.setSystemTime(now);
      const database = new sqlite.DatabaseSync(':memory:');
      database.exec(
        await readFile(
          new URL('../../../cloudflare/developer-api.schema.sql', import.meta.url),
          'utf8',
        ),
      );
      centralEntitlementDatabases.add(database);
      let arrived!: () => void;
      let release!: () => void;
      const waiting = new Promise<void>((resolve) => {
        arrived = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let batches = 0;
      const db = {
        prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
        batch: async (statements: CentralEntitlementStatement[]) => {
          if (batches++ === 0) {
            arrived();
            await gate;
          }
          database.exec('BEGIN IMMEDIATE');
          try {
            const results = [];
            for (const statement of statements) results.push(await statement.run());
            database.exec('COMMIT');
            return results;
          } catch (error) {
            database.exec('ROLLBACK');
            throw error;
          }
        },
      };
      const invoke = () =>
        revoke({ DEVELOPER_API_DB: db }, '000123', 7, {
          source: 'owner-transfer',
          reason: 'ownership_transfer_pending',
          fenceDigest: 'F'.repeat(43),
          expected: 'any',
        });
      const earlier = invoke();
      await waiting;
      try {
        vi.setSystemTime(now + 1);
        await expect(invoke()).resolves.toMatchObject({
          fenceStatus: 'active',
          revokedKeyCount: 0,
        });
        if (finalStatus === 'cleared') {
          database
            .prepare(
              "UPDATE mxqr_developer_api_room_authority_fences SET status = 'cleared', updated_at = ?",
            )
            .run(now + 2);
        }
      } finally {
        release();
      }
      await expect(earlier).resolves.toMatchObject({
        fenceStatus: finalStatus,
        revokedKeyCount: 0,
      });
      expect(
        database
          .prepare(
            'SELECT status, fenced_at, updated_at FROM mxqr_developer_api_room_authority_fences',
          )
          .get(),
      ).toEqual({
        status: finalStatus,
        fenced_at: now + 1,
        updated_at: now + (finalStatus === 'cleared' ? 2 : 1),
      });
    },
  );
});

describe('owner-transfer intent allocation admission', () => {
  it('keeps repeated unissued public claims out of the saga and records only one fixed failure audit', async () => {
    const database = new sqlite.DatabaseSync(':memory:');
    database.exec(adminMetricsSchema);
    centralEntitlementDatabases.add(database);
    database
      .prepare(
        `INSERT INTO mxqr_pro_room_registry
      (room_code, label, status, activation_state, room_generation, created_at, updated_at)
      VALUES ('000123', 'Audit room', 'registered', 'active', 0, 1, 1)`,
      )
      .run();
    const accountId = `acct_${'a'.repeat(22)}`;
    const publicFetch = vi.fn(async () =>
      Response.json({ error: 'OWNER_TRANSFER_CLAIM_INVALID' }, { status: 401 }),
    );
    const env = {
      GOOGLE_OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      MXQR_AUTH_SESSION_PEPPER: 'session-pepper-for-tests-at-least-32-bytes',
      MXQR_AUTH_SUBJECT_PEPPER: 'subject-pepper-for-tests-at-least-32-bytes',
      MXQR_OAUTH_STATE_SECRET: 'state-secret-for-tests-at-least-32-bytes',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      MUSIXQUARE_ADMIN_DB: {
        prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
      },
      MUSIXQUARE_AUTH_DB: {
        prepare: (sql: string) => ({
          bind: () => ({
            first: async () =>
              /FROM mxqr_account_sessions s/i.test(sql)
                ? {
                    session_hash: 'session-hash',
                    created_at: STUB_SESSION_CREATED_AT,
                    account_id: accountId,
                    last_seen_at: Date.now(),
                    expires_at: Date.now() + 60_000,
                    nickname: 'Target owner',
                    profile_complete: 1,
                    status: 'active',
                  }
                : null,
            run: async () => ({ meta: { changes: 0 } }),
          }),
        }),
      },
      PRO_ROOM_PUBLIC_API: { fetch: publicFetch },
    };
    const requests = Array.from({ length: 20 }, (_, index) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/pro-room/v1/rooms/000123/owner-transfer', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            Cookie: STUB_SESSION_COOKIE,
          },
          body: JSON.stringify({
            claimToken: 'invalid-claim-with-at-least-32-characters',
            requestId: `invalid_request_${String(index).padStart(2, '0')}`,
          }),
        }),
        env,
      ),
    );
    expect((await Promise.all(requests)).map((response) => response.status)).toEqual(
      Array(20).fill(401),
    );
    expect(publicFetch).not.toHaveBeenCalled();
    expect(
      database.prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_sagas').get()?.n,
    ).toBe(0);
    expect(
      database
        .prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_intent_admissions')
        .get()?.n,
    ).toBe(0);
    expect(database.prepare('SELECT action, result FROM mxqr_pro_room_admin_audit').all()).toEqual([
      { action: 'owner_transfer.prepare', result: 'denied_invalid' },
    ]);
  });

  it('refuses the newPin body of Apps before 9.0.4 before it records an intent or reaches the PRO room', async () => {
    const database = new sqlite.DatabaseSync(':memory:');
    database.exec(adminMetricsSchema);
    centralEntitlementDatabases.add(database);
    database
      .prepare(
        `INSERT INTO mxqr_pro_room_registry
      (room_code, label, status, activation_state, room_generation, created_at, updated_at)
      VALUES ('000123', 'Audit room', 'registered', 'active', 0, 1, 1)`,
      )
      .run();
    const accountId = `acct_${'a'.repeat(22)}`;
    const now = Date.now();
    // An issued claim for this account, so the PIN is the body's only fault.
    database
      .prepare(
        `INSERT INTO mxqr_pro_room_owner_transfer_issuances
      (room_code, room_generation, claim_generation, target_account_id, state, issued_at, expires_at, updated_at)
      VALUES ('000123', 0, 4, ?, 'issued', ?, ?, ?)`,
      )
      .run(accountId, now, now + 5 * 60_000, now);
    const claimToken = ownerTransferClaimFixture({
      roomCode: '000123',
      roomGeneration: 0,
      targetAccountId: accountId,
      claimGeneration: 4,
    });
    const publicFetch = vi.fn(async () =>
      Response.json({ error: 'INVALID_REQUEST' }, { status: 400 }),
    );
    const env = {
      GOOGLE_OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      MXQR_AUTH_SESSION_PEPPER: 'session-pepper-for-tests-at-least-32-bytes',
      MXQR_AUTH_SUBJECT_PEPPER: 'subject-pepper-for-tests-at-least-32-bytes',
      MXQR_OAUTH_STATE_SECRET: 'state-secret-for-tests-at-least-32-bytes',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      MUSIXQUARE_ADMIN_DB: {
        prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
      },
      MUSIXQUARE_AUTH_DB: {
        prepare: (sql: string) => ({
          bind: () => ({
            first: async () =>
              /FROM mxqr_account_sessions s/i.test(sql)
                ? {
                    session_hash: 'session-hash',
                    created_at: STUB_SESSION_CREATED_AT,
                    account_id: accountId,
                    last_seen_at: Date.now(),
                    expires_at: Date.now() + 60_000,
                    nickname: 'Target owner',
                    profile_complete: 1,
                    status: 'active',
                  }
                : null,
            run: async () => ({ meta: { changes: 0 } }),
          }),
        }),
      },
      PRO_ROOM_PUBLIC_API: { fetch: publicFetch },
    };
    for (const newPin of ['12345678', '1234']) {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/pro-room/v1/rooms/000123/owner-transfer', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            Cookie: STUB_SESSION_COOKIE,
          },
          body: JSON.stringify({ claimToken, newPin, requestId: 'pin_body_request_01' }),
        }),
        env,
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    }
    expect(publicFetch).not.toHaveBeenCalled();
    expect(
      database.prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_sagas').get()?.n,
    ).toBe(0);
    expect(
      database
        .prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_intent_admissions')
        .get()?.n,
    ).toBe(0);
    expect(database.prepare('SELECT action, result FROM mxqr_pro_room_admin_audit').all()).toEqual([
      { action: 'owner_transfer.prepare', result: 'denied_invalid_request' },
    ]);
  });

  it('atomically bounds new request IDs per issued claim while preserving exact retries and legacy sagas', async () => {
    vi.useFakeTimers();
    const now = Date.parse('2026-09-05T00:00:00Z');
    vi.setSystemTime(now);
    const database = new sqlite.DatabaseSync(':memory:');
    database.exec(adminMetricsSchema);
    centralEntitlementDatabases.add(database);
    const db = { prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)) };
    const identity = {
      roomCode: '000123',
      roomGeneration: 7,
      targetAccountId: `acct_${'a'.repeat(22)}`,
    };
    const claimToken = ownerTransferClaimFixture({ ...identity, claimGeneration: 4 });
    const body = (requestId: string, token = claimToken) =>
      new TextEncoder().encode(JSON.stringify({ claimToken: token, requestId }));
    const admit = (
      requestId: string,
      token = claimToken,
      targetAccountId = identity.targetAccountId,
    ) =>
      recordOwnerTransferIntentForTests(
        db,
        { ...identity, targetAccountId, body: body(requestId, token) },
        Date.now(),
      );
    await expect(admit('request_unissued_01')).rejects.toThrow('OWNER_TRANSFER_CLAIM_INVALID');
    expect(
      database
        .prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_intent_admissions')
        .get()?.n,
    ).toBe(0);
    database
      .prepare(
        `INSERT INTO mxqr_pro_room_owner_transfer_issuances
      (room_code, room_generation, claim_generation, target_account_id, state, issued_at, expires_at, updated_at)
      VALUES (?, ?, 4, ?, 'issued', ?, ?, ?)`,
      )
      .run(
        identity.roomCode,
        identity.roomGeneration,
        identity.targetAccountId,
        now,
        now + 5 * 60_000,
        now,
      );
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        admit(`request_parallel_${String(index).padStart(2, '0')}`),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(10);
    expect(
      results
        .filter((result) => result.status === 'rejected')
        .map((result) => String((result as PromiseRejectedResult).reason)),
    ).toEqual(Array(10).fill('Error: RATE_LIMITED'));
    expect(
      database.prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_sagas').get()?.n,
    ).toBe(10);
    expect(
      database
        .prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_intent_admissions')
        .get()?.n,
    ).toBe(10);
    await expect(admit('request_parallel_00')).resolves.toMatchObject({ state: 'intent' });
    await expect(
      admit('request_parallel_00', claimToken, `acct_${'b'.repeat(22)}`),
    ).resolves.toBeNull();
    // Another account that holds the link hears so; a selector that names no
    // open issuance learns nothing.
    const otherAccount = `acct_${'b'.repeat(22)}`;
    await expect(admit('request_other_account', claimToken, otherAccount)).rejects.toThrow(
      'OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH',
    );
    for (const guess of [
      { ...identity, claimGeneration: 5 },
      { ...identity, claimGeneration: 4, targetAccountId: `acct_${'c'.repeat(22)}` },
    ]) {
      await expect(
        admit('request_other_account', ownerTransferClaimFixture(guess), otherAccount),
      ).rejects.toThrow('OWNER_TRANSFER_CLAIM_INVALID');
    }
    vi.setSystemTime(now + 20 * 60_000);
    await expect(admit('request_other_account', claimToken, otherAccount)).rejects.toThrow(
      'OWNER_TRANSFER_CLAIM_INVALID',
    );
    database
      .prepare(
        `UPDATE mxqr_pro_room_owner_transfer_sagas SET state='complete', claim_generation=4,
      transfer_id=?, fence_digest=?, prepared_at=? WHERE request_id='request_parallel_00'`,
      )
      .run(`transfer_${'t'.repeat(22)}`, 'f'.repeat(43), now);
    await expect(admit('request_parallel_00')).resolves.toMatchObject({ state: 'complete' });
    await expect(admit('request_after_expiry')).rejects.toThrow('OWNER_TRANSFER_CLAIM_INVALID');
    database
      .prepare(
        `INSERT INTO mxqr_pro_room_owner_transfer_sagas
      (room_code, room_generation, request_id, target_account_id, state, intent_at, expires_at, updated_at)
      VALUES (?, ?, 'legacy_request_0001', ?, 'intent', ?, ?, ?)`,
      )
      .run(
        identity.roomCode,
        identity.roomGeneration,
        identity.targetAccountId,
        now,
        now + 15 * 60_000,
        now,
      );
    await expect(
      admit('legacy_request_0001', 'opaque-legacy-claim-with-at-least-32-characters'),
    ).resolves.toMatchObject({ state: 'intent' });
    database
      .prepare(
        "UPDATE mxqr_pro_room_owner_transfer_sagas SET state='expired' WHERE request_id='legacy_request_0001'",
      )
      .run();
    await expect(admit('legacy_request_0001')).resolves.toBeNull();
    expect(
      database
        .prepare('SELECT COUNT(*) AS n FROM mxqr_pro_room_owner_transfer_intent_admissions')
        .get()?.n,
    ).toBe(10);
    for (const token of [
      'v1.!!!!.' + 'S'.repeat(43),
      'v1.wK8.' + 'S'.repeat(43),
      'v1.' +
        Buffer.from(JSON.stringify({ purpose: 'pro-room-owner-transfer' })).toString('base64url') +
        '.' +
        'S'.repeat(43),
    ]) {
      await expect(admit('malformed_request_01', token)).rejects.toThrow();
    }
  });
});

describe('legacy locale aliases', () => {
  it.each([
    '/constructor/',
    '/__proto__/',
    '/constructor/about',
    '/about?lang=constructor',
    '/about?lang=__proto__',
  ])('does not interpret prototype names as locale aliases: %s', async (pathname) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<rss><channel></channel></rss>')),
    );
    const response = await appWorker.fetch(new Request(`https://musixquare.com${pathname}`), {
      ASSETS: {
        fetch: async () =>
          new Response('<html><head></head><body>Content</body></html>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      },
    });
    expect(response.headers.get('Location')).toBeNull();
    expect(response.status).not.toBe(301);
  });
});

function withCentralEntitlementLedger(
  delegate: Record<string, any>,
  seeds: CentralEntitlementSeed[] = [],
) {
  const database = new sqlite.DatabaseSync(':memory:');
  database.exec(`
    CREATE TABLE mxqr_pro_room_registry (
      room_code TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      status TEXT NOT NULL,
      suspension_reason TEXT,
      activation_state TEXT NOT NULL,
      room_generation INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  database.exec(proGrantMigration);
  database
    .prepare(
      `INSERT INTO mxqr_pro_grant_audit (actor_id, action, result, created_at)
       VALUES ('system:entitlement-backfill', 'entitlement.backfill', 'complete', 1)`,
    )
    .run();
  for (const seed of seeds) {
    database
      .prepare(
        `INSERT INTO mxqr_pro_account_entitlements (
           account_id, room_code, room_generation, source_kind, source_ref,
           transfer_request_id, status, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, 1)`,
      )
      .run(
        seed.accountId,
        seed.roomCode,
        seed.roomGeneration,
        seed.sourceKind ?? 'legacy_activation',
        seed.sourceRef,
        seed.transferRequestId ?? null,
        seed.status,
      );
  }
  centralEntitlementDatabases.add(database);

  return {
    ...delegate,
    prepare(sql: string) {
      return CENTRAL_ENTITLEMENT_SQL_RE.test(sql)
        ? new CentralEntitlementStatement(database.prepare(sql))
        : delegate.prepare(sql);
    },
    async batch(statements: unknown[]) {
      if (statements.every((statement) => statement instanceof CentralEntitlementStatement)) {
        database.exec('BEGIN IMMEDIATE');
        try {
          const results = [];
          for (const statement of statements as CentralEntitlementStatement[]) {
            results.push(await statement.run());
          }
          database.exec('COMMIT');
          return results;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      }
      if (typeof delegate.batch === 'function') return delegate.batch(statements);
      return Promise.all(
        statements.map((statement) =>
          (statement as { run: () => Promise<unknown> | unknown }).run(),
        ),
      );
    },
  };
}

describe('PRO activation account confirmation', () => {
  function fixture() {
    const authDatabase = new sqlite.DatabaseSync(':memory:');
    authDatabase.exec(authSchema);
    centralEntitlementDatabases.add(authDatabase);
    const adminDatabase = new sqlite.DatabaseSync(':memory:');
    adminDatabase.exec(adminMetricsSchema);
    centralEntitlementDatabases.add(adminDatabase);
    const sessionPepper = 'session-pepper-for-tests-at-least-32-bytes';
    const accountId = `acct_${'A'.repeat(22)}`;
    const otherAccountId = `acct_${'B'.repeat(22)}`;
    const accountToken = 'S'.repeat(43);
    const otherAccountToken = 'T'.repeat(43);
    const nowMs = Date.now();
    for (const [id, token, subject, nickname] of [
      [accountId, accountToken, 'A'.repeat(43), 'First owner'],
      [otherAccountId, otherAccountToken, 'B'.repeat(43), 'Other owner'],
    ]) {
      authDatabase
        .prepare(
          `INSERT INTO mxqr_accounts
           (account_id, google_subject_hash, nickname, profile_complete, status, created_at, updated_at)
           VALUES (?, ?, ?, 1, 'active', ?, ?)`,
        )
        .run(id!, subject!, nickname!, nowMs, nowMs);
      const sessionHash = createHmac('sha256', sessionPepper)
        .update(`account-session:v1\0${token}`)
        .digest('base64url');
      authDatabase
        .prepare(
          `INSERT INTO mxqr_account_sessions
           (session_hash, account_id, created_at, last_seen_at, expires_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(sessionHash, id!, nowMs, nowMs, nowMs + 60_000);
    }
    adminDatabase
      .prepare(
        `INSERT INTO mxqr_pro_room_registry
         (room_code, label, status, activation_state, room_generation, created_at, updated_at)
         VALUES ('000001', 'Confirmation room', 'registered', 'unactivated', 0, 1, 1)`,
      )
      .run();
    adminDatabase
      .prepare(
        `INSERT INTO mxqr_pro_grant_audit (actor_id, action, result, created_at)
         VALUES ('system:entitlement-backfill', 'entitlement.backfill', 'complete', 1)`,
      )
      .run();
    const adminPrepare = vi.fn(
      (sql: string) => new CentralEntitlementStatement(adminDatabase.prepare(sql)),
    );
    const authPrepare = vi.fn(
      (sql: string) => new CentralEntitlementStatement(authDatabase.prepare(sql)),
    );
    const upstreamFetch = vi.fn(async (_request: Request) => Response.json({ ok: true }));
    const env = {
      GOOGLE_OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      MXQR_AUTH_SESSION_PEPPER: sessionPepper,
      MXQR_AUTH_SUBJECT_PEPPER: 'subject-pepper-for-tests-at-least-32-bytes',
      MXQR_OAUTH_STATE_SECRET: 'state-secret-for-tests-at-least-32-bytes',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      MUSIXQUARE_AUTH_DB: { prepare: authPrepare },
      MUSIXQUARE_ADMIN_DB: {
        prepare: adminPrepare,
        async batch(statements: CentralEntitlementStatement[]) {
          return Promise.all(statements.map((statement) => statement.run()));
        },
      },
      PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch },
    };
    // The activation body the App sends (the PRO room refuses the older
    // temporary-PIN body since 2026-10-26); the facade forwards it unchanged.
    const activationBody = {
      claimToken: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}`,
      ownerName: 'Owner',
    };
    return {
      env,
      accountId,
      accountToken,
      otherAccountToken,
      adminDatabase,
      authDatabase,
      authPrepare,
      adminPrepare,
      upstreamFetch,
      activationBody,
      async scopeFor(token = accountToken) {
        const response = await appWorker.fetch(
          new Request('https://musixquare.com/api/auth/session', {
            headers: { Cookie: accountSessionCookie(token, nowMs, sessionPepper) },
          }),
          env,
        );
        expect(response.status).toBe(200);
        const session = (await response.json()) as { statsScope: string };
        expect(session.statsScope).toMatch(/^[A-Za-z0-9_-]{43}$/);
        authPrepare.mockClear();
        adminPrepare.mockClear();
        return session.statsScope;
      },
      activate(expectedScope: string | undefined, token: string | null = accountToken) {
        return appWorker.fetch(
          new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/activation', {
            method: 'POST',
            headers: {
              Origin: 'https://musixquare.com',
              'Content-Type': 'application/json',
              ...(token === null
                ? {}
                : { Cookie: accountSessionCookie(token, nowMs, sessionPepper) }),
              ...(expectedScope === undefined
                ? {}
                : { 'X-MXQR-Account-Expected-Scope': expectedScope }),
              'X-MXQR-Account-Assertion': 'untrusted-browser-assertion',
            },
            body: JSON.stringify(activationBody),
          }),
          env,
        );
      },
    };
  }

  it.each([undefined, '', 'S'.repeat(42), 'S'.repeat(44), '!'.repeat(43), 'S'.repeat(43)])(
    'rejects absent, malformed, or stale confirmation %s before grant or link work',
    async (expectedScope) => {
      const setup = fixture();
      const response = await setup.activate(expectedScope);
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toEqual({ error: 'ACCOUNT_SESSION_CHANGED' });
      expect(setup.upstreamFetch).not.toHaveBeenCalled();
      expect(setup.adminPrepare).not.toHaveBeenCalled();
      expect(setup.authPrepare.mock.calls.map(([sql]) => sql)).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^\s*(?:INSERT|UPDATE|DELETE)\b/i)]),
      );
      expect(
        setup.authDatabase.prepare('SELECT * FROM mxqr_account_pro_room_generations').all(),
      ).toEqual([]);
    },
  );

  it('rejects a replaced cookie after confirmation without linking either account', async () => {
    const setup = fixture();
    const expectedScope = await setup.scopeFor();
    const response = await setup.activate(expectedScope, setup.otherAccountToken);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'ACCOUNT_SESSION_CHANGED' });
    expect(setup.upstreamFetch).not.toHaveBeenCalled();
    expect(setup.adminPrepare).not.toHaveBeenCalled();
    expect(
      setup.authDatabase.prepare('SELECT * FROM mxqr_account_pro_room_generations').all(),
    ).toEqual([]);
  });

  it('preserves login-required for anonymous activation even with a prior confirmation', async () => {
    const setup = fixture();
    const expectedScope = await setup.scopeFor();
    const response = await setup.activate(expectedScope, null);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'ACCOUNT_SESSION_REQUIRED' });
    expect(setup.upstreamFetch).not.toHaveBeenCalled();
    expect(setup.adminPrepare).not.toHaveBeenCalled();
    expect(
      setup.authDatabase.prepare('SELECT * FROM mxqr_account_pro_room_generations').all(),
    ).toEqual([]);
  });

  it('refuses an account that already has another PRO room before the room hears of it', async () => {
    const setup = fixture();
    const expectedScope = await setup.scopeFor();
    setup.adminDatabase
      .prepare(
        `INSERT INTO mxqr_pro_account_entitlements
         (account_id, room_code, room_generation, source_kind, source_ref, status, created_at, updated_at)
         VALUES (?, '000002', 0, 'legacy_activation', 'other-room', 'active', 1, 1)`,
      )
      .run(setup.accountId);
    const response = await setup.activate(expectedScope);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'ACCOUNT_PRO_ROOM_LIMIT_REACHED' });
    expect(setup.upstreamFetch).not.toHaveBeenCalled();
    expect(
      setup.authDatabase.prepare('SELECT * FROM mxqr_account_pro_room_generations').all(),
    ).toEqual([]);
  });

  it('answers with a passing failure when the PRO records cannot be read, and keeps the link', async () => {
    const setup = fixture();
    const expectedScope = await setup.scopeFor();
    setup.adminDatabase.exec(
      'ALTER TABLE mxqr_pro_account_entitlements RENAME TO entitlements_unavailable',
    );
    const response = await setup.activate(expectedScope);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE',
    });
    expect(setup.upstreamFetch).not.toHaveBeenCalled();
  });

  it('forwards a matching confirmation with only server-verified account authority', async () => {
    const setup = fixture();
    const expectedScope = await setup.scopeFor();
    const response = await setup.activate(expectedScope);

    expect(response.status).toBe(200);
    expect(setup.upstreamFetch).toHaveBeenCalledOnce();
    const forwarded = setup.upstreamFetch.mock.calls[0]![0];
    expect(forwarded.headers.get('X-MXQR-Account-Expected-Scope')).toBeNull();
    expect(forwarded.headers.get('Cookie')).toBeNull();
    await expect(forwarded.json()).resolves.toEqual(setup.activationBody);
    await expect(
      verifyAccountAssertion(
        forwarded.headers.get('X-MXQR-Account-Assertion'),
        setup.env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET,
        { audience: 'pro-room', roomCode: '000001', roomGeneration: 0 },
      ),
    ).resolves.toMatchObject({ accountId: setup.accountId, nickname: 'First owner' });
    expect(
      setup.authDatabase
        .prepare(
          'SELECT account_id, room_code, room_generation FROM mxqr_account_pro_room_generations',
        )
        .all(),
    ).toEqual([{ account_id: setup.accountId, room_code: '000001', room_generation: 0 }]);
  });
});

const activeBulkTestControllers = new Set<AbortController>();
const activeBulkTestWork = new Set<Promise<unknown>>();

async function runTrackedBulkTestWork<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  activeBulkTestControllers.add(controller);
  const pending = work(controller.signal);
  activeBulkTestWork.add(pending);
  try {
    return await pending;
  } finally {
    activeBulkTestControllers.delete(controller);
    activeBulkTestWork.delete(pending);
  }
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  signal: AbortSignal,
  operation: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < values.length) {
      if (signal.aborted) throw signal.reason;
      const index = cursor;
      cursor += 1;
      results[index] = await operation(values[index]!, index);
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, values.length) }, () => worker());
  try {
    await Promise.all(workers);
  } catch (error) {
    // Promise.all rejects as soon as one worker fails, but its siblings may
    // still be inside a request. Stop assigning new values and drain every
    // in-flight worker before the tracked outer promise leaves the cleanup set.
    cursor = values.length;
    await Promise.allSettled(workers);
    throw error;
  }
  return results;
}

afterEach(async () => {
  for (const controller of activeBulkTestControllers) {
    controller.abort(new Error('TEST_CLEANUP'));
  }
  await Promise.allSettled([...activeBulkTestWork]);
  activeBulkTestControllers.clear();
  activeBulkTestWork.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const database of centralEntitlementDatabases) database.close();
  centralEntitlementDatabases.clear();
});

describe('app worker bulk-test harness', () => {
  it('drains sibling workers before surfacing the first failure', async () => {
    const firstError = new Error('FIRST_WORKER_FAILED');
    let releaseSibling!: () => void;
    let markSiblingStarted!: () => void;
    const siblingGate = new Promise<void>((resolve) => {
      releaseSibling = resolve;
    });
    const siblingStarted = new Promise<void>((resolve) => {
      markSiblingStarted = resolve;
    });

    const outcome = mapWithConcurrency([0, 1], 2, new AbortController().signal, async (value) => {
      if (value === 0) throw firstError;
      markSiblingStarted();
      await siblingGate;
      return value;
    }).then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );

    await siblingStarted;
    await expect(Promise.race([outcome, Promise.resolve('pending')])).resolves.toBe('pending');

    releaseSibling();
    await expect(outcome).resolves.toEqual({ error: firstError });
  });
});

function createAdminRegistryTelemetryDb(
  options: { failFirstRun?: boolean; failedRuns?: number; failureMessage?: string } = {},
) {
  const database = new sqlite.DatabaseSync(':memory:');
  centralEntitlementDatabases.add(database);
  // The first failedRuns run() calls throw, whichever check issues them.
  let failedRuns = options.failedRuns ?? (options.failFirstRun === true ? 1 : 0);

  const observeFailure = (statement: CentralEntitlementStatement) => ({
    bind(...values: CentralSqlValue[]) {
      return observeFailure(statement.bind(...values));
    },
    all: () => statement.all(),
    first: () => statement.first(),
    async run() {
      if (failedRuns > 0) {
        failedRuns -= 1;
        throw new Error(options.failureMessage ?? 'synthetic registry initialization failure');
      }
      return statement.run();
    },
  });

  return {
    prepare(sql: string) {
      return observeFailure(new CentralEntitlementStatement(database.prepare(sql)));
    },
  };
}

describe('Cloudflare app Worker admin registry schema telemetry', () => {
  const logSpies: Array<{ mockRestore(): void }> = [];
  afterEach(() => {
    for (const spy of logSpies.splice(0)) spy.mockRestore();
  });
  // Silences and records the registry's console events for one test, and is
  // restored even when an assertion fails.
  function captureRegistryLogs() {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    logSpies.push(info, warn);
    return { info, warn };
  }

  it('records one aggregate, identifier-free event for concurrent successful initialization', async () => {
    const { info, warn } = captureRegistryLogs();
    const db = createAdminRegistryTelemetryDb();

    await expect(
      Promise.all([ensureAdminProRoomRegistryForTests(db), ensureAdminProRoomRegistryForTests(db)]),
    ).resolves.toEqual([true, true]);
    await expect(ensureAdminProRoomRegistryForTests(db)).resolves.toBe(true);

    // One shared run: the concurrent caller awaited it and saw no rejection.
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
    const [message, details] = info.mock.calls[0] as [string, Record<string, unknown>];
    expect(message).toBe('[PRO registry] schema ensure');
    expect(Object.keys(details).sort()).toEqual([
      'durationMs',
      'event',
      'outcome',
      'statementCount',
      'statementKinds',
    ]);
    expect(details).toMatchObject({
      event: 'admin_pro_room_registry_schema_ensure',
      outcome: 'ready',
    });
    expect(details.durationMs).toEqual(expect.any(Number));
    expect(details.statementCount).toEqual(expect.any(Number));
    expect(details.statementCount).toBeGreaterThan(0);
    const statementKinds = details.statementKinds as Record<string, number>;
    expect(Object.keys(statementKinds).sort()).toEqual(['ddl', 'other', 'read', 'write']);
    expect(Object.values(statementKinds).reduce((sum, count) => sum + count, 0)).toBe(
      details.statementCount,
    );
    expect(JSON.stringify([message, details])).not.toMatch(
      /CREATE\s+TABLE|ALTER\s+TABLE|room_code|account_id|\b\d{6}\b/iu,
    );
  });

  it('records a failed attempt once and retries the same database cleanly', async () => {
    const { info } = captureRegistryLogs();
    const db = createAdminRegistryTelemetryDb({ failFirstRun: true });

    await expect(ensureAdminProRoomRegistryForTests(db)).rejects.toThrow(
      'synthetic registry initialization failure',
    );
    await expect(ensureAdminProRoomRegistryForTests(db)).resolves.toBe(true);

    expect(info).toHaveBeenCalledTimes(2);
    expect(info.mock.calls.map(([, details]) => (details as { outcome: string }).outcome)).toEqual([
      'error',
      'ready',
    ]);
    const [failure, success] = info.mock.calls.map(
      ([, details]) => details as Record<string, unknown>,
    );
    // Only the error outcome adds the bounded error class.
    expect(Object.keys(failure!).sort()).toEqual([
      'durationMs',
      'errorClass',
      'event',
      'outcome',
      'statementCount',
      'statementKinds',
    ]);
    expect(failure).toMatchObject({ errorClass: 'other', statementCount: 1 });
    expect(success).not.toHaveProperty('errorClass');
    for (const [message, details] of info.mock.calls) {
      expect(JSON.stringify([message, details])).not.toContain(
        'synthetic registry initialization failure',
      );
    }
  });

  it.each([
    ['D1_ERROR: Network connection lost.', 'd1_network'],
    ['D1_ERROR: D1 DB is overloaded. Too many requests queued.', 'd1_overloaded'],
    ['D1_ERROR: Exceeded maximum DB size.', 'd1_other'],
    [
      'This promise was created by a request that has since ended, so it can never settle.',
      'cross_request',
    ],
    ['synthetic registry initialization failure', 'other'],
  ])(
    'classifies the failed check %j as %s without logging its message',
    async (text, errorClass) => {
      const { info } = captureRegistryLogs();
      const db = createAdminRegistryTelemetryDb({ failFirstRun: true, failureMessage: text });

      await expect(ensureAdminProRoomRegistryForTests(db)).rejects.toThrow(text);

      expect(info).toHaveBeenCalledTimes(1);
      expect(info.mock.calls[0]![1]).toMatchObject({ outcome: 'error', errorClass });
      expect(JSON.stringify(info.mock.calls)).not.toContain(text);
    },
  );

  // The shared-check warning tells only workerd's cross-request rejection
  // apart; the failed check's own error event carries the full class.
  it.each([
    ['synthetic registry initialization failure', 'other', 'other'],
    ['D1_ERROR: Network connection lost.', 'd1_network', 'other'],
    [
      'This promise was created by a request that has since ended, so it can never settle.',
      'cross_request',
      'cross_request',
    ],
  ])(
    'runs its own check after a shared check it awaited rejects with %j',
    async (text, errorClass, sharedClass) => {
      const { info, warn } = captureRegistryLogs();
      const db = createAdminRegistryTelemetryDb({ failFirstRun: true, failureMessage: text });

      const [creator, waiter] = await Promise.allSettled([
        ensureAdminProRoomRegistryForTests(db),
        ensureAdminProRoomRegistryForTests(db),
      ]);
      expect(creator).toMatchObject({ status: 'rejected', reason: { message: text } });
      expect(waiter).toEqual({ status: 'fulfilled', value: true });
      // The waiter's check is cached for later callers.
      await expect(ensureAdminProRoomRegistryForTests(db)).resolves.toBe(true);

      expect(
        info.mock.calls.map(([, details]) => {
          const { outcome, errorClass: logged } = details as Record<string, unknown>;
          return [outcome, logged];
        }),
      ).toEqual([
        ['error', errorClass],
        ['ready', undefined],
      ]);
      expect(warn.mock.calls).toEqual([
        [
          '[PRO registry] shared schema check rejected',
          { event: 'admin_pro_room_registry_shared_check_rejected', errorClass: sharedClass },
        ],
      ]);
      expect(JSON.stringify([info.mock.calls, warn.mock.calls])).not.toContain(text);
    },
  );

  it('keeps a newer cached check when an older check of the same database fails', async () => {
    const { info, warn } = captureRegistryLogs();
    // The creator's check fails, so both waiters run their own: the first
    // waiter's check fails too, after the second waiter's check replaced it.
    const db = createAdminRegistryTelemetryDb({ failedRuns: 2 });

    const outcomes = await Promise.allSettled([
      ensureAdminProRoomRegistryForTests(db),
      ensureAdminProRoomRegistryForTests(db),
      ensureAdminProRoomRegistryForTests(db),
    ]);
    expect(outcomes.map(({ status }) => status)).toEqual(['rejected', 'rejected', 'fulfilled']);
    // The failed older check did not evict the newer one, so no fourth check runs.
    await expect(ensureAdminProRoomRegistryForTests(db)).resolves.toBe(true);

    expect(info.mock.calls.map(([, details]) => (details as { outcome: string }).outcome)).toEqual([
      'error',
      'error',
      'ready',
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('Cloudflare app Worker PRO activation projection repair', () => {
  it('selects the oldest 25 stale projections instead of starving later room codes', async () => {
    const statusReads: string[] = [];
    const db = {
      prepare: vi.fn(() => ({
        run: vi.fn(async () => ({ meta: { changes: 0 } })),
        bind: vi.fn(() => ({
          run: vi.fn(async () => ({ meta: { changes: 1 } })),
        })),
      })),
    };
    const env = {
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((roomCode: string) => roomCode),
        get: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            if (new URL(request.url).pathname === '/internal/admin/status/project') {
              return projectCanonicalAdminStatusFixture(request, db, 'active');
            }
            const roomCode = request.headers.get('x-mxqr-pro-room-code') || '';
            statusReads.push(roomCode);
            return Response.json({
              roomCode,
              roomGeneration: 0,
              provisioned: true,
              status: 'active',
            });
          }),
        })),
      },
    };
    const rooms = Array.from({ length: 26 }, (_, index) => ({
      roomCode: String(index).padStart(6, '0'),
      roomGeneration: 0,
      status: 'registered',
      activationState: 'unactivated',
      updatedAt: 200 + index,
    }));
    // The final room code is oldest. A room-code-first slice would never
    // inspect it while the lower 25 remain canonically unactivated.
    rooms[25].updatedAt = 100;

    await expect(reconcileStaleAdminProRoomActivationsForTests(env, rooms, 100_000)).resolves.toBe(
      true,
    );
    expect(statusReads).toHaveLength(25);
    expect(statusReads).toContain('000025');
    expect(statusReads).not.toContain('000024');
  });

  it('retries the central entitlement retirement after an alarm-completed decommission', async () => {
    type CapturedStatement = { sql: string; values: unknown[] };
    const centralStatements: CapturedStatement[] = [];
    const authStatements: CapturedStatement[] = [];
    const statement = (sql: string, values: unknown[] = []) => ({
      sql,
      values,
      bind: (...nextValues: unknown[]) => statement(sql, nextValues),
      all: async () => ({
        results: sql.includes('SELECT room_code, room_generation')
          ? [{ room_code: '000123', room_generation: 7 }]
          : [],
      }),
      run: async () => ({ success: true, meta: { changes: 1 } }),
    });
    const adminDb = {
      prepare: (sql: string) => statement(sql),
      batch: async (statements: CapturedStatement[]) => {
        centralStatements.push(...statements);
        return statements.map(() => ({ success: true, meta: { changes: 1 } }));
      },
    };
    const authDb = {
      prepare: (sql: string) => statement(sql),
      batch: async (statements: CapturedStatement[]) => {
        authStatements.push(...statements);
        return statements.map(() => ({ success: true, meta: { changes: 1 } }));
      },
    };

    await expect(
      retireDecommissionedAccountProRoomEdgesForTests(
        { MUSIXQUARE_ADMIN_DB: adminDb, MUSIXQUARE_AUTH_DB: authDb },
        { sinceMs: 1 },
      ),
    ).resolves.toEqual({ configured: true, retired: true, entitlementsRevoked: true });
    expect(
      centralStatements.some(
        ({ sql, values }) =>
          sql.includes('UPDATE mxqr_pro_account_entitlements') &&
          values[0] === '000123' &&
          values[1] === 7,
      ),
    ).toBe(true);
    expect(
      centralStatements.some(({ sql }) => sql.includes('UPDATE mxqr_pro_grant_vouchers')),
    ).toBe(true);
    expect(
      authStatements.some(
        ({ sql, values }) =>
          sql.includes('DELETE FROM mxqr_account_pro_room_generations') &&
          values[0] === '000123' &&
          values[1] === 7,
      ),
    ).toBe(true);
  });
});

function requestWithOrigin(origin: string): Request {
  return new Request('https://musixquare.com/api/get-turn-config', {
    headers: { Origin: origin },
  });
}

describe('bounded complete PRO retirement repair', () => {
  function fixture(count = 5001) {
    const admin = new sqlite.DatabaseSync(':memory:');
    const auth = new sqlite.DatabaseSync(':memory:');
    centralEntitlementDatabases.add(admin);
    centralEntitlementDatabases.add(auth);
    admin.exec('PRAGMA foreign_keys = ON');
    admin.exec(adminMetricsSchema);
    auth.exec(authSchema);
    const hooks: {
      admin?: (sql: string, values: CentralSqlValue[]) => Promise<void> | void;
      auth?: (sql: string, values: CentralSqlValue[]) => Promise<void> | void;
    } = {};
    const database = (sql: DatabaseSync, side: 'admin' | 'auth') => {
      let batchTail: Promise<unknown> = Promise.resolve();
      const prepare = (query: string, values: CentralSqlValue[] = []) => ({
        bind: (...bound: CentralSqlValue[]) => prepare(query, bound),
        first: async () => sql.prepare(query).get(...values) ?? null,
        all: async () => ({ results: sql.prepare(query).all(...values) }),
        run: async () => {
          await hooks[side]?.(query, values);
          return {
            success: true,
            meta: { changes: Number(sql.prepare(query).run(...values).changes) },
          };
        },
      });
      return {
        prepare,
        batch: (statements: ReturnType<typeof prepare>[]) => {
          const operation = batchTail.then(async () => {
            sql.exec('BEGIN IMMEDIATE');
            try {
              const results = [];
              for (const statement of statements) results.push(await statement.run());
              sql.exec('COMMIT');
              return results;
            } catch (error) {
              sql.exec('ROLLBACK');
              throw error;
            }
          });
          batchTail = operation.catch(() => undefined);
          return operation;
        },
      };
    };
    admin
      .prepare(
        "UPDATE mxqr_pro_room_generation_cutover SET status='ready', release_sha=?, ever_enabled=1, floor_release_sha=?",
      )
      .run('a'.repeat(40), 'a'.repeat(40));
    admin
      .prepare(
        "INSERT INTO mxqr_pro_room_registry (room_code,label,status,activation_state,room_generation,created_at,updated_at) VALUES ('000123','Retired','decommissioned','active',0,1,1000)",
      )
      .run();
    const advance = admin.prepare(
      "UPDATE mxqr_pro_room_registry SET room_generation=?, status='provisioning', activation_state='unactivated' WHERE room_code='000123'",
    );
    const complete = admin.prepare(
      "UPDATE mxqr_pro_room_registry SET status='decommissioned', activation_state='active' WHERE room_code='000123'",
    );
    const history = admin.prepare(
      "INSERT INTO mxqr_pro_room_generation_history (room_code,room_generation,status,decommissioned_at) VALUES ('000123',?,'decommissioned',1000)",
    );
    for (let generation = 0; generation < count; generation++) {
      if (generation > 0) {
        advance.run(generation);
      }
      history.run(generation);
      if (generation > 0) complete.run();
    }
    // Same completion timestamp and duplicate history/registry representation
    // must still produce one deterministic cursor slot per incarnation.
    const link = (generation: number, label: string) => {
      const accountId = `acct_${label.repeat(22)}`;
      auth
        .prepare(
          'INSERT OR IGNORE INTO mxqr_accounts (account_id,google_subject_hash,created_at,updated_at) VALUES (?,?,1,1)',
        )
        .run(accountId, label.repeat(43));
      auth
        .prepare(
          "INSERT INTO mxqr_account_pro_room_generations (account_id,room_code,room_generation,first_linked_at,last_seen_at) VALUES (?,'000123',?,1,1)",
        )
        .run(accountId, generation);
      return accountId;
    };
    const entitlement = (generation: number, label: string) => {
      admin
        .prepare(
          "INSERT INTO mxqr_pro_account_entitlements (account_id,room_code,room_generation,source_kind,source_ref,status,created_at,updated_at) VALUES (?,'000123',?,'legacy_activation',?,'active',1,1)",
        )
        .run(`acct_${label.repeat(22)}`, generation, label);
    };
    return {
      admin,
      auth,
      hooks,
      link,
      entitlement,
      env: {
        MUSIXQUARE_ADMIN_DB: database(admin, 'admin'),
        MUSIXQUARE_AUTH_DB: database(auth, 'auth'),
      },
      cursor: () => admin.prepare('SELECT * FROM mxqr_pro_room_retirement_cursor').get(),
      edges: () =>
        auth
          .prepare(
            'SELECT room_generation FROM mxqr_account_pro_room_generations ORDER BY room_generation',
          )
          .all(),
    };
  }

  it('covers more than 5000 incarnations and revisits late edges after wrapping', async () => {
    const { env, link, entitlement, admin, cursor, edges } = fixture();
    link(0, 'a');
    link(5000, 'b');
    entitlement(0, 'a');
    entitlement(5000, 'b');
    await expect(retireDecommissionedAccountProRoomEdgesForTests(env)).resolves.toMatchObject({
      retired: true,
      entitlementsRevoked: true,
    });
    expect(edges()).toEqual([{ room_generation: 5000 }]);
    expect(cursor()).toMatchObject({
      revision: 1,
      completed_at: 1000,
      room_code: '000123',
      room_generation: 4999,
    });
    await expect(retireDecommissionedAccountProRoomEdgesForTests(env)).resolves.toMatchObject({
      retired: true,
      entitlementsRevoked: true,
    });
    expect(edges()).toEqual([]);
    expect(cursor()).toMatchObject({
      revision: 2,
      completed_at: null,
      room_code: null,
      room_generation: null,
    });
    expect(
      admin
        .prepare(
          "SELECT COUNT(*) AS n FROM mxqr_pro_account_entitlements WHERE status <> 'revoked'",
        )
        .get()?.n,
    ).toBe(0);

    link(0, 'a');
    await retireDecommissionedAccountProRoomEdgesForTests(env);
    expect(edges()).toEqual([]);
  });

  it('attempts later chunks/pages after failures and retries failed cleanup on the next cycle', async () => {
    const { env, hooks, link, entitlement, admin, edges, cursor } = fixture();
    link(0, 'a');
    link(40, 'b');
    link(5000, 'c');
    entitlement(0, 'a');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    hooks.admin = (query, values) => {
      if (query.includes('UPDATE mxqr_pro_account_entitlements') && values[1] === 0)
        throw new Error('central unavailable');
    };
    hooks.auth = (_query, values) => {
      if (values[1] === 0) throw new Error('first auth chunk unavailable');
    };
    await expect(retireDecommissionedAccountProRoomEdgesForTests(env)).resolves.toMatchObject({
      retired: false,
      entitlementsRevoked: false,
    });
    expect(edges()).toEqual([{ room_generation: 0 }, { room_generation: 5000 }]);
    expect(cursor()?.room_generation).toBe(4999);
    await retireDecommissionedAccountProRoomEdgesForTests(env);
    expect(edges()).toEqual([{ room_generation: 0 }]);
    expect(cursor()?.completed_at).toBeNull();
    delete hooks.admin;
    delete hooks.auth;
    await expect(retireDecommissionedAccountProRoomEdgesForTests(env)).resolves.toMatchObject({
      retired: true,
      entitlementsRevoked: true,
    });
    expect(edges()).toEqual([]);
    expect(admin.prepare('SELECT status FROM mxqr_pro_account_entitlements').get()?.status).toBe(
      'revoked',
    );
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not let an overlapping older sweep move the cursor backwards after a wrap', async () => {
    const { env, hooks, cursor } = fixture();
    let reached!: () => void;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let blocked = false;
    hooks.admin = async (query) => {
      if (query.includes('UPDATE mxqr_pro_room_retirement_cursor') && !blocked) {
        blocked = true;
        reached();
        await gate;
      }
    };
    const older = retireDecommissionedAccountProRoomEdgesForTests(env);
    await pending;
    await retireDecommissionedAccountProRoomEdgesForTests(env);
    await retireDecommissionedAccountProRoomEdgesForTests(env);
    expect(cursor()).toMatchObject({ revision: 2, completed_at: null });
    release();
    await older;
    expect(cursor()).toMatchObject({ revision: 2, completed_at: null });
  });

  it('keeps the recent-completion sweep independent and preserves cursor progress when the migration is reapplied', async () => {
    const { env, admin, cursor } = fixture(2);
    admin
      .prepare(
        "UPDATE mxqr_pro_room_retirement_cursor SET revision=7, completed_at=1000, room_code='000123', room_generation=0",
      )
      .run();
    await retireDecommissionedAccountProRoomEdgesForTests(env, { sinceMs: 1000 });
    expect(cursor()).toMatchObject({ revision: 7, room_generation: 0 });
    const migration = await readFile(
      new URL(
        '../../../cloudflare/admin-metrics.pro-room-retirement-cursor.migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    admin.exec(migration);
    expect(cursor()).toMatchObject({ revision: 7, room_generation: 0 });
    expect(() =>
      admin
        .prepare('INSERT INTO mxqr_pro_room_retirement_cursor(singleton,revision) VALUES (2,0)')
        .run(),
    ).toThrow();
    expect(() =>
      admin.prepare('UPDATE mxqr_pro_room_retirement_cursor SET room_code=NULL').run(),
    ).toThrow();
    expect(() =>
      admin.prepare('UPDATE mxqr_pro_room_retirement_cursor SET revision=-1').run(),
    ).toThrow();
  });
});

function adminMutationHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    Origin: 'https://musixquare.com',
    'Content-Type': 'application/json',
    'X-MXQR-Admin-CSRF': '1',
    ...extra,
  };
}

async function signedAdminSessionFixture(
  secret: string,
  payload: Record<string, unknown>,
  domain = 'mxqr-admin-session:v1\0',
): Promise<string> {
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${domain}${payloadPart}`),
  );
  return `${payloadPart}.${Buffer.from(signature).toString('base64url')}`;
}

function solveProofOfWork(challenge: string, difficulty: number): string {
  // Keep proof generation independent from the Worker's WebCrypto verifier.
  // Awaiting one subtle.digest per candidate shares Node's async crypto executor
  // with every parallel Vitest worker and has produced a full-suite-only timeout.
  // Synchronous hashing keeps this bounded test helper local to its worker while
  // the mint request below still verifies the resulting proof through WebCrypto.
  for (let solution = 0; solution < 10_000_000; solution += 1) {
    const digest = createHash('sha256').update(`mxqr-pow-v1:${challenge}:${solution}`).digest();
    let remaining = difficulty;
    let valid = true;
    for (const byte of digest) {
      if (remaining <= 0) break;
      const bits = Math.min(8, remaining);
      if ((byte & (0xff << (8 - bits))) !== 0) {
        valid = false;
        break;
      }
      remaining -= bits;
    }
    if (valid && remaining <= 0) return String(solution);
  }
  throw new Error('test proof-of-work solution not found');
}

async function requestProofOfWork(
  env: Record<string, unknown>,
  scopes: string[],
  ip: string,
): Promise<{ challenge: string; solution: string }> {
  const response = await appWorker.fetch(
    new Request('https://musixquare.com/api/capability-challenge', {
      method: 'POST',
      headers: {
        Origin: 'https://musixquare.com',
        'Content-Type': 'application/json',
        'CF-Connecting-IP': ip,
      },
      body: JSON.stringify({ scopes }),
    }),
    env,
  );
  const payload = (await response.json()) as { challenge: string; difficulty: number };
  expect(response.status).toBe(200);
  return {
    challenge: payload.challenge,
    solution: await solveProofOfWork(payload.challenge, payload.difficulty),
  };
}

async function mintWithProofOfWork(
  env: Record<string, unknown>,
  scopes: string[],
  ip: string,
  proofOfWork?: { challenge: string; solution: string },
): Promise<Response> {
  const resolvedProof = proofOfWork ?? (await requestProofOfWork(env, scopes, ip));
  return appWorker.fetch(
    new Request('https://musixquare.com/api/capability-token', {
      method: 'POST',
      headers: {
        Origin: 'https://musixquare.com',
        'Content-Type': 'application/json',
        'CF-Connecting-IP': ip,
      },
      body: JSON.stringify({ scopes, proofOfWork: resolvedProof }),
    }),
    env,
  );
}

describe('Soro article HTML sanitizer', () => {
  it('preserves ordinary article structure and a narrow set of safe attributes', () => {
    const html = sanitizeSoroArticleHtmlForTests(`
      <h2 class="section-title">Listening together</h2>
      <p lang="en"><strong>Lossless</strong> audio with <em>friends</em>.</p>
      <a href="https://example.com/listen?a=1&amp;b=2" target="_blank" title="Read more">Link</a>
      <figure><img src="https://app.trysoro.com/image.webp" alt="Waveform" width="1200" height="675" loading="lazy"><figcaption>Caption</figcaption></figure>
      <ul><li>One</li><li>Two</li></ul>
      <table><tbody><tr><th scope="col">Format</th><td colspan="2">FLAC</td></tr></tbody></table>
    `);

    expect(html).toContain('<h2 class="section-title">Listening together</h2>');
    expect(html).toContain(
      '<p lang="en"><strong>Lossless</strong> audio with <em>friends</em>.</p>',
    );
    expect(html).toContain(
      '<a href="https://example.com/listen?a=1&amp;b=2" target="_blank" title="Read more" rel="noopener noreferrer">Link</a>',
    );
    expect(html).toContain(
      '<img src="https://app.trysoro.com/image.webp" alt="Waveform" width="1200" height="675" loading="lazy">',
    );
    expect(html).toContain('<figcaption>Caption</figcaption>');
    expect(html).toContain('<th scope="col">Format</th><td colspan="2">FLAC</td>');
  });

  it('drops executable elements, event handlers, inline styles, and unsafe URLs', () => {
    const html = sanitizeSoroArticleHtmlForTests(`
      <script><img src=x onerror=alert(1)></script>
      <style>@import 'https://evil.example/x.css';</style>
      <iframe srcdoc="<script>alert(1)</script>"></iframe>
      <svg><a href="javascript:alert(1)">SVG link</a></svg>
      <input type="text" value="ignored"><p>Content after a blocked void tag</p>
      <p style="background:url(javascript:alert(1))" onclick="alert(1)">Safe paragraph</p>
      <a href="java&#x73;cript:alert(1)" onmouseover=alert(1)>Numeric entity</a>
      <a href="jav&colon;ascript:alert(1)">Named entity</a>
      <a href="jav&#9;ascript:alert(1)">Control entity</a>
      <a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;:alert(1)">Encoded protocol</a>
      <a href="data:text/html,<script>alert(1)</script>">Data URL</a>
      <img src="data:image/svg+xml,<svg onload=alert(1)></svg>" onerror="alert(1)" alt="Unsafe image">
    `);

    expect(html).not.toMatch(/<(?:script|style|iframe|svg)\b/i);
    expect(html).not.toContain('<input');
    expect(html).not.toMatch(/\bon[a-z]+\s*=/i);
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/(?:javascript|data):/i);
    expect(html).toContain('<p>Safe paragraph</p>');
    expect(html).toContain('<p>Content after a blocked void tag</p>');
    expect(html).toContain('<a>Numeric entity</a>');
    expect(html).toContain('<a>Named entity</a>');
    expect(html).toContain('<a>Control entity</a>');
    expect(html).toContain('<a>Encoded protocol</a>');
    expect(html).toContain('<a>Data URL</a>');
    expect(html).toContain('<img alt="Unsafe image">');
  });

  it('fails closed for comments and malformed raw-text or quoted markup', () => {
    const unclosedScript = sanitizeSoroArticleHtmlForTests(
      '<p>Before</p><!-- hidden --><script><img src="https://evil.example/pixel">',
    );
    const unclosedAttribute = sanitizeSoroArticleHtmlForTests(
      '<p>Before</p><img src="https://evil.example/pixel onerror=alert(1)><p>After</p>',
    );

    expect(unclosedScript).toBe('<p>Before</p>');
    expect(unclosedAttribute).not.toContain('<img');
    expect(unclosedAttribute).not.toMatch(/\bonerror\s*=/i);
    expect(unclosedAttribute).not.toContain('&lt;img');
    expect(unclosedAttribute).toContain('<p>After</p>');
  });

  it('keeps script-boundary and line-separator characters as article text only', () => {
    const html = sanitizeSoroArticleHtmlForTests(
      '<p>Before</p></script><p>Boundary \u2028 \u2029 text</p><p>After</p>',
    );

    expect(html).toBe('<p>Before</p><p>Boundary \u2028 \u2029 text</p><p>After</p>');
  });
});

describe('Soro bounded response reads', () => {
  it('counts UTF-8 bytes and cancels as soon as a chunk crosses the cap', async () => {
    const multibyteChunk = new TextEncoder().encode('한');
    let cancelled = false;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(multibyteChunk);
          controller.enqueue(multibyteChunk);
        },
        cancel() {
          cancelled = true;
        },
      }),
    );

    await expect(readResponseBodyLimitedForTests(response, 5)).rejects.toThrow(
      'Response body exceeds 5 bytes',
    );
    expect(cancelled).toBe(true);
  });
});

describe('Blog articles from the feed', () => {
  const FEED_KEY = 'soro-rss-latest-good.xml';

  function feedItem(slug: string, options: { body?: string; description?: string } = {}) {
    return `<item><title>Title of ${slug}</title>
      <link>https://musixquare.com/blog/${slug}</link>
      <description>${options.description ?? 'Description'}</description>
      <pubDate>Thu, 18 Jun 2026 12:00:00 GMT</pubDate>
      <content:encoded>${options.body ?? `<![CDATA[<p>Body of ${slug}</p>]]>`}</content:encoded>
    </item>`;
  }

  function feed(...items: string[]) {
    return `<rss><channel>${items.join('')}</channel></rss>`;
  }

  function createBlogEnv(storedFeed: string, shell = true) {
    const store = new Map([[FEED_KEY, storedFeed]]);
    return {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: {
        get: async (key: string) => store.get(key) ?? null,
        put: async (key: string, value: string) => void store.set(key, value),
      },
      ASSETS: {
        fetch: async () =>
          shell
            ? new Response('<html><head></head><body><div id="soro-blog"></div></body></html>', {
                headers: { 'Content-Type': 'text/html' },
              })
            : new Response('', { headers: { 'Content-Type': 'application/octet-stream' } }),
      },
    };
  }

  async function read(env: Record<string, unknown>, path: string) {
    const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), env);
    return { status: response.status, html: await response.text() };
  }

  const ARTICLE_WITH_ANGLE_BRACKETS =
    '<p>A delay &lt; 20 ms or 1 &lt; 2 is fine.</p><p>The &lt;audio&gt; tag and &lt;script&gt; text</p><pre><code>&lt;video src="a.mp4"&gt;&lt;/video&gt;</code></pre><p>The end</p>';

  it.each([
    ['CDATA', `<![CDATA[${ARTICLE_WITH_ANGLE_BRACKETS}]]>`],
    ['escaped markup', escapeMarkup(ARTICLE_WITH_ANGLE_BRACKETS)],
    ['escaped markup inside CDATA', `<![CDATA[${escapeMarkup(ARTICLE_WITH_ANGLE_BRACKETS)}]]>`],
  ])('keeps the angle brackets an author wrote as text in a body sent as %s', async (_, body) => {
    const env = createBlogEnv(feed(feedItem('angle-brackets', { body, description: '' })));

    expect((await read(env, '/blog/angle-brackets')).html).toContain(ARTICLE_WITH_ANGLE_BRACKETS);
    // Without a description the card shows the body's text, not its entities.
    expect((await read(env, '/blog')).html).toContain(
      'A delay &lt; 20 ms or 1 &lt; 2 is fine. The &lt;audio&gt; tag and &lt;script&gt; text',
    );
  });

  function escapeMarkup(html: string) {
    return html.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }

  /** Answers every feed request with the feed `live` returns at that moment. */
  function stubLiveFeed(live: () => string) {
    const fetchMock = vi.fn(async () => new Response(live()));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  /** The six-hourly refresh at the given hour of the test. */
  async function refreshAt(env: Record<string, unknown>, hour: number) {
    vi.setSystemTime(Date.parse('2026-07-16T00:00:00.000Z') + hour * 60 * 60 * 1000);
    const pending: Promise<unknown>[] = [];
    await appWorker.scheduled({ cron: '0 */6 * * *' }, env, {
      waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    });
    await Promise.allSettled(pending);
  }

  const threeArticles = feed(feedItem('kept'), feedItem('removed-one'), feedItem('removed-two'));

  it('takes over a feed with fewer articles once several refreshes agree', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const env = createBlogEnv(threeArticles);
    const edited = feedItem('kept', { body: '<![CDATA[<p>Edited body</p>]]>' });
    // The provider writes each answer anew, and a new article may join it.
    let live = feed(edited);
    stubLiveFeed(() => live);

    await refreshAt(env, 0);
    await refreshAt(env, 1);
    await refreshAt(env, 2);
    live = feed(edited, feedItem('brand-new'));
    await refreshAt(env, 6);
    expect((await read(env, '/blog')).html).toContain('/blog/removed-one');

    await refreshAt(env, 12);
    const list = (await read(env, '/blog')).html;
    expect(list).toContain('/blog/brand-new');
    expect(list).not.toContain('/blog/removed-');
    expect((await read(env, '/blog/kept')).html).toContain('Edited body');
    expect((await read(env, '/blog/removed-one')).status).toBe(404);
  });

  it('keeps the stored feed while short answers differ or a full one comes between', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const env = createBlogEnv(threeArticles);
    let live = '';
    stubLiveFeed(() => live);
    const withoutTwo = feed(feedItem('kept'), feedItem('removed-one'));
    const withoutOne = feed(feedItem('kept'), feedItem('removed-two'));

    const answers = [withoutTwo, withoutTwo, threeArticles, withoutTwo, withoutTwo, withoutOne];
    for (const [index, answer] of answers.entries()) {
      live = answer;
      await refreshAt(env, index * 6);
    }

    const list = (await read(env, '/blog')).html;
    for (const slug of ['kept', 'removed-one', 'removed-two']) {
      expect(list).toContain(`/blog/${slug}`);
    }
  });

  it('opens a new article while the count of short answers cannot be stored', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const env = createBlogEnv(threeArticles);
    env.SORO_RSS_BACKUP.put = async () => {
      throw new Error('KV PUT failed: 429 Too Many Requests');
    };
    stubLiveFeed(() => feed(feedItem('kept'), feedItem('brand-new')));

    expect((await read(env, '/blog/brand-new')).status).toBe(200);
  });

  // The Worker remembers its last feed answer across tests, so the next two
  // start later than every earlier one, whatever the real date is.
  it('asks the feed for unknown addresses once a minute and still opens a new article', async () => {
    const start = Date.now() + 24 * 60 * 60 * 1000;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    const env = {
      ...createBlogEnv(threeArticles),
      SORO_IMAGE_BUCKET: { get: async () => null, head: async () => null },
    };
    // Shorter than the stored copy, so the new article stays out of that copy.
    let live = feed(feedItem('kept'), feedItem('brand-new'));
    const fetchMock = stubLiveFeed(() => live);
    const statusOf = async (path: string) => (await read(env, path)).status;

    for (const path of ['/blog/unknown-one', '/blog/unknown-two', '/soro-images/featured/a.webp']) {
      expect(await statusOf(path)).toBe(404);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // The last answer listed this one, so everyone who opens it gets it.
    expect(await statusOf('/blog/brand-new')).toBe(200);
    expect(await statusOf('/blog/brand-new')).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    live = feed(feedItem('kept'), feedItem('unknown-one'));
    expect(await statusOf('/blog/unknown-one')).toBe(404);
    vi.setSystemTime(start + 60 * 1000);
    expect(await statusOf('/blog/unknown-one')).toBe(200);
  });

  it('does not wait again for a feed that has just failed', async () => {
    const start = Date.now() + 2 * 24 * 60 * 60 * 1000;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const env = createBlogEnv(threeArticles);
    const fetchMock = vi.fn(async () => new Response('unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    expect((await read(env, '/blog/unknown-one')).status).toBe(404);
    expect((await read(env, '/blog/unknown-two')).status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads the stored feed once a minute, however many pages are opened', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const env = createBlogEnv(feed(feedItem('kept')));
    const storedRead = vi.spyOn(env.SORO_RSS_BACKUP, 'get');
    const feedReads = () => storedRead.mock.calls.filter(([key]) => key === FEED_KEY).length;

    for (const path of ['/blog', '/login', '/blog/kept', '/test', '/blog']) await read(env, path);
    expect(feedReads()).toBe(1);

    // A visibility change counts at once, and so does a newly stored article.
    await env.MUSIXQUARE_ADMIN_DB.prepare(
      'INSERT INTO mxqr_soro_article_visibility (slug, hidden, updated_at) VALUES (?1, 1, 1)',
    )
      .bind('kept')
      .run();
    await env.SORO_RSS_BACKUP.put(FEED_KEY, feed(feedItem('kept'), feedItem('just-stored')));
    expect((await read(env, '/blog')).html).not.toContain('/blog/kept');
    expect((await read(env, '/blog/just-stored')).status).toBe(200);
    expect(feedReads()).toBe(2);

    vi.setSystemTime(Date.now() + 60 * 1000);
    await env.SORO_RSS_BACKUP.put(FEED_KEY, feed(feedItem('stored-later')));
    expect((await read(env, '/blog')).html).toContain('/blog/stored-later');
    expect(feedReads()).toBe(3);
  });

  it('lists the public articles for search engines where robots.txt says', async () => {
    const env = createBlogEnv(threeArticles);
    await env.SORO_RSS_BACKUP.put('soro-hidden-slugs.json', JSON.stringify(['removed-one']));
    const robots = await readFile(new URL('../../../public/robots.txt', import.meta.url), 'utf8');
    const listed = Array.from(robots.matchAll(/^Sitemap: https:\/\/musixquare\.com(\S+)$/gmu));
    expect(listed.map(([, path]) => path)).toEqual(['/sitemap.xml', '/blog/sitemap.xml']);

    const request = (method: string) =>
      appWorker.fetch(new Request('https://musixquare.com/blog/sitemap.xml', { method }), env);
    const response = await request('GET');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const { document } = new JSDOM(await response.text(), { contentType: 'text/xml' }).window;
    expect(document.documentElement.namespaceURI).toBe(
      'http://www.sitemaps.org/schemas/sitemap/0.9',
    );
    expect(Array.from(document.querySelectorAll('url > loc'), (loc) => loc.textContent)).toEqual([
      'https://musixquare.com/blog/kept',
      'https://musixquare.com/blog/removed-two',
    ]);

    const head = await request('HEAD');
    expect([head.status, await head.text()]).toEqual([200, '']);
  });

  it('checks the pictures of stored articles only in the scheduled refresh', async () => {
    // The Worker remembers its last refresh across tests, so this one runs in
    // the past and leaves the next test that expects a refresh its own.
    const start = Date.parse('2026-07-16T00:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    const pictured = (slug: string) =>
      feedItem(slug, {
        body: `<![CDATA[<img src="https://app.trysoro.com/${slug}.webp">]]>`,
      });
    const head = vi.fn(async (_key: string) => null);
    const env = {
      ...createBlogEnv(feed(pictured('first'), pictured('second'))),
      SORO_IMAGE_BUCKET: { get: async () => null, head, put: async () => undefined },
    };
    let live = feed(pictured('first'), pictured('second'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url).endsWith('.webp')
          ? new Response('image', { headers: { 'Content-Type': 'image/webp' } })
          : new Response(live),
      ),
    );
    type Context = { waitUntil(promise: Promise<unknown>): void };
    const checked = async (run: (ctx: Context) => Promise<unknown>) => {
      head.mockClear();
      const pending: Promise<unknown>[] = [];
      await run({ waitUntil: (promise) => void pending.push(promise) });
      await Promise.allSettled(pending);
      return head.mock.calls.map(([key]) => key.split('/').pop()?.split('.')[0]);
    };
    const visit = (ctx: Context) =>
      appWorker.fetch(new Request('https://musixquare.com/blog'), env, ctx);

    expect(await checked(visit)).toEqual([]);

    live = feed(pictured('third'), pictured('first'), pictured('second'));
    vi.setSystemTime(start + 5 * 60 * 1000);
    expect(await checked(visit)).toEqual(['third']);

    expect(await checked((ctx) => appWorker.scheduled({ cron: '0 */6 * * *' }, env, ctx))).toEqual([
      'third',
      'first',
      'second',
    ]);
  });

  it('tells the admin which articles are live, stored or both', async () => {
    const env = createBlogEnv(threeArticles);
    let live = feed(feedItem('kept'), feedItem('brand-new'));
    stubLiveFeed(() => live);
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.83' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';
    const readSources = async () => {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/admin/articles', { headers: { Cookie: cookie } }),
        env,
      );
      const { articles } = (await response.json()) as {
        articles: Array<{ slug: string; source: string }>;
      };
      return Object.fromEntries(articles.map(({ slug, source }) => [slug, source]));
    };

    expect(await readSources()).toEqual({
      kept: 'live+backup',
      'brand-new': 'live',
      'removed-one': 'backup',
      'removed-two': 'backup',
    });

    // This answer replaces the stored copy at once, so both hold its articles.
    live = feed(feedItem('kept'), feedItem('brand-new'), feedItem('removed-one'));
    expect(await readSources()).toEqual({
      kept: 'live+backup',
      'brand-new': 'live+backup',
      'removed-one': 'live+backup',
    });
  });

  it.each([
    ['blog shell', true, 'soro-blog-article-date'],
    ['standalone fallback', false, 'soro-article-meta'],
  ])('dates an article like its card in the %s', async (_, shell, className) => {
    const env = createBlogEnv(feed(feedItem('dated')), shell);

    expect((await read(env, '/blog/dated')).html).toContain(
      `<time class="${className}" datetime="2026-06-18T12:00:00.000Z">Jun 18, 2026</time>`,
    );
  });

  it('signs a standalone article with the copyright year', async () => {
    const env = createBlogEnv(feed(feedItem('signed')), false);

    const article = new JSDOM((await read(env, '/blog/signed')).html).window.document;
    expect(article.querySelector('footer')?.textContent?.replace(/\s+/gu, ' ')).toContain(
      `© ${COPYRIGHT_YEAR} MUSIXQUARE · contact@musixquare.com`,
    );
  });

  it.each([
    ['blog shell', true],
    ['standalone fallback', false],
  ])('names an article once for a screen reader in the %s', async (_, shell) => {
    const body = '<![CDATA[<img src="https://app.trysoro.com/wave.webp" alt="Waveform">]]>';
    const env = createBlogEnv(feed(feedItem('named-once', { body })), shell);
    const parse = (html: string) => new JSDOM(html).window.document;

    // The title right above the lead image names it; body images keep their own text.
    const article = parse((await read(env, '/blog/named-once')).html);
    expect(Array.from(article.images, (image) => image.getAttribute('alt'))).toEqual([
      '',
      'Waveform',
    ]);
    if (!shell) return;
    const list = parse((await read(env, '/blog')).html);
    expect(list.querySelector('.soro-blog-card img')?.getAttribute('alt')).toBe('');
    expect(list.querySelector('.soro-blog-card h3')?.textContent).toBe('Title of named-once');
  });

  it('starts an article page at the article, without the introduction of the list', async () => {
    const template = await readFile(
      new URL('../../../public/blog/index.html', import.meta.url),
      'utf8',
    );
    const env = createBlogEnv(feed(feedItem('on-its-own')));
    env.ASSETS.fetch = async () =>
      new Response(template, { headers: { 'Content-Type': 'text/html' } });
    const parse = (html: string) => new JSDOM(html).window.document;

    const article = parse((await read(env, '/blog/on-its-own')).html);
    expect(
      Array.from(article.querySelectorAll('h1, h2'), (heading) => heading.textContent),
    ).toEqual(['Title of on-its-own']);
    expect(article.querySelector('main')?.textContent?.trim()).toMatch(/^←\s+All articles/u);
    expect(article.querySelector('.hero')).toBeNull();

    const list = parse((await read(env, '/blog')).html);
    expect(Array.from(list.querySelectorAll('h1, h2'), (heading) => heading.textContent)).toEqual([
      'Articles',
      'Latest articles',
    ]);
  });

  it('keeps the blog readable when a feed holds a number that is no character', async () => {
    const env = createBlogEnv(
      feed(feedItem('odd-number', { description: 'Up to &#99999999999; and &#x41;' })),
    );

    const { status, html } = await read(env, '/blog');
    expect(status).toBe(200);
    expect(html).toContain('Up to &amp;#99999999999; and A');
  });
});

describe('Cloudflare app worker scheduled maintenance', () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><item>
  <title>Scheduled article</title>
  <link>https://musixquare.com/blog?post=scheduled-article</link>
  <description>Scheduled description</description>
  <pubDate>Thu, 18 Jun 2026 12:00:00 GMT</pubDate>
  <content:encoded><![CDATA[<p>Scheduled body</p>]]></content:encoded>
</item></channel></rss>`;

  function rssWithImage(imageSource: string) {
    return rss.replace(
      '<content:encoded>',
      `<enclosure url="${imageSource}" type="image/webp" /><content:encoded>`,
    );
  }

  function createScheduledEnv(run: () => Promise<unknown>) {
    const store = new Map<string, string>();
    const backup = {
      get: vi.fn(async (key: string) => store.get(key) || null),
      put: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
    };
    const bind = vi.fn((_cutoffMinute: number) => ({ run }));
    const prepare = vi.fn((_query: string) => ({ bind }));
    return {
      env: {
        SORO_RSS_BACKUP: backup,
        MUSIXQUARE_ADMIN_DB: { prepare },
      },
      backup,
      bind,
      prepare,
    };
  }

  async function runScheduled(env: Record<string, unknown>, event: Record<string, unknown> = {}) {
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: vi.fn((promise: Promise<unknown>) => pending.push(Promise.resolve(promise))),
    };
    await appWorker.scheduled(event, env, ctx);
    return { ctx, pending };
  }

  it('deletes metric buckets and ordinary 365-day PRO admin audits independently', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-16T00:00:00.000Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(rss, { headers: { 'Content-Type': 'application/rss+xml' } })),
    );
    const run = vi.fn(async () => ({ success: true }));
    const { env, backup, bind, prepare } = createScheduledEnv(run);

    const { ctx, pending } = await runScheduled(env);

    expect(ctx.waitUntil).toHaveBeenCalledTimes(3);
    await Promise.all(pending);
    expect(prepare).toHaveBeenCalledWith(
      'DELETE FROM mxqr_metric_buckets WHERE bucket_minute < ?1',
    );
    expect(bind).toHaveBeenCalledWith(Math.floor(Date.now() / 60000) - 90 * 24 * 60);
    const cutoff = Date.now() - 365 * 24 * 60 * 60 * 1000;
    expect(bind).toHaveBeenCalledWith(
      cutoff,
      'legacy_duplicate_owner.detach.intent',
      'legacy_duplicate_owner.detach.intent.bootstrap',
      'legacy_duplicate_owner.detach.intent.supersede',
      'authority:%:retained:%',
      'authority:%:upgrade-bootstrap:retained:%',
      'authority:%:supersede:%',
    );
    expect(run).toHaveBeenCalledTimes(2);
    expect(backup.put).toHaveBeenCalledWith('soro-rss-latest-good.xml', rss);
  });

  it('retains every epoch-scoped detach intent chain past the audit horizon', async () => {
    const database = new sqlite.DatabaseSync(':memory:');
    const now = Date.parse('2026-07-16T00:00:00.000Z');
    const old = now - 366 * 24 * 60 * 60 * 1000;
    database.exec(`
      CREATE TABLE mxqr_pro_room_admin_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        result TEXT NOT NULL,
        room_code TEXT NOT NULL,
        room_generation INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    const insert = database.prepare(
      `INSERT INTO mxqr_pro_room_admin_audit
        (actor_id, action, result, room_code, room_generation, created_at)
       VALUES ('admin_test', ?, ?, '000001', 0, ?)`,
    );
    insert.run('legacy_duplicate_owner.detach.intent', 'authority:4:retained:000002:0', old);
    insert.run('legacy_duplicate_owner.detach.intent', 'authority:8:retained:000003:0', old);
    insert.run(
      'legacy_duplicate_owner.detach.intent.bootstrap',
      'authority:6:upgrade-bootstrap:retained:000006:2',
      old,
    );
    insert.run(
      'legacy_duplicate_owner.detach.intent.supersede',
      'authority:4:supersede:1:from:000002:0:to:000005:1',
      old,
    );
    insert.run('legacy_duplicate_owner.detach', 'authority:8:retained:000003:0:changed', old);
    insert.run('legacy_duplicate_owner.detach.intent', 'retained:000004:0', old);
    insert.run('legacy_duplicate_owner.detach.intent.supersede', 'supersede:000002:000005', old);
    insert.run('room.label', 'changed', old);
    insert.run('room.label', 'recent', now);

    const result = await cleanupExpiredProRoomAdminAuditForTests(
      {
        MUSIXQUARE_ADMIN_DB: {
          prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
        },
      },
      now,
    );

    expect(result).toBe('cleaned');
    expect(
      database
        .prepare(
          `SELECT action, result FROM mxqr_pro_room_admin_audit
            ORDER BY id`,
        )
        .all(),
    ).toEqual([
      {
        action: 'legacy_duplicate_owner.detach.intent',
        result: 'authority:4:retained:000002:0',
      },
      {
        action: 'legacy_duplicate_owner.detach.intent',
        result: 'authority:8:retained:000003:0',
      },
      {
        action: 'legacy_duplicate_owner.detach.intent.bootstrap',
        result: 'authority:6:upgrade-bootstrap:retained:000006:2',
      },
      {
        action: 'legacy_duplicate_owner.detach.intent.supersede',
        result: 'authority:4:supersede:1:from:000002:0:to:000005:1',
      },
      { action: 'room.label', result: 'recent' },
    ]);
    database.close();
  });

  it('keeps the RSS deadline armed until the response body finishes', async () => {
    vi.useFakeTimers();
    let observedSignal: AbortSignal | null = null;
    let bodyCancelled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_resource: RequestInfo | URL, init?: RequestInit) => {
        observedSignal = init?.signal as AbortSignal;
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('<?xml version="1.0"?><rss>'));
            },
            cancel() {
              bodyCancelled = true;
            },
          }),
          { headers: { 'Content-Type': 'application/rss+xml' } },
        );
      }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { env, backup } = createScheduledEnv(vi.fn(async () => ({ success: true })));

    const { pending } = await runScheduled(env);
    await vi.advanceTimersByTimeAsync(2_501);

    await expect(Promise.all(pending)).resolves.toHaveLength(3);
    expect((observedSignal as AbortSignal | null)?.aborted).toBe(true);
    expect(bodyCancelled).toBe(true);
    expect(backup.put).not.toHaveBeenCalledWith('soro-rss-latest-good.xml', expect.anything());
  });

  it('mirrors an image from the exact Soro CDN allowlist without enabling redirects', async () => {
    const imageSource =
      'https://afocirmbqdxnkyescnev.supabase.co/storage/v1/object/public/featured-images/471fc1df-5c50-4740-9d7e-f7d8e15581ec/normal.webp';
    const imageBytes = new Uint8Array([1, 2, 3]);
    const fetchMock = vi.fn(async (resource: RequestInfo | URL) => {
      if (String(resource) === imageSource) {
        return new Response(imageBytes, { headers: { 'Content-Type': 'image/webp' } });
      }
      return new Response(rssWithImage(imageSource), {
        headers: { 'Content-Type': 'application/rss+xml' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const imagePut = vi.fn(async () => undefined);
    const { env } = createScheduledEnv(vi.fn(async () => ({ success: true })));
    Object.assign(env, {
      SORO_IMAGE_BUCKET: {
        head: vi.fn(async () => null),
        put: imagePut,
      },
    });

    const { pending } = await runScheduled(env);
    await expect(Promise.all(pending)).resolves.toHaveLength(3);

    expect(fetchMock).toHaveBeenCalledWith(
      imageSource,
      expect.objectContaining({ redirect: 'manual', signal: expect.any(AbortSignal) }),
    );
    expect(imagePut).toHaveBeenCalledWith(
      `featured/scheduled-article.${createHash('sha256').update(imageSource).digest('base64url')}.webp`,
      imageBytes,
      expect.objectContaining({
        onlyIf: { etagDoesNotMatch: '*' },
        customMetadata: expect.objectContaining({ sourceUrl: imageSource }),
      }),
    );
  });

  it('publishes a new image URL when a source changes and preserves the earlier immutable object', async () => {
    let imageSource = 'https://app.trysoro.com/old.webp';
    let imageByte = 1;
    let headFails = false;
    const objects = new Map<
      string,
      {
        bytes: Uint8Array;
        httpMetadata: { contentType: string; cacheControl: string };
        customMetadata: Record<string, string>;
      }
    >();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (resource: RequestInfo | URL) =>
        String(resource) === imageSource
          ? new Response(new Uint8Array([imageByte]), {
              headers: { 'Content-Type': 'image/webp' },
            })
          : new Response(rssWithImage(imageSource), {
              headers: { 'Content-Type': 'application/rss+xml' },
            }),
      ),
    );
    const { env } = createScheduledEnv(vi.fn(async () => ({ success: true })));
    const scheduledDb = env.MUSIXQUARE_ADMIN_DB;
    Object.assign(env, {
      MUSIXQUARE_ADMIN_DB: {
        ...scheduledDb,
        prepare: (sql: string) =>
          sql.includes('mxqr_soro_article_visibility')
            ? { all: async () => ({ results: [] }) }
            : scheduledDb.prepare(sql),
      },
      ASSETS: {
        fetch: async () =>
          new Response('<html><head></head><body><div id="soro-blog"></div></body></html>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      },
      SORO_IMAGE_BUCKET: {
        head: async (key: string) => {
          if (headFails) throw new Error('HEAD unavailable');
          return objects.get(key) || null;
        },
        put: async (
          key: string,
          bytes: Uint8Array,
          metadata: Omit<NonNullable<ReturnType<typeof objects.get>>, 'bytes'> & {
            onlyIf?: { etagDoesNotMatch: string };
          },
        ) => {
          if (metadata.onlyIf?.etagDoesNotMatch === '*' && objects.has(key)) return null;
          objects.set(key, { bytes, ...metadata });
          return objects.get(key);
        },
        get: async (key: string) => {
          const object = objects.get(key);
          return object
            ? { ...object, body: new Response(new Uint8Array(object.bytes).buffer).body }
            : null;
        },
      },
    });
    await Promise.all((await runScheduled(env)).pending);
    const firstKey = [...objects.keys()][0]!;
    const firstIndex = await appWorker.fetch(new Request('https://musixquare.com/blog'), env);
    expect(await firstIndex.text()).toContain(`/soro-images/${firstKey}`);

    imageSource = 'https://app.trysoro.com/new.webp';
    imageByte = 2;
    await Promise.all((await runScheduled(env)).pending);
    const secondKey = [...objects.keys()].find((key) => key !== firstKey)!;
    expect(objects.size).toBe(2);
    const secondIndex = await appWorker.fetch(new Request('https://musixquare.com/blog'), env);
    expect(await secondIndex.text()).toContain(`/soro-images/${secondKey}`);
    // An unavailable HEAD must not let a retry overwrite a published version,
    // even if the provider serves different bytes behind the same source URL.
    headFails = true;
    imageByte = 3;
    const originalSecondObject = structuredClone(objects.get(secondKey));
    await Promise.all((await runScheduled(env)).pending);
    headFails = false;
    expect(objects.size).toBe(2);
    expect(objects.get(secondKey)).toEqual(originalSecondObject);
    for (const [key, byte] of [
      [firstKey, 1],
      [secondKey, 2],
    ] as const) {
      const image = await appWorker.fetch(
        new Request(`https://musixquare.com/soro-images/${key}`),
        env,
      );
      expect(image.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
      expect(new Uint8Array(await image.arrayBuffer())).toEqual(new Uint8Array([byte]));
    }
    const legacy = await appWorker.fetch(
      new Request('https://musixquare.com/soro-images/featured/scheduled-article.webp'),
      env,
    );
    expect(legacy.status).toBe(302);
    expect(legacy.headers.get('Location')).toBe(`https://musixquare.com/soro-images/${secondKey}`);
    expect(legacy.headers.get('Cache-Control')).toBe('no-store');
    objects.set('featured/scheduled-article.webp', objects.get(firstKey)!);
    const retainedLegacy = await appWorker.fetch(
      new Request('https://musixquare.com/soro-images/featured/scheduled-article.webp'),
      env,
    );
    expect(retainedLegacy.status).toBe(200);
    expect(retainedLegacy.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
  });

  it('sends a blog image request to the allowlisted source when mirroring fails', async () => {
    const imageSource = 'https://afocirmbqdxnkyescnev.supabase.co/storage/v1/object/public/a.webp';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (resource: RequestInfo | URL) =>
        String(resource) === imageSource
          ? new Response('unavailable', { status: 503 })
          : new Response(rssWithImage(imageSource), {
              headers: { 'Content-Type': 'application/rss+xml' },
            }),
      ),
    );
    const imagePut = vi.fn(async () => null);
    const { env } = createScheduledEnv(vi.fn(async () => ({ success: true })));
    Object.assign(env, {
      SORO_IMAGE_BUCKET: {
        head: vi.fn(async () => null),
        put: imagePut,
        get: vi.fn(async () => null),
      },
    });

    const legacy = await appWorker.fetch(
      new Request('https://musixquare.com/soro-images/featured/scheduled-article.webp'),
      env,
    );
    expect(legacy.status).toBe(302);
    const versioned = await appWorker.fetch(new Request(legacy.headers.get('Location')!), env);

    expect(versioned.status).toBe(302);
    expect(versioned.headers.get('Location')).toBe(imageSource);
    expect(versioned.headers.get('Cache-Control')).toBe('no-store');
    expect(versioned.headers.get('X-Soro-Image-Mirror')).toBe('fetch-error');
    expect(imagePut).not.toHaveBeenCalled();
  });

  it('still falls back to the blog image source when R2 reads fail', async () => {
    const imageSource = 'https://afocirmbqdxnkyescnev.supabase.co/storage/v1/object/public/b.webp';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (resource: RequestInfo | URL) =>
        String(resource) === imageSource
          ? new Response('unavailable', { status: 503 })
          : new Response(rssWithImage(imageSource), {
              headers: { 'Content-Type': 'application/rss+xml' },
            }),
      ),
    );
    const { env } = createScheduledEnv(vi.fn(async () => ({ success: true })));
    Object.assign(env, {
      SORO_IMAGE_BUCKET: {
        head: vi.fn(async () => null),
        put: vi.fn(async () => null),
        get: vi.fn(async () => {
          throw new Error('R2 unavailable');
        }),
      },
    });

    const legacy = await appWorker.fetch(
      new Request('https://musixquare.com/soro-images/featured/scheduled-article.webp'),
      env,
    );
    expect(legacy.status).toBe(302);
    const versioned = await appWorker.fetch(new Request(legacy.headers.get('Location')!), env);

    expect(versioned.status).toBe(302);
    expect(versioned.headers.get('Location')).toBe(imageSource);
    expect(versioned.headers.get('X-Soro-Image-Mirror')).toBe('read-error');
  });

  it.each([
    ['an arbitrary public host', 'https://images.attacker.example/scheduled-article.webp'],
    [
      'credentials',
      'https://user:password@afocirmbqdxnkyescnev.supabase.co/scheduled-article.webp',
    ],
    ['a nonstandard port', 'https://afocirmbqdxnkyescnev.supabase.co:8443/scheduled-article.webp'],
  ])('rejects a Soro image URL containing %s before fetching it', async (_case, imageSource) => {
    const fetchMock = vi.fn(
      async () =>
        new Response(rssWithImage(imageSource), {
          headers: { 'Content-Type': 'application/rss+xml' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const imageHead = vi.fn(async () => null);
    const imagePut = vi.fn(async () => undefined);
    const { env } = createScheduledEnv(vi.fn(async () => ({ success: true })));
    Object.assign(env, {
      SORO_IMAGE_BUCKET: {
        head: imageHead,
        put: imagePut,
      },
    });

    const { pending } = await runScheduled(env);
    await expect(Promise.all(pending)).resolves.toHaveLength(3);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(imageHead).not.toHaveBeenCalled();
    expect(imagePut).not.toHaveBeenCalled();
  });

  it('rejects redirects from an allowed Soro image origin to an arbitrary target', async () => {
    const imageSource = 'https://app.trysoro.com/images/scheduled-article.webp';
    const redirectTarget = 'https://images.attacker.example/redirected.webp';
    const fetchMock = vi.fn(async (resource: RequestInfo | URL) => {
      if (String(resource) === imageSource) {
        return new Response(null, {
          status: 302,
          headers: { Location: redirectTarget },
        });
      }
      return new Response(rssWithImage(imageSource), {
        headers: { 'Content-Type': 'application/rss+xml' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const imagePut = vi.fn(async () => undefined);
    const { env } = createScheduledEnv(vi.fn(async () => ({ success: true })));
    Object.assign(env, {
      SORO_IMAGE_BUCKET: {
        head: vi.fn(async () => null),
        put: imagePut,
      },
    });

    const { pending } = await runScheduled(env);
    await expect(Promise.all(pending)).resolves.toHaveLength(3);

    expect(fetchMock).toHaveBeenCalledWith(
      imageSource,
      expect.objectContaining({ redirect: 'manual' }),
    );
    expect(fetchMock).not.toHaveBeenCalledWith(redirectTarget, expect.anything());
    expect(imagePut).not.toHaveBeenCalled();
  });

  it('cancels a chunked oversized image before reading the remaining body', async () => {
    const imageSource = 'https://app.trysoro.com/images/scheduled-article.webp';
    const oversizedRss = rssWithImage(imageSource);
    const imageChunk = new Uint8Array(1024 * 1024);
    let imagePulls = 0;
    let imageCancelled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (resource: RequestInfo | URL) => {
        if (String(resource) !== imageSource) {
          return new Response(oversizedRss, {
            headers: { 'Content-Type': 'application/rss+xml' },
          });
        }
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              imagePulls += 1;
              if (imagePulls <= 8) controller.enqueue(imageChunk);
              else controller.close();
            },
            cancel() {
              imageCancelled = true;
            },
          }),
          { headers: { 'Content-Type': 'image/webp' } },
        );
      }),
    );
    const imagePut = vi.fn(async () => undefined);
    const { env } = createScheduledEnv(vi.fn(async () => ({ success: true })));
    Object.assign(env, {
      SORO_IMAGE_BUCKET: {
        head: vi.fn(async () => null),
        put: imagePut,
      },
    });

    const { pending } = await runScheduled(env);
    await expect(Promise.all(pending)).resolves.toHaveLength(3);

    expect(imageCancelled).toBe(true);
    expect(imagePulls).toBeLessThan(8);
    expect(imagePut).not.toHaveBeenCalled();
  });

  it('uses the minute trigger only for account deletion: expired digests and durable jobs', async () => {
    const all = vi.fn(async () => ({ results: [] }));
    const run = vi.fn(async () => ({ success: true, meta: { changes: 0 } }));
    const bind = vi.fn(() => ({ all, run }));
    const prepare = vi.fn(() => ({ bind }));
    const { ctx, pending } = await runScheduled(
      { MUSIXQUARE_AUTH_DB: { prepare } },
      { cron: '* * * * *' },
    );

    expect(ctx.waitUntil).toHaveBeenCalledTimes(2);
    await Promise.all(pending);
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(prepare).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM mxqr_account_deleted_sessions'),
    );
    expect(prepare).toHaveBeenCalledWith(expect.stringContaining('FROM mxqr_account_deletions'));
  });

  it('retires reverse edges when a room alarm completed decommissioning without admin polling', async () => {
    const authRuns: Array<{ sql: string; values: unknown[] }> = [];
    const authDb = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          all: async () => ({ results: [] }),
          run: async () => {
            authRuns.push({ sql, values });
            return { success: true, meta: { changes: 1 } };
          },
        }),
      }),
    };
    const adminDb = {
      prepare: (_sql: string) => ({
        bind: (..._values: unknown[]) => ({
          all: async () => ({
            results: [{ room_code: '000123', room_generation: 7 }],
          }),
        }),
      }),
    };
    const { ctx, pending } = await runScheduled(
      {
        MUSIXQUARE_AUTH_DB: authDb,
        MUSIXQUARE_ADMIN_DB: adminDb,
      },
      { cron: '* * * * *' },
    );

    expect(ctx.waitUntil).toHaveBeenCalledTimes(3);
    await Promise.all(pending);
    expect(authRuns).toEqual([
      expect.objectContaining({
        sql: expect.stringContaining('DELETE FROM mxqr_account_deleted_sessions'),
      }),
      {
        sql: expect.stringContaining('DELETE FROM mxqr_account_pro_room_generations'),
        values: ['000123', 7],
      },
    ]);
  });

  it('does not reject or block the Soro refresh when metric retention cleanup fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(rss, { headers: { 'Content-Type': 'application/rss+xml' } })),
    );
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const run = vi.fn(async () => {
      throw new Error('D1_ERROR: database is locked near acct_private');
    });
    const { env, backup } = createScheduledEnv(run);

    const { pending } = await runScheduled(env);

    await expect(Promise.all(pending)).resolves.toHaveLength(3);
    expect(backup.put).toHaveBeenCalledWith('soro-rss-latest-good.xml', rss);
    expect(warning).toHaveBeenCalledWith('[AdminMetrics] retention cleanup failed:', 'd1_other');
    expect(warning).toHaveBeenCalledWith('[PRO Admin Audit] retention cleanup failed:', 'd1_other');
  });
});

describe('Cloudflare app worker CORS gate', () => {
  it('rejects broad Cloudflare preview origins by default', async () => {
    const pagesResponse = await appWorker.fetch(
      requestWithOrigin('https://random-preview.pages.dev'),
      {},
    );
    const workersResponse = await appWorker.fetch(
      requestWithOrigin('https://random-worker.workers.dev'),
      {},
    );

    expect(pagesResponse.status).toBe(403);
    expect(pagesResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(workersResponse.status).toBe(403);
    expect(workersResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('allows production, subdomain, and local origins', async () => {
    const origins = [
      'https://musixquare.com',
      'https://preview.musixquare.com',
      'http://localhost:3000',
    ];

    for (const origin of origins) {
      const response = await appWorker.fetch(requestWithOrigin(origin), {});

      expect(response.status).not.toBe(403);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    }
  });

  it('rejects the retired Apps-in-Toss origins and every other Toss origin', async () => {
    const origins = [
      'https://musixquare.apps.tossmini.com',
      'https://musixquare.private-apps.tossmini.com',
      'https://unrelated.apps.tossmini.com',
      'https://tossmini.com',
      'https://music.toss.im',
      'https://toss-internal.com',
      'https://musixquare.apps.tossmini.com/path-is-not-an-origin',
      'https://musixquare.apps.tossmini.com.evil.example',
    ];

    for (const origin of origins) {
      const response = await appWorker.fetch(requestWithOrigin(origin), {});

      expect(response.status).toBe(403);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
  });

  it('allows exact configured preview origins only', async () => {
    const env = {
      TRUSTED_CORS_ORIGINS:
        'https://musixquare-review.pages.dev, https://musixquare-app.example.workers.dev',
    };

    const allowed = await appWorker.fetch(
      requestWithOrigin('https://musixquare-review.pages.dev'),
      env,
    );
    const denied = await appWorker.fetch(requestWithOrigin('https://other-review.pages.dev'), env);

    expect(allowed.status).not.toBe(403);
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://musixquare-review.pages.dev',
    );
    expect(denied.status).toBe(403);
    expect(denied.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('Cloudflare app worker WebAssembly CSP', () => {
  function directive(csp: string, name: string): string[] {
    const match = csp
      .split(';')
      .map((value) => value.trim().split(/\s+/))
      .find(([directiveName]) => directiveName === name);
    return match ?? [];
  }

  it('allows WebAssembly compilation without enabling JavaScript eval or broadening workers', async () => {
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config'),
      {},
    );
    const csp = response.headers.get('Content-Security-Policy') || '';
    const scriptSrc = directive(csp, 'script-src');
    const workerSrc = directive(csp, 'worker-src');

    expect(scriptSrc).toContain("'wasm-unsafe-eval'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(workerSrc).toEqual(['worker-src', "'self'", 'blob:']);
    expect(response.headers.get('Cross-Origin-Opener-Policy')).toBeNull();
    expect(response.headers.get('Cross-Origin-Embedder-Policy')).toBeNull();
  });

  it('keeps fonts same-origin', async () => {
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config'),
      {},
    );
    const csp = response.headers.get('Content-Security-Policy') || '';
    expect(directive(csp, 'font-src')).toEqual(['font-src', "'self'", 'data:']);
  });

  it('pins image and connection destinations to the production host inventory', async () => {
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config'),
      {},
    );
    const csp = response.headers.get('Content-Security-Policy') || '';

    expect(directive(csp, 'img-src')).toEqual([
      'img-src',
      "'self'",
      'data:',
      'blob:',
      'https://img.youtube.com',
      'https://i.ytimg.com',
      'https://app.trysoro.com',
      'https://afocirmbqdxnkyescnev.supabase.co',
    ]);
    expect(directive(csp, 'connect-src')).toEqual([
      'connect-src',
      "'self'",
      'blob:',
      'https://www.youtube.com',
      'https://musixquare.com',
      'https://demo.musixquare.com',
      'https://share.musixquare.com',
      'https://signal.musixquare.com',
      'https://signal-alt.musixquare.com',
      'wss://signal.musixquare.com',
      'wss://signal-alt.musixquare.com',
      'https://01353882e4eea3a5acaa0c45e8336af4.r2.cloudflarestorage.com',
      'https://challenges.cloudflare.com',
      'https://cloudflareinsights.com',
    ]);
  });

  it('keeps Worker and Static Assets CSPs identical with form and framing restrictions', async () => {
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config'),
      {},
    );
    const workerCsp = response.headers.get('Content-Security-Policy') || '';
    const staticHeaders = await readFile(
      new URL('../../../cloudflare/app-static-assets/_headers', import.meta.url),
      'utf8',
    );
    const staticCsp =
      staticHeaders
        .split(/\r?\n/u)
        .find((line) => line.trimStart().startsWith('Content-Security-Policy:'))
        ?.trimStart()
        .slice('Content-Security-Policy:'.length)
        .trim() || '';

    expect(workerCsp).toBe(staticCsp);
    expect(directive(workerCsp, 'form-action')).toEqual(['form-action', "'self'"]);
    expect(directive(workerCsp, 'frame-ancestors')).toEqual(['frame-ancestors', "'none'"]);
  });
});

describe('Cloudflare app worker sensitive endpoint rate limit', () => {
  function installRateLimitCache() {
    const store = new Map<string, string>();
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn(async (request: Request) => {
          const value = store.get(request.url);
          return value === undefined ? undefined : new Response(value);
        }),
        put: vi.fn(async (request: Request, response: Response) => {
          store.set(request.url, await response.text());
        }),
      },
    });
  }

  function createAdaptivePressureBinding(allowedCalls: number) {
    const counts = new Map<string, number>();
    const limit = vi.fn(async ({ key }: { key: string }) => {
      const next = (counts.get(key) || 0) + 1;
      counts.set(key, next);
      return { success: next <= allowedCalls };
    });
    return { binding: { limit }, limit };
  }

  it('fails closed for paid endpoints when capability auth is not configured', async () => {
    const env = {};

    const requests = [
      new Request('https://musixquare.com/api/get-turn-config', {
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': '203.0.113.19',
        },
      }),
      new Request('https://musixquare.com/api/get-turn-config', {
        headers: {
          Host: 'musixquare.com',
          'Sec-Fetch-Site': 'same-origin',
          'CF-Connecting-IP': '203.0.113.19',
        },
      }),
    ];

    for (const request of requests) {
      const response = await appWorker.fetch(request, env);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'CAPABILITY_NOT_CONFIGURED' });
    }
  });

  it('lets the explicit unguarded override reach provider resolution', async () => {
    const env = {
      MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
    };

    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/get-turn-config', {
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': '203.0.113.18',
        },
      }),
      env,
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'TURN_CONFIG_UNAVAILABLE' });
  });

  it('requires a capability token when capability auth is enabled', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
    };

    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/get-turn-config', {
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': '203.0.113.20',
        },
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'CAPABILITY_REQUIRED' });
  });

  it('uses one atomic pair for valid TURN limits without charging invalid tokens to a shared IP bucket', async () => {
    // All consumes in this assertion must belong to one fixed rate window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const control = createAtomicRateControlBinding();
    const ip = '203.0.113.121';
    const env = {
      MXQR_CAPABILITY_SECRET: 'paired-turn-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      CLOUDFLARE_TURN_KEY_ID: 'turn-key',
      CLOUDFLARE_TURN_API_TOKEN: 'turn-token',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    };
    const mint = await mintWithProofOfWork(env, ['turn'], ip);
    const token = ((await mint.json()) as { token: string }).token;
    const upstream = vi.fn(async () =>
      Response.json({
        iceServers: [
          {
            urls: 'turn:turn.cloudflare.com:3478?transport=udp',
            username: 'turn-user',
            credential: 'turn-credential',
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', upstream);
    const request = (capabilityToken: string) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/get-turn-config', {
          headers: {
            Origin: 'https://musixquare.com',
            'CF-Connecting-IP': ip,
            'X-MXQR-Capability': capabilityToken,
          },
        }),
        env,
      );

    for (let index = 0; index < 8; index += 1) {
      expect((await request(token)).status).toBe(200);
    }
    const capabilityLimited = await request(token);
    expect(capabilityLimited.status).toBe(429);
    await expect(capabilityLimited.json()).resolves.toEqual({ error: 'Too Many Requests' });

    const invalid = await request('invalid-capability-token');
    expect(invalid.status).toBe(401);
    await expect(invalid.json()).resolves.toEqual({ error: 'CAPABILITY_REQUIRED' });
    expect(control.rateFetchCount()).toBe(9);
    const pairObjects = control
      .objectNames()
      .filter((name) => name.startsWith('musixquare-abuse-rate-pair-v1:'));
    expect(pairObjects).toHaveLength(1);
    expect(pairObjects[0]).toMatch(
      /^musixquare-abuse-rate-pair-v1:app-turn-config:[A-Za-z0-9_-]+$/,
    );
    expect(upstream).toHaveBeenCalledTimes(8);
  });

  it('counts TURN and Realtime requests of one IPv6 /64 in one address limit', async () => {
    // All consumes in this assertion must belong to one fixed rate window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const control = createAtomicRateControlBinding();
    const env = {
      MXQR_CAPABILITY_SECRET: 'address-block-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      CLOUDFLARE_TURN_KEY_ID: 'turn-key',
      CLOUDFLARE_TURN_API_TOKEN: 'turn-token',
      CLOUDFLARE_REALTIME_APP_ID: 'test-app',
      CLOUDFLARE_REALTIME_API_TOKEN: 'test-realtime-secret-at-least-32',
      YOUTUBE_API_KEY: 'youtube-key',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/sessions/new')
          ? Response.json({ sessionId: 'address-block-session' })
          : Response.json({
              iceServers: [
                {
                  urls: 'turn:turn.cloudflare.com:3478?transport=udp',
                  username: 'turn-user',
                  credential: 'turn-credential',
                },
              ],
              items: [],
            }),
      ),
    );
    const limitObjects = (endpoint: string) =>
      control.objectNames().filter((name) => name.includes(`:app-${endpoint}:`)).length;
    const visit = async (ip: string) => {
      const mint = await mintWithProofOfWork(env, ['realtime', 'turn', 'youtube-search'], ip);
      const headers = {
        Origin: 'https://musixquare.com',
        'Content-Type': 'application/json',
        'CF-Connecting-IP': ip,
        'X-MXQR-Capability': ((await mint.json()) as { token: string }).token,
      };
      const realtime = (body: Record<string, unknown>) =>
        appWorker.fetch(
          new Request('https://musixquare.com/api/cloudflare-realtime', {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
          }),
          env,
        );
      const turn = await appWorker.fetch(
        new Request('https://musixquare.com/api/get-turn-config', { headers }),
        env,
      );
      expect(turn.status).toBe(200);
      const created = await realtime({ action: 'new-session' });
      expect(created.status).toBe(200);
      const session = (await created.json()) as { sessionId: string; sessionOwnerToken: string };
      expect((await realtime({ action: 'tracks-new', ...session, payload: {} })).status).toBe(200);
      const search = await appWorker.fetch(
        new Request('https://musixquare.com/api/youtube-search?q=music', { headers }),
        env,
      );
      expect(search.status).toBe(200);
    };

    await visit('2001:db8:1:2::1');
    await visit('2001:db8:1:2:ffff::2');
    expect(limitObjects('turn-config')).toBe(1);
    expect(limitObjects('realtime-new-session')).toBe(1);
    expect(limitObjects('realtime-mutation')).toBe(1);
    // Search keeps one limit for each address: 30 a minute do not fit a venue.
    expect(limitObjects('yt-search')).toBe(2);

    await visit('2001:db8:1:3::1');
    expect(limitObjects('turn-config')).toBe(2);
    expect(limitObjects('realtime-new-session')).toBe(2);
    expect(limitObjects('realtime-mutation')).toBe(2);
  });

  it('routes a capability-authorized Standard signaling bridge without binding its session to a relay IP', async () => {
    const control = createAtomicRateControlBinding();
    const openedFromIp = '203.0.113.210';
    const resumedFromIp = '203.0.113.211';
    const bridgedAuthFrame = JSON.stringify({
      type: 'guest-auth',
      reconnectSecret: 'ram-only',
      appBuild: 785,
    });
    const internalRequests: Array<{ objectName: string; request: Request; body: unknown }> = [];
    const signalingRooms = {
      idFromName: vi.fn((name: string) => name),
      get: vi.fn((objectName: string) => ({
        fetch: vi.fn(async (request: Request) => {
          const body = await request.json();
          internalRequests.push({ objectName, request, body });
          const pathname = new URL(request.url).pathname;
          if (pathname.endsWith('/open')) return Response.json({ ok: true });
          if (pathname.endsWith('/send')) return Response.json({ v: 1, ack: 1 });
          if (pathname.endsWith('/poll')) return Response.json({ v: 1, events: [] });
          if (pathname.endsWith('/close')) return Response.json({ ok: true });
          return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
        }),
      })),
    };
    const env = {
      MXQR_CAPABILITY_SECRET: 'standard-bridge-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
      PRO_SIGNALING_ROOMS: signalingRooms,
    };
    const mint = await mintWithProofOfWork(env, ['standard-signaling'], openedFromIp);
    const capabilityToken = ((await mint.json()) as { token: string }).token;

    const open = await appWorker.fetch(
      new Request('https://musixquare.com/api/standard-signaling/v1/bridge/open', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': openedFromIp,
          'X-MXQR-Capability': capabilityToken,
        },
        body: JSON.stringify({ roomId: '654321', role: 'guest', peerId: 'mx-peer_1' }),
      }),
      env,
    );
    expect(open.status, await open.clone().text()).toBe(200);
    const openPayload = (await open.json()) as { sessionToken: string };
    expect(openPayload).toMatchObject({
      sessionToken: expect.stringMatching(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/),
    });
    expect(signalingRooms.idFromName).toHaveBeenCalledWith(
      expect.stringMatching(/^mxqr-standard-http-bridge-v1:[A-Za-z0-9_-]{32}$/),
    );
    const opened = internalRequests[0];
    expect(opened?.request.headers.get('x-mxqr-standard-http-bridge')).toBe('v1');
    expect(opened?.body).toMatchObject({
      v: 1,
      roomId: '654321',
      role: 'guest',
      peerId: 'mx-peer_1',
      sessionId: expect.stringMatching(/^[A-Za-z0-9_-]{32}$/),
      generation: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
    });

    const send = await appWorker.fetch(
      new Request('https://musixquare.com/api/standard-signaling/v1/bridge/send', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': resumedFromIp,
          Authorization: `Bearer ${openPayload.sessionToken}`,
        },
        body: JSON.stringify({ v: 1, cseq: 1, frame: bridgedAuthFrame }),
      }),
      env,
    );
    expect(send.status).toBe(200);
    await expect(send.json()).resolves.toEqual({ v: 1, ack: 1 });
    const sent = internalRequests[1];
    expect(sent?.objectName).toBe(opened?.objectName);
    expect(JSON.stringify(sent?.body)).not.toContain(openPayload.sessionToken);
    expect(sent?.body).toMatchObject({
      v: 1,
      roomId: '654321',
      role: 'guest',
      peerId: 'mx-peer_1',
      request: {
        v: 1,
        cseq: 1,
        // The frame (with the client's build) reaches the bridge byte-identical.
        frame: bridgedAuthFrame,
      },
    });

    const poll = await appWorker.fetch(
      new Request('https://musixquare.com/api/standard-signaling/v1/bridge/poll', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': resumedFromIp,
          Authorization: `Bearer ${openPayload.sessionToken}`,
        },
        body: JSON.stringify({ v: 1, requestEpoch: 1, ack: 0, waitMs: 0 }),
      }),
      env,
    );
    expect(poll.status).toBe(200);
    await expect(poll.json()).resolves.toEqual({ v: 1, events: [] });

    const close = await appWorker.fetch(
      new Request('https://musixquare.com/api/standard-signaling/v1/bridge/close', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': resumedFromIp,
          Authorization: `Bearer ${openPayload.sessionToken}`,
        },
      }),
      env,
    );
    expect(close.status).toBe(200);
    expect(internalRequests[3]?.objectName).toBe(opened?.objectName);
  });

  it('fails closed before bridge lookup for untrusted, reserved, and forged sessions', async () => {
    const control = createAtomicRateControlBinding();
    const ip = '203.0.113.212';
    const signalingRooms = {
      idFromName: vi.fn((name: string) => name),
      get: vi.fn(() => ({ fetch: vi.fn() })),
    };
    const env = {
      MXQR_CAPABILITY_SECRET: 'standard-bridge-rejection-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
      PRO_SIGNALING_ROOMS: signalingRooms,
    };
    const mint = await mintWithProofOfWork(env, ['standard-signaling'], ip);
    const capabilityToken = ((await mint.json()) as { token: string }).token;
    const openRequest = (origin: string, roomId: string) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/standard-signaling/v1/bridge/open', {
          method: 'POST',
          headers: {
            Origin: origin,
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
            'X-MXQR-Capability': capabilityToken,
          },
          body: JSON.stringify({ roomId, role: 'host', peerId: 'mx-host' }),
        }),
        env,
      );

    expect((await openRequest('https://evil.example', '654321')).status).toBe(403);
    expect((await openRequest('https://musixquare.com', '012345')).status).toBe(400);
    const forged = await appWorker.fetch(
      new Request('https://musixquare.com/api/standard-signaling/v1/bridge/send', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
          Authorization: `Bearer ${'A'.repeat(64)}.${'B'.repeat(43)}`,
        },
        body: JSON.stringify({ v: 1, cseq: 1, frame: '{}' }),
      }),
      env,
    );
    expect(forged.status).toBe(401);
    expect(signalingRooms.idFromName).not.toHaveBeenCalled();
    expect(signalingRooms.get).not.toHaveBeenCalled();
  });

  it('bounds capability tokens before WebCrypto while preserving normal and boundary behavior', async () => {
    const capabilityTokenMaxLength = 512;
    const control = createAtomicRateControlBinding();
    const ip = '203.0.113.122';
    const env = {
      MXQR_CAPABILITY_SECRET: 'bounded-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      CLOUDFLARE_TURN_KEY_ID: 'turn-key',
      CLOUDFLARE_TURN_API_TOKEN: 'turn-token',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    };
    const mint = await mintWithProofOfWork(env, ['turn'], ip);
    const token = ((await mint.json()) as { token: string }).token;
    expect(token.length).toBeLessThan(capabilityTokenMaxLength);

    const upstream = vi.fn(async () =>
      Response.json({
        iceServers: [
          {
            urls: 'turn:turn.cloudflare.com:3478?transport=udp',
            username: 'turn-user',
            credential: 'turn-credential',
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', upstream);
    const request = (capabilityToken: string) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/get-turn-config', {
          headers: {
            Origin: 'https://musixquare.com',
            'CF-Connecting-IP': ip,
            'X-MXQR-Capability': capabilityToken,
          },
        }),
        env,
      );
    const signSpy = vi.spyOn(crypto.subtle, 'sign');
    const signedByteLengths = () => signSpy.mock.calls.map(([, , data]) => data.byteLength);

    try {
      signSpy.mockClear();
      const normal = await request(token);
      expect(normal.status).toBe(200);
      expect(signedByteLengths()).toContain(token.split('.')[0].length);

      const boundaryPayload = 'A'.repeat(capabilityTokenMaxLength - 44);
      const boundaryToken = `${boundaryPayload}.${'A'.repeat(43)}`;
      expect(boundaryToken).toHaveLength(capabilityTokenMaxLength);
      signSpy.mockClear();
      const boundary = await request(boundaryToken);
      expect(boundary.status).toBe(401);
      expect(signedByteLengths()).toContain(boundaryPayload.length);

      const oversizedPayload = `${boundaryPayload}A`;
      const oversizedToken = `${oversizedPayload}.${'A'.repeat(43)}`;
      expect(oversizedToken).toHaveLength(capabilityTokenMaxLength + 1);
      signSpy.mockClear();
      const oversized = await request(oversizedToken);
      expect(oversized.status).toBe(401);
      expect(signedByteLengths()).not.toContain(oversizedPayload.length);

      const malformedPayload = `${'A'.repeat(64)}!`;
      const malformedToken = `${malformedPayload}.${'A'.repeat(43)}`;
      signSpy.mockClear();
      const malformed = await request(malformedToken);
      expect(malformed.status).toBe(401);
      expect(signedByteLengths()).not.toContain(malformedPayload.length);

      expect(control.rateFetchCount()).toBe(1);
      expect(upstream).toHaveBeenCalledTimes(1);
    } finally {
      signSpy.mockRestore();
    }
  });

  it('reports transparent proof-of-work when Turnstile is not configured', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
    };

    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config', {
        headers: {
          Origin: 'https://musixquare.com',
        },
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      capabilityRequired: true,
      turnstileSiteKey: '',
      turnstileRequired: false,
      proofOfWorkRequired: true,
      proofOfWorkDifficulty: 12,
      proofOfWorkAdaptive: false,
      proofOfWorkMaxDifficulty: 12,
      proofOfWorkTtl: 120,
    });
  });

  it('keeps 100 same-NAT room challenges at baseline and escalates only after abusive pressure', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T00:00:30.000Z'));
    installRateLimitCache();
    const ip = '203.0.113.123';
    const scopes = ['realtime', 'remote-share', 'turn', 'youtube-search'];
    const roomPressure = createAdaptivePressureBinding(150);
    const generalPressure = createAdaptivePressureBinding(15);
    const env = {
      MXQR_CAPABILITY_SECRET: 'adaptive-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      MXQR_CAPABILITY_POW_ADAPTIVE_ENABLED: 'true',
      MXQR_CAPABILITY_POW_ADAPTIVE_MAX_DIFFICULTY: '10',
      MXQR_CAPABILITY_POW_ROOM_PRESSURE: roomPressure.binding,
      MXQR_CAPABILITY_POW_GENERAL_PRESSURE: generalPressure.binding,
    };
    const challengeRequest = () =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/capability-challenge', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
          },
          body: JSON.stringify({ scopes }),
        }),
        env,
      );
    const failedProofRequest = () =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/capability-token', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
          },
          body: JSON.stringify({
            scopes,
            proofOfWork: { challenge: 'invalid.signature', solution: '0' },
          }),
        }),
        env,
      );

    const securityConfig = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config', {
        headers: { Origin: 'https://musixquare.com' },
      }),
      env,
    );
    await expect(securityConfig.json()).resolves.toMatchObject({
      proofOfWorkDifficulty: 8,
      proofOfWorkAdaptive: true,
      proofOfWorkMaxDifficulty: 10,
    });

    for (let index = 0; index < 100; index += 1) {
      const response = await challengeRequest();
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ difficulty: 8 });
    }
    for (let index = 0; index < 50; index += 1) {
      const response = await failedProofRequest();
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({ error: 'PROOF_OF_WORK_FAILED' });
    }

    const escalated = await challengeRequest();
    const challenge = (await escalated.json()) as {
      challenge: string;
      difficulty: number;
    };
    expect(escalated.status).toBe(200);
    expect(challenge.difficulty).toBe(10);
    expect(roomPressure.limit).toHaveBeenCalledTimes(151);
    expect(generalPressure.limit).not.toHaveBeenCalled();

    const mint = await mintWithProofOfWork(env, scopes, ip, {
      challenge: challenge.challenge,
      solution: await solveProofOfWork(challenge.challenge, challenge.difficulty),
    });
    expect(mint.status).toBe(200);
    await expect(mint.json()).resolves.toMatchObject({ scopes });
  });

  it('uses the atomic edge-pressure binding across a concurrent threshold burst', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T00:00:30.000Z'));
    // Every concurrent Cache match can observe the same old value before its
    // put settles. The Rate Limiting binding fake remains atomic, proving that
    // adaptive difficulty does not inherit that best-effort lost update.
    installRateLimitCache();
    const ip = '203.0.113.126';
    const roomPressure = createAdaptivePressureBinding(150);
    const env = {
      MXQR_CAPABILITY_SECRET: 'concurrent-pressure-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      MXQR_CAPABILITY_POW_ADAPTIVE_ENABLED: 'true',
      MXQR_CAPABILITY_POW_ADAPTIVE_MAX_DIFFICULTY: '10',
      MXQR_CAPABILITY_POW_ROOM_PRESSURE: roomPressure.binding,
    };
    const responses = await Promise.all(
      Array.from({ length: 151 }, () =>
        appWorker.fetch(
          new Request('https://musixquare.com/api/capability-challenge', {
            method: 'POST',
            headers: {
              Origin: 'https://musixquare.com',
              'Content-Type': 'application/json',
              'CF-Connecting-IP': ip,
            },
            body: JSON.stringify({ scopes: ['turn'] }),
          }),
          env,
        ),
      ),
    );
    expect(responses.every((response) => response.status === 200)).toBe(true);
    const payloads = (await Promise.all(responses.map((response) => response.json()))) as Array<{
      difficulty: number;
    }>;
    expect(payloads.filter(({ difficulty }) => difficulty === 8)).toHaveLength(150);
    expect(payloads.filter(({ difficulty }) => difficulty === 10)).toHaveLength(1);
    expect(roomPressure.limit).toHaveBeenCalledTimes(151);
    const pressureKeys = roomPressure.limit.mock.calls.map(([input]) => input.key);
    expect(new Set(pressureKeys).size).toBe(1);
    expect(pressureKeys[0]).not.toBe(ip);
    expect(pressureKeys[0]).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  });

  it('uses a separate 15/min general pressure tier and falls back to baseline without a binding', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-15T00:00:30.000Z'));
    installRateLimitCache();
    const generalPressure = createAdaptivePressureBinding(15);
    const adaptiveEnv = {
      MXQR_CAPABILITY_SECRET: 'adaptive-general-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      MXQR_CAPABILITY_POW_ADAPTIVE_ENABLED: 'true',
      MXQR_CAPABILITY_POW_ADAPTIVE_MAX_DIFFICULTY: '10',
      MXQR_CAPABILITY_POW_GENERAL_PRESSURE: generalPressure.binding,
    };
    const challenge = (env: Record<string, unknown>, ip: string) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/capability-challenge', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
          },
          body: JSON.stringify({ scopes: ['remote-share'] }),
        }),
        env,
      );

    for (let index = 0; index < 15; index += 1) {
      await expect(
        challenge(adaptiveEnv, '203.0.113.124').then((value) => value.json()),
      ).resolves.toMatchObject({
        difficulty: 8,
      });
    }
    await expect(
      challenge(adaptiveEnv, '203.0.113.124').then((value) => value.json()),
    ).resolves.toMatchObject({ difficulty: 10 });
    expect(generalPressure.limit).toHaveBeenCalledTimes(16);

    const fallback = await challenge(
      {
        ...adaptiveEnv,
        MXQR_CAPABILITY_POW_GENERAL_PRESSURE: undefined,
      },
      '203.0.113.125',
    );
    expect(fallback.status).toBe(200);
    await expect(fallback.json()).resolves.toMatchObject({ difficulty: 8 });

    for (const brokenBinding of [
      { limit: vi.fn(async () => ({ success: 'not-boolean' })) },
      {
        limit: vi.fn(async () => {
          throw new Error('rate-limit binding unavailable');
        }),
      },
    ]) {
      const response = await challenge(
        {
          ...adaptiveEnv,
          MXQR_CAPABILITY_POW_GENERAL_PRESSURE: brokenBinding,
        },
        `203.0.113.${126 + brokenBinding.limit.mock.calls.length}`,
      );
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ difficulty: 8 });
    }
  });

  it.each([
    'evil.example',
    'musixquare.apps.tossmini.com',
    'musixquare.private-apps.tossmini.com',
    'unrelated.apps.tossmini.com',
    'tossmini.com',
  ])('rejects Turnstile tokens solved on unexpected hostname %s', async (hostname) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: true,
              action: 'mxqr-capability',
              hostname,
            }),
            { headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      TURNSTILE_SITE_KEY: 'site-key',
      TURNSTILE_SECRET_KEY: 'secret-key',
    };

    const mint = await appWorker.fetch(
      new Request('https://musixquare.com/api/capability-token', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.25',
        },
        body: JSON.stringify({ scopes: ['turn'], turnstileToken: 'token' }),
      }),
      env,
    );

    expect(mint.status).toBe(403);
    expect(await mint.json()).toEqual({ error: 'TURNSTILE_FAILED' });
  });

  it.each(['musixquare.com', 'www.musixquare.com'])(
    'mints capability tokens for valid Turnstile hostname %s',
    async (hostname) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                success: true,
                action: 'mxqr-capability',
                hostname,
              }),
              { headers: { 'Content-Type': 'application/json' } },
            ),
        ),
      );
      const env = {
        MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
        TURNSTILE_SITE_KEY: 'site-key',
        TURNSTILE_SECRET_KEY: 'secret-key',
      };

      const mint = await appWorker.fetch(
        new Request('https://musixquare.com/api/capability-token', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.26',
          },
          body: JSON.stringify({ scopes: ['turn'], turnstileToken: 'token' }),
        }),
        env,
      );
      const payload = (await mint.json()) as { token?: string };

      expect(mint.status).toBe(200);
      expect(payload.token).toMatch(/\./);
    },
  );

  it('honors configured Turnstile hostname wildcard allowlists', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: true,
              action: 'mxqr-capability',
              hostname: 'preview.musixquare.com',
            }),
            { headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      TURNSTILE_SITE_KEY: 'site-key',
      TURNSTILE_SECRET_KEY: 'secret-key',
      MXQR_TURNSTILE_ALLOWED_HOSTNAMES: '*.musixquare.com',
    };

    const mint = await appWorker.fetch(
      new Request('https://musixquare.com/api/capability-token', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.27',
        },
        body: JSON.stringify({ scopes: ['turn'], turnstileToken: 'token' }),
      }),
      env,
    );
    const payload = (await mint.json()) as { token?: string };

    expect(mint.status).toBe(200);
    expect(payload.token).toMatch(/\./);
  });

  it('rejects spoofable trusted-origin token minting by default when Turnstile is absent', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
    };
    const ip = '203.0.113.24';

    const mint = await appWorker.fetch(
      new Request('https://musixquare.com/api/capability-token', {
        method: 'POST',
        headers: {
          Host: 'musixquare.com',
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({ scopes: ['turn'] }),
      }),
      env,
    );

    expect(mint.status).toBe(403);
    expect(await mint.json()).toEqual({ error: 'PROOF_OF_WORK_FAILED' });
  });

  it('never treats a trusted Origin header as proof even when the retired flag is set', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MXQR_ALLOW_TRUSTED_ORIGIN_CAPABILITY_FALLBACK: 'true',
    };
    const ip = '203.0.113.21';
    const mint = await appWorker.fetch(
      new Request('https://musixquare.com/api/capability-token', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({ scopes: ['turn'] }),
      }),
      env,
    );
    expect(mint.status).toBe(403);
    expect(await mint.json()).toEqual({ error: 'PROOF_OF_WORK_FAILED' });
  });

  it('rejects same-origin-inferred capability fallback by default when Turnstile is configured', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      TURNSTILE_SITE_KEY: 'site-key',
      TURNSTILE_SECRET_KEY: 'secret-key',
    };
    const ip = '203.0.113.22';

    const blocked = await appWorker.fetch(
      new Request('https://musixquare.com/api/get-turn-config', {
        headers: {
          Host: 'musixquare.com',
          'CF-Connecting-IP': ip,
        },
      }),
      env,
    );
    expect(blocked.status).toBe(401);

    const mint = await appWorker.fetch(
      new Request('https://musixquare.com/api/capability-token', {
        method: 'POST',
        headers: {
          Host: 'musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({ scopes: ['turn'] }),
      }),
      env,
    );

    expect(mint.status).toBe(403);
    expect(await mint.json()).toEqual({ error: 'TURNSTILE_REQUIRED' });
  });

  it('ignores the retired same-origin-inferred authentication flag', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MXQR_ALLOW_INFERRED_CAPABILITY_FALLBACK: 'true',
      TURNSTILE_SITE_KEY: 'site-key',
      TURNSTILE_SECRET_KEY: 'secret-key',
    };
    const ip = '203.0.113.23';

    const mint = await appWorker.fetch(
      new Request('https://musixquare.com/api/capability-token', {
        method: 'POST',
        headers: {
          Host: 'musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({ scopes: ['turn'] }),
      }),
      env,
    );
    expect(mint.status).toBe(403);
    expect(await mint.json()).toEqual({ error: 'TURNSTILE_REQUIRED' });
  });

  it('reports proof-of-work while Turnstile remains disabled even when keys exist', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      TURNSTILE_SITE_KEY: 'site-key',
      TURNSTILE_SECRET_KEY: 'secret-key',
    };

    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config', {
        headers: {
          Origin: 'https://musixquare.com',
        },
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      capabilityRequired: true,
      turnstileSiteKey: '',
      turnstileRequired: false,
      proofOfWorkRequired: true,
      proofOfWorkDifficulty: 12,
      proofOfWorkTtl: 120,
    });
  });

  it('mints PoW capability tokens and keeps YouTube search operational with Turnstile disabled', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      TURNSTILE_SITE_KEY: 'site-key',
      TURNSTILE_SECRET_KEY: 'secret-key',
      YOUTUBE_API_KEY: 'youtube-key',
    };
    const ip = '203.0.113.28';
    const mint = await mintWithProofOfWork(env, ['youtube-search', 'remote-share'], ip);
    const payload = (await mint.json()) as { token?: string };

    expect(mint.status).toBe(200);
    expect(payload.token).toMatch(/\./);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ items: [] })),
    );
    const allowed = await appWorker.fetch(
      new Request('https://musixquare.com/api/youtube-search?q=test', {
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': ip,
          'X-MXQR-Capability': payload.token || '',
        },
      }),
      env,
    );
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ query: 'test', results: [] });
  });

  it('binds proof-of-work to the exact scope set and client IP', async () => {
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
    };
    const proof = await requestProofOfWork(env, ['remote-share'], '203.0.113.40');

    const wrongScope = await mintWithProofOfWork(env, ['youtube-search'], '203.0.113.40', proof);
    const wrongIp = await mintWithProofOfWork(env, ['remote-share'], '203.0.113.41', proof);

    expect(wrongScope.status).toBe(403);
    expect(await wrongScope.json()).toEqual({ error: 'PROOF_OF_WORK_FAILED' });
    expect(wrongIp.status).toBe(403);
    expect(await wrongIp.json()).toEqual({ error: 'PROOF_OF_WORK_FAILED' });
  });

  it('takes twenty tries of a grant code a minute from one address', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-19T00:00:30.000Z'));
    const counts = new Map<string, string>();
    vi.stubGlobal('caches', {
      default: {
        match: async (request: Request) => {
          const count = counts.get(request.url);
          return count === undefined ? undefined : new Response(count);
        },
        put: async (request: Request, response: Response) => {
          counts.set(request.url, await response.text());
        },
      },
    });
    const attempt = async (address: string, action = 'redeem', method = 'POST') => {
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com/api/pro-grants/campaigns/asamo-0/${action}`, {
          method,
          headers: { Origin: 'https://musixquare.com', 'CF-Connecting-IP': address },
        }),
        {},
      );
      return { status: response.status, retryAfter: response.headers.get('Retry-After') };
    };
    // Without its databases the route answers 503 to every try that it takes.
    for (let index = 0; index < 20; index += 1) {
      expect((await attempt('203.0.113.70')).status).toBe(503);
    }
    expect(await attempt('203.0.113.70')).toEqual({ status: 429, retryAfter: '60' });
    // Nobody else waits for that address, and it may still read its own state.
    expect((await attempt('203.0.113.71')).status).toBe(503);
    expect((await attempt('203.0.113.70', 'session', 'GET')).status).toBe(503);
    vi.advanceTimersByTime(60_000);
    expect((await attempt('203.0.113.70')).status).toBe(503);
  });

  it('serves rate-limit rejections with the shared security headers', async () => {
    // Keep the complete burst in one rate-limit bucket when this test starts
    // immediately before a real wall-clock minute edge.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-19T00:00:30.000Z'));
    const control = createAtomicRateControlBinding();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          iceServers: [
            {
              urls: 'turn:turn.cloudflare.com:3478?transport=udp',
              username: 'turn-user',
              credential: 'turn-credential',
            },
          ],
        }),
      ),
    );
    const env = {
      MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
      CLOUDFLARE_TURN_KEY_ID: 'turn-key',
      CLOUDFLARE_TURN_API_TOKEN: 'turn-token',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    };
    const request = () =>
      new Request('https://musixquare.com/api/get-turn-config', {
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': '203.0.113.10',
        },
      });

    for (let i = 0; i < 60; i++) {
      expect((await appWorker.fetch(request(), env)).status).toBe(200);
    }

    const blocked = await appWorker.fetch(request(), env);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(Number(blocked.headers.get('Retry-After'))).toBeLessThanOrEqual(60);
    expect(blocked.headers.get('Strict-Transport-Security')).toContain('max-age=');
    expect(blocked.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(await blocked.json()).toEqual({ error: 'Too Many Requests' });
  });

  it.each([
    ['a YouTube search', '/api/youtube-search?q=test', null, 30],
    ['a YouTube playlist', '/api/youtube-playlist-manifest?playlistId=PL_LIMIT_01', null, 10],
    ['a new realtime session', '/api/cloudflare-realtime', { action: 'new-session' }, 250],
    ['a change of a realtime session', '/api/cloudflare-realtime', { action: 'renegotiate' }, 650],
  ] as const)(
    'takes %s from one address up to its limit a minute, whatever token it shows',
    async (_what, path, body, limit) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(1_800_000_000_000);
      const upstream = vi.fn();
      vi.stubGlobal('fetch', upstream);
      const env = {
        MXQR_CAPABILITY_SECRET: 'address-limit-capability-secret-at-least-32',
        MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
      };
      const ask = async (address: string) => {
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com${path}`, {
            method: body ? 'POST' : 'GET',
            headers: {
              Origin: 'https://musixquare.com',
              'Content-Type': 'application/json',
              'CF-Connecting-IP': address,
              'X-MXQR-Capability': 'invalid-capability-token',
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
          }),
          env,
        );
        return response.status;
      };
      // The count comes first, so guesses at a token are limited as well.
      for (let index = 0; index < limit; index += 1) {
        expect(await ask('203.0.113.140')).toBe(401);
      }
      expect(await ask('203.0.113.140')).toBe(429);
      expect(await ask('203.0.113.141')).toBe(401);
      vi.setSystemTime(1_800_000_059_999);
      expect(await ask('203.0.113.140')).toBe(429);
      vi.setSystemTime(1_800_000_060_000);
      expect(await ask('203.0.113.140')).toBe(401);
      expect(upstream).not.toHaveBeenCalled();
    },
  );

  it('takes 240 requests a minute from one session of the signaling fallback', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const env = {
      MXQR_CAPABILITY_SECRET: 'standard-bridge-limit-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
      PRO_SIGNALING_ROOMS: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (request: Request) =>
            Response.json(request.url.endsWith('/poll') ? { v: 1, events: [] } : { ok: true }),
        }),
      },
    };
    const bridge = (path: string, body: unknown, address: string, extra: Record<string, string>) =>
      appWorker.fetch(
        new Request(`https://musixquare.com/api/standard-signaling/v1/bridge/${path}`, {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': address,
            ...extra,
          },
          body: JSON.stringify(body),
        }),
        env,
      );
    const open = async (address: string) => {
      const mint = await mintWithProofOfWork(env, ['standard-signaling'], address);
      const { token } = (await mint.json()) as { token: string };
      const opened = await bridge(
        'open',
        { roomId: '654321', role: 'guest', peerId: 'mx-peer_1' },
        address,
        { 'X-MXQR-Capability': token },
      );
      expect(opened.status).toBe(200);
      return ((await opened.json()) as { sessionToken: string }).sessionToken;
    };
    const poll = async (session: string, address: string) => {
      const response = await bridge('poll', { v: 1, requestEpoch: 1, ack: 0, waitMs: 0 }, address, {
        Authorization: `Bearer ${session}`,
      });
      return response.status;
    };
    const session = await open('203.0.113.142');
    const other = await open('203.0.113.142');
    for (let index = 0; index < 240; index += 1) {
      expect(await poll(session, '203.0.113.142')).toBe(200);
    }
    // The session is counted, not the address that it comes from.
    expect(await poll(session, '203.0.113.143')).toBe(429);
    expect(await poll(other, '203.0.113.142')).toBe(200);
    vi.setSystemTime(1_800_000_060_000);
    expect(await poll(session, '203.0.113.142')).toBe(200);
  });

  it('allows separate 100-device TURN and realtime capability bursts without raising unrelated scope limits', async () => {
    // Keep all sequential requests in one rate-limit bucket even when the full
    // suite starts this test immediately before a real wall-clock minute edge.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-19T00:00:30.000Z'));
    installRateLimitCache();
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
    };
    const challengeRequest = (scopes: string[], ip: string) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/capability-challenge', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
          },
          body: JSON.stringify({ scopes }),
        }),
        env,
      );
    const tokenRequest = (scopes: string[], ip: string) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/capability-token', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
          },
          // An absent proof is intentionally rejected after the rate gate. We
          // only assert that the room-sized burst is not rejected as 429.
          body: JSON.stringify({ scopes }),
        }),
        env,
      );

    for (const scope of ['turn', 'realtime']) {
      for (let index = 0; index < 100; index += 1) {
        expect((await challengeRequest([scope], '203.0.113.110')).status).toBe(200);
        expect((await tokenRequest([scope], '203.0.113.110')).status).toBe(403);
      }
    }

    for (let index = 0; index < 30; index += 1) {
      expect((await challengeRequest(['remote-share'], '203.0.113.111')).status).toBe(200);
    }
    expect((await challengeRequest(['remote-share'], '203.0.113.111')).status).toBe(429);
    for (let index = 0; index < 30; index += 1) {
      expect((await tokenRequest(['remote-share'], '203.0.113.111')).status).toBe(403);
    }
    expect((await tokenRequest(['remote-share'], '203.0.113.111')).status).toBe(429);
  });

  it('gives the signaling fallback a room-sized mint allowance of its own', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-19T00:00:30.000Z'));
    installRateLimitCache();
    const roomPressure = createAdaptivePressureBinding(150);
    const generalPressure = createAdaptivePressureBinding(15);
    const env = {
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      MXQR_CAPABILITY_POW_ADAPTIVE_ENABLED: 'true',
      MXQR_CAPABILITY_POW_ADAPTIVE_MAX_DIFFICULTY: '10',
      MXQR_CAPABILITY_POW_ROOM_PRESSURE: roomPressure.binding,
      MXQR_CAPABILITY_POW_GENERAL_PRESSURE: generalPressure.binding,
    };
    const post = (path: string, scopes: string[]) =>
      appWorker
        .fetch(
          new Request(`https://musixquare.com${path}`, {
            method: 'POST',
            headers: {
              Origin: 'https://musixquare.com',
              'Content-Type': 'application/json',
              'CF-Connecting-IP': '203.0.113.112',
            },
            body: JSON.stringify({ scopes }),
          }),
          env,
        )
        .then((response) => response.status);

    // An absent proof is refused with 403 only after the admission counter.
    const signaling = ['standard-signaling'];
    for (let index = 0; index < 300; index += 1) {
      expect(await post('/api/capability-challenge', signaling)).toBe(200);
      expect(await post('/api/capability-token', signaling)).toBe(403);
    }
    expect(await post('/api/capability-challenge', signaling)).toBe(429);
    expect(await post('/api/capability-token', signaling)).toBe(429);
    expect(roomPressure.limit).toHaveBeenCalledTimes(300);
    expect(generalPressure.limit).not.toHaveBeenCalled();

    // The same devices still get the ordinary capability they mint next to it.
    const bundle = ['realtime', 'remote-share', 'turn', 'youtube-search'];
    expect(await post('/api/capability-challenge', bundle)).toBe(200);
    expect(await post('/api/capability-token', bundle)).toBe(403);
  });

  it('admits 100 same-NAT clients through TURN plus one full SFU recovery cycle', async () => {
    const control = createAtomicRateControlBinding();
    const ip = '203.0.113.120';
    const capabilitySecret = 'same-nat-capability-secret-at-least-32';
    const env = {
      MXQR_CAPABILITY_SECRET: capabilitySecret,
      MXQR_TURNSTILE_DISABLED: 'true',
      CLOUDFLARE_TURN_KEY_ID: 'turn-key',
      CLOUDFLARE_TURN_API_TOKEN: 'turn-token',
      CLOUDFLARE_REALTIME_APP_ID: 'test-app',
      CLOUDFLARE_REALTIME_API_TOKEN: 'test-realtime-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    };
    let nextSession = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/turn/keys/')) {
          return Response.json({
            iceServers: [
              {
                urls: ['turn:turn.cloudflare.com:3478?transport=udp'],
                username: 'turn-user',
                credential: 'turn-credential',
              },
            ],
          });
        }
        if (url.includes('/sessions/new')) {
          nextSession += 1;
          return Response.json({ sessionId: `same-nat-session-${nextSession}` });
        }
        return Response.json({});
      }),
    );

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(capabilitySecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sign = async (value: string) => {
      const signature = new Uint8Array(
        await crypto.subtle.sign('HMAC', key, encoder.encode(value)),
      );
      let binary = '';
      for (const byte of signature) binary += String.fromCharCode(byte);
      return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    };
    const encodePayload = (value: unknown) => {
      const bytes = encoder.encode(JSON.stringify(value));
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    };
    const now = Math.floor(Date.now() / 1000);
    const ipHash = await sign(`ip:${ip}`);
    const capabilityTokens = await Promise.all(
      Array.from({ length: 100 }, async (_, index) => {
        const payloadPart = encodePayload({
          v: 1,
          scopes: ['realtime', 'turn'],
          iat: now,
          exp: now + 600,
          ip: ipHash,
          jti: `same-nat-${index}`,
        });
        return `${payloadPart}.${await sign(payloadPart)}`;
      }),
    );
    const request = (url: string, token: string, body?: Record<string, unknown>) =>
      appWorker.fetch(
        new Request(url, {
          method: body ? 'POST' : 'GET',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
            'X-MXQR-Capability': token,
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        env,
      );

    await runTrackedBulkTestWork(async (signal) => {
      await mapWithConcurrency(capabilityTokens, 8, signal, async (token, index) => {
        const response = await request('https://musixquare.com/api/get-turn-config', token);
        expect(response.status, `TURN request ${index}: ${await response.clone().text()}`).toBe(
          200,
        );
      });

      // Every browser creates an initial subscription/publication session and
      // one successor for the single bounded host retry: 200 sessions behind
      // the same venue IP, still individually bounded by capability.
      const sessionTokens = [...capabilityTokens, ...capabilityTokens];
      const sessions = await mapWithConcurrency(sessionTokens, 8, signal, async (token) => {
        const response = await request('https://musixquare.com/api/cloudflare-realtime', token, {
          action: 'new-session',
        });
        expect(response.status).toBe(200);
        const session = (await response.json()) as {
          sessionId: string;
          sessionOwnerToken: string;
        };
        return { token, ...session };
      });

      // Each initial/successor session performs tracks-new, renegotiate, and
      // explicit tracks-close. 600 mutations leave deliberate operating
      // headroom below the 650/IP recovery ceiling.
      const mutations = [...sessions, ...sessions, ...sessions];
      await mapWithConcurrency(mutations, 8, signal, async (session) => {
        const response = await request(
          'https://musixquare.com/api/cloudflare-realtime',
          session.token,
          {
            action: 'renegotiate',
            sessionId: session.sessionId,
            sessionOwnerToken: session.sessionOwnerToken,
            payload: {},
          },
        );
        expect(response.status).toBe(200);
      });
    });
    // This deliberately executes 900 independently authenticated Worker
    // requests. WebCrypto shares a finite worker pool with Vitest, so a full
    // file-parallel run can take materially longer than the same spec in
    // isolation even though the assertions and production limits are
    // unchanged. Keep the regression realistic without making the suite
    // timing-sensitive to the runner's current CPU contention.
  }, 60_000);
});

describe('Cloudflare app worker signed proofs', () => {
  const secret = 'signed-proof-capability-secret-at-least-32';
  const realtimeSecret = 'signed-proof-realtime-secret-at-least-32';
  const otherSecret = 'another-signed-proof-secret-at-least-32';
  const ip = '203.0.113.230';
  type Claims = Record<string, any>;

  function proofEnv(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      MXQR_CAPABILITY_SECRET: secret,
      MXQR_TURNSTILE_DISABLED: 'true',
      MXQR_CAPABILITY_POW_DIFFICULTY: '8',
      YOUTUBE_API_KEY: 'youtube-key',
      CLOUDFLARE_TURN_KEY_ID: 'turn-key',
      CLOUDFLARE_TURN_API_TOKEN: 'turn-token',
      CLOUDFLARE_REALTIME_APP_ID: 'test-app',
      CLOUDFLARE_REALTIME_API_TOKEN: realtimeSecret,
      MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
      ...extra,
    };
  }

  /** The same proof with some claims changed, signed again as the Worker signs it. */
  function resign(
    proof: string,
    domain: string,
    change: (claims: Claims) => Claims,
    signingSecret = secret,
  ): string {
    const claims = JSON.parse(Buffer.from(proof.split('.')[0], 'base64url').toString()) as Claims;
    const payload = Buffer.from(JSON.stringify({ ...claims, ...change(claims) })).toString(
      'base64url',
    );
    const signature = createHmac('sha256', signingSecret)
      .update(`${domain}${payload}`)
      .digest('base64url');
    return `${payload}.${signature}`;
  }

  /** Expired, with the length that the Worker gives this proof. */
  const expired = ({ iat, exp }: Claims) => {
    const now = Math.floor(Date.now() / 1000);
    return { iat: now - (exp - iat), exp: now };
  };
  const fromTheFuture = ({ iat, exp }: Claims) => ({ iat: iat + 120, exp: exp + 120 });

  it.each([
    {
      name: 'the YouTube search',
      scope: 'youtube-search',
      otherScope: 'realtime',
      path: '/api/youtube-search?q=test',
    },
    {
      name: 'the YouTube playlist',
      scope: 'youtube-search',
      otherScope: 'turn',
      path: '/api/youtube-playlist-manifest?playlistId=PL_MANIFEST_01',
    },
    {
      name: 'the TURN credentials',
      scope: 'turn',
      otherScope: 'youtube-search',
      path: '/api/get-turn-config',
    },
    {
      name: 'a new SFU session',
      scope: 'realtime',
      otherScope: 'turn',
      path: '/api/cloudflare-realtime',
      body: { action: 'new-session' },
    },
    {
      name: 'the Standard signaling bridge',
      scope: 'standard-signaling',
      otherScope: 'realtime',
      path: '/api/standard-signaling/v1/bridge/open',
      body: { roomId: '654321', role: 'guest', peerId: 'mx-peer_1' },
    },
  ])('opens $name to a valid capability only', async ({ scope, otherScope, path, body }) => {
    const bridgeFetch = vi.fn(async () => Response.json({ ok: true }));
    const env = proofEnv({
      PRO_SIGNALING_ROOMS: {
        idFromName: (name: string) => name,
        get: () => ({ fetch: bridgeFetch }),
      },
    });
    const upstream = vi.fn(async () => Response.json({}));
    vi.stubGlobal('fetch', upstream);
    const mint = await mintWithProofOfWork(env, [scope], ip);
    const { token } = (await mint.json()) as { token: string };
    const ask = async (capability: string | null, address = ip) => {
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com${path}`, {
          method: body ? 'POST' : 'GET',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': address,
            ...(capability === null ? {} : { 'X-MXQR-Capability': capability }),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        env,
      );
      return { status: response.status, body: await response.json() };
    };

    for (const [name, capability, address] of [
      ['none', null],
      ['signed by somebody else', resign(token, '', () => ({}), otherSecret)],
      ['for another scope', resign(token, '', () => ({ scopes: [otherScope] }))],
      ['expired', resign(token, '', expired)],
      ['from the future', resign(token, '', fromTheFuture)],
      ['from another address', token, '203.0.113.231'],
    ] as const) {
      expect(await ask(capability, address), name).toEqual({
        status: 401,
        body: { error: 'CAPABILITY_REQUIRED' },
      });
    }
    expect(upstream).not.toHaveBeenCalled();
    expect(bridgeFetch).not.toHaveBeenCalled();

    const answer = await ask(resign(token, '', () => ({})));
    expect(answer.body).not.toEqual({ error: 'CAPABILITY_REQUIRED' });
    expect(upstream.mock.calls.length + bridgeFetch.mock.calls.length).toBe(1);
  });

  it('gives a capability only for a current challenge of its own that was solved', async () => {
    const env = proofEnv();
    const scopes = ['youtube-search'];
    const { challenge } = await requestProofOfWork(env, scopes, ip);
    const domain = 'capability-pow:';
    const mint = async (changed: string, difficulty = 8, solution?: string) => {
      const response = await mintWithProofOfWork(env, scopes, ip, {
        challenge: changed,
        solution: solution ?? solveProofOfWork(changed, difficulty),
      });
      return { status: response.status, body: await response.json() };
    };
    const unsolved = Array.from({ length: 1_000 }, (_, index) => String(index)).find(
      (solution) =>
        createHash('sha256').update(`mxqr-pow-v1:${challenge}:${solution}`).digest()[0] !== 0,
    );

    for (const [name, attempt] of [
      ['another secret', () => mint(resign(challenge, domain, () => ({}), otherSecret))],
      ['expired', () => mint(resign(challenge, domain, expired))],
      ['from the future', () => mint(resign(challenge, domain, fromTheFuture))],
      [
        'a longer life',
        () => mint(resign(challenge, domain, ({ exp }) => ({ exp: Number(exp) + 60 }))),
      ],
      [
        'easier',
        () =>
          mint(
            resign(challenge, domain, () => ({ difficulty: 4 })),
            4,
          ),
      ],
      [
        'harder than asked',
        () =>
          mint(
            resign(challenge, domain, () => ({ difficulty: 9 })),
            9,
          ),
      ],
      [
        'for a longer capability',
        () => mint(resign(challenge, domain, () => ({ capabilityTtl: 1 }))),
      ],
      ['not solved', () => mint(challenge, 8, unsolved)],
    ] as const) {
      expect(await attempt(), name).toEqual({
        status: 403,
        body: { error: 'PROOF_OF_WORK_FAILED' },
      });
    }
    expect(await mint(resign(challenge, domain, () => ({})))).toMatchObject({
      status: 200,
      body: { token: expect.any(String), scopes },
    });
  });

  it('lets only the current owner proof of an SFU session change that session', async () => {
    const env = proofEnv();
    const upstream = vi.fn(async (input: RequestInfo | URL) =>
      Response.json(String(input).endsWith('/sessions/new') ? { sessionId: 'own-session' } : {}),
    );
    vi.stubGlobal('fetch', upstream);
    const mint = await mintWithProofOfWork(env, ['realtime'], ip);
    const { token } = (await mint.json()) as { token: string };
    const ask = async (body: Record<string, unknown>) => {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/cloudflare-realtime', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
            'X-MXQR-Capability': token,
          },
          body: JSON.stringify(body),
        }),
        env,
      );
      return { status: response.status, body: (await response.json()) as any };
    };
    const created = await ask({ action: 'new-session' });
    const owner = created.body.sessionOwnerToken as string;
    upstream.mockClear();
    const domain = 'realtime-session:';
    const close = (sessionOwnerToken: string) =>
      ask({ action: 'tracks-close', sessionId: 'own-session', sessionOwnerToken, payload: {} });

    for (const [name, proof] of [
      ['another secret', resign(owner, domain, () => ({}), otherSecret)],
      ['the capability secret', resign(owner, domain, () => ({}), secret)],
      ['expired', resign(owner, domain, expired, realtimeSecret)],
      ['from the future', resign(owner, domain, fromTheFuture, realtimeSecret)],
      ['another app', resign(owner, domain, () => ({ app: 'other-app' }), realtimeSecret)],
    ] as const) {
      expect(await close(proof), name).toEqual({
        status: 403,
        body: { error: 'REALTIME_SESSION_CAPABILITY_REQUIRED' },
      });
    }
    expect(upstream).not.toHaveBeenCalled();
    expect((await close(resign(owner, domain, () => ({}), realtimeSecret))).status).toBe(200);
    expect(upstream).toHaveBeenCalledOnce();
  });

  it('continues a Standard signaling bridge only with its own current session proof', async () => {
    const bridgeFetch = vi.fn(async (request: Request) =>
      Response.json(request.url.endsWith('/open') ? { ok: true } : { v: 1, ack: 1 }),
    );
    const env = proofEnv({
      PRO_SIGNALING_ROOMS: {
        idFromName: (name: string) => name,
        get: () => ({ fetch: bridgeFetch }),
      },
    });
    const mint = await mintWithProofOfWork(env, ['standard-signaling'], ip);
    const { token } = (await mint.json()) as { token: string };
    const post = async (path: string, headers: Record<string, string>, body: unknown) => {
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com/api/standard-signaling/v1/bridge/${path}`, {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
            ...headers,
          },
          body: JSON.stringify(body),
        }),
        env,
      );
      return { status: response.status, body: (await response.json()) as any };
    };
    const opened = await post(
      'open',
      { 'X-MXQR-Capability': token },
      { roomId: '654321', role: 'guest', peerId: 'mx-peer_1' },
    );
    const session = opened.body.sessionToken as string;
    bridgeFetch.mockClear();
    const domain = 'standard-http-bridge:';
    const send = (proof: string) =>
      post('send', { Authorization: `Bearer ${proof}` }, { v: 1, cseq: 1, frame: '{}' });

    for (const [name, proof] of [
      ['another secret', resign(session, domain, () => ({ peer: 'mx-peer_2' }), otherSecret)],
      ['expired', resign(session, domain, expired)],
      ['from the future', resign(session, domain, fromTheFuture)],
      ['a longer life', resign(session, domain, ({ exp }) => ({ exp: Number(exp) + 60 }))],
      ['a capability', token],
    ] as const) {
      expect(await send(proof), name).toEqual({
        status: 401,
        body: { error: 'STANDARD_SIGNALING_BRIDGE_SESSION_REQUIRED' },
      });
    }
    expect(bridgeFetch).not.toHaveBeenCalled();
    expect((await send(resign(session, domain, () => ({})))).status).toBe(200);
    expect(bridgeFetch).toHaveBeenCalledOnce();
  });
});

describe('Cloudflare app worker JSON body limits', () => {
  it('enforces the full upstream deadline for non-cooperative headers and consumers', async () => {
    vi.useFakeTimers();
    let headerSignal: AbortSignal | null = null;
    let resolveHeaders!: (response: Response) => void;
    const lateBodyCancel = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn((_resource: RequestInfo | URL, init?: RequestInit) => {
        headerSignal = init?.signal || null;
        return new Promise<Response>((resolve) => {
          resolveHeaders = resolve;
        });
      }),
    );

    const stalledHeaders = fetchAndConsumeWithTimeout(
      'https://upstream.example/headers',
      {},
      250,
      async () => 'unreachable',
    );
    const stalledHeadersRejection = expect(stalledHeaders).rejects.toThrow(
      'Upstream response timed out',
    );
    await vi.advanceTimersByTimeAsync(251);
    await stalledHeadersRejection;
    expect((headerSignal as AbortSignal | null)?.aborted).toBe(true);

    resolveHeaders(
      new Response(
        new ReadableStream<Uint8Array>({
          cancel: lateBodyCancel,
        }),
      ),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(lateBodyCancel).toHaveBeenCalledOnce();

    const activeBodyCancel = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            new ReadableStream<Uint8Array>({
              cancel: activeBodyCancel,
            }),
          ),
      ),
    );
    const stalledConsumer = fetchAndConsumeWithTimeout(
      'https://upstream.example/body',
      {},
      250,
      () => new Promise<never>(() => undefined),
    );
    const stalledConsumerRejection = expect(stalledConsumer).rejects.toThrow(
      'Upstream response timed out',
    );
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(251);
    await stalledConsumerRejection;
    expect(activeBodyCancel).toHaveBeenCalledOnce();
  });

  it('fails closed when configured HMAC signing secrets are too short', async () => {
    const capability = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config', {
        headers: { Origin: 'https://musixquare.com' },
      }),
      { MXQR_CAPABILITY_SECRET: 'weak' },
    );
    const admin = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.89' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      {
        MXQR_ADMIN_PASSWORD: 'admin-password-strong',
        MXQR_ADMIN_SESSION_SECRET: 'weak',
      },
    );

    expect(capability.status).toBe(503);
    expect(await capability.json()).toEqual({ error: 'CAPABILITY_SECRET_INVALID' });
    expect(admin.status).toBe(503);
    expect(await admin.json()).toEqual({ error: 'ADMIN_NOT_CONFIGURED' });
  });

  it('fails closed when the admin password is outside the UTF-8 byte contract', async () => {
    for (const [password, ip] of [
      ['x'.repeat(15), '203.0.113.181'],
      ['x'.repeat(257), '203.0.113.182'],
    ]) {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/admin/login', {
          method: 'POST',
          headers: adminMutationHeaders({ 'CF-Connecting-IP': ip }),
          body: JSON.stringify({ password }),
        }),
        {
          MXQR_ADMIN_PASSWORD: password,
          MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
        },
      );
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ error: 'ADMIN_NOT_CONFIGURED' });
    }
  });

  it('treats admin password and session-secret whitespace as exact secret material', async () => {
    const password = '  admin-password-strong  ';
    const sessionSecret = '  test-admin-session-secret-at-least-32  ';
    const env = {
      MXQR_ADMIN_PASSWORD: password,
      MXQR_ADMIN_SESSION_SECRET: sessionSecret,
    };
    const login = (candidate: string, ip: string) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/admin/login', {
          method: 'POST',
          headers: adminMutationHeaders({ 'CF-Connecting-IP': ip }),
          body: JSON.stringify({ password: candidate }),
        }),
        env,
      );

    const normalizedCredential = await login(password.trim(), '203.0.113.183');
    expect(normalizedCredential.status).toBe(401);
    await expect(normalizedCredential.json()).resolves.toEqual({ error: 'INVALID_PASSWORD' });

    const exactCredential = await login(password, '203.0.113.184');
    expect(exactCredential.status).toBe(200);
    const cookie = (exactCredential.headers.get('set-cookie') || '').split(';')[0];
    expect(cookie).toContain('__Host-mxqr_admin=');

    const exactSession = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/session', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    await expect(exactSession.json()).resolves.toEqual({
      authenticated: true,
      configured: true,
    });

    const normalizedSecretSession = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/session', {
        headers: { Cookie: cookie },
      }),
      { ...env, MXQR_ADMIN_SESSION_SECRET: sessionSecret.trim() },
    );
    await expect(normalizedSecretSession.json()).resolves.toEqual({
      authenticated: false,
      configured: true,
    });
  });

  it('domain-separates admin sessions and enforces their exact 12-hour payload', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-09T12:00:00.000Z'));
    const secret = 'shared-test-signing-secret-at-least-32';
    const now = Math.floor(Date.now() / 1_000);
    const validPayload = {
      v: 1,
      iat: now,
      exp: now + 12 * 60 * 60,
      nonce: 'A'.repeat(22),
    };
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: secret,
    };
    const authenticated = async (token: string) => {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/admin/session', {
          headers: { Cookie: `__Host-mxqr_admin=${token}` },
        }),
        env,
      );
      return ((await response.json()) as { authenticated: boolean }).authenticated;
    };

    await expect(
      authenticated(await signedAdminSessionFixture(secret, validPayload)),
    ).resolves.toBe(true);
    await expect(
      authenticated(await signedAdminSessionFixture(secret, validPayload, '')),
    ).resolves.toBe(false);
    for (const payload of [
      { ...validPayload, extra: true },
      { ...validPayload, nonce: 'A'.repeat(21) },
      { ...validPayload, exp: now + 5 * 60 },
    ]) {
      await expect(authenticated(await signedAdminSessionFixture(secret, payload))).resolves.toBe(
        false,
      );
    }
  });

  it('rejects oversized capability and admin bodies before parsing', async () => {
    const capability = await appWorker.fetch(
      new Request('https://musixquare.com/api/capability-token', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.90',
        },
        body: JSON.stringify({ scopes: ['remote-share'], padding: 'x'.repeat(8192) }),
      }),
      {
        MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
        MXQR_ALLOW_TRUSTED_ORIGIN_CAPABILITY_FALLBACK: 'true',
      },
    );
    const admin = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.91' }),
        body: JSON.stringify({ password: 'admin-password-strong', padding: 'x'.repeat(8192) }),
      }),
      {
        MXQR_ADMIN_PASSWORD: 'admin-password-strong',
        MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
        MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
      },
    );

    expect(capability.status).toBe(413);
    expect(await capability.json()).toEqual({ error: 'Request body too large' });
    expect(admin.status).toBe(413);
    expect(await admin.json()).toEqual({ error: 'Request body too large' });
  });

  it('returns a bounded response when a public JSON request body stalls', async () => {
    vi.useFakeTimers();
    const control = createAtomicRateControlBinding();
    let resolveAtomicRateLimit!: () => void;
    const atomicRateLimitCompleted = new Promise<void>((resolve) => {
      resolveAtomicRateLimit = resolve;
    });
    const serviceControl = {
      idFromName: (name: string) => control.binding.idFromName(name),
      get: (id: string) => {
        const stub = control.binding.get(id);
        return {
          fetch: async (request: Request) => {
            const response = await stub.fetch(request);
            if (control.rateFetchCount() === 1) resolveAtomicRateLimit();
            return response;
          },
        };
      },
    };

    let resolveBodyTimeout!: () => void;
    const bodyTimeoutArmed = new Promise<void>((resolve) => {
      resolveBodyTimeout = resolve;
    });
    const fakeSetTimeout = globalThis.setTimeout;
    const timeoutSpy = vi
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation((handler, timeout, ...args) => {
        const timer = fakeSetTimeout(handler, timeout, ...args);
        if (timeout === 10_000) resolveBodyTimeout();
        return timer;
      });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"password":"admin'));
      },
    });
    const pending = appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.93' }),
        body,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
      {
        MXQR_ADMIN_PASSWORD: 'admin-password-strong',
        MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
        MUSIXQUARE_SERVICE_CONTROL: serviceControl,
      },
    );

    try {
      // Admin login first derives its pseudonymous HMAC identity, then awaits
      // the production-shaped atomic limiter. Observe both that boundary and
      // the exact body-deadline registration instead of guessing how many
      // instrumented microtasks the chain will need.
      await atomicRateLimitCompleted;
      await bodyTimeoutArmed;
    } finally {
      timeoutSpy.mockRestore();
    }
    expect(control.rateFetchCount()).toBe(1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(10_001);
    const response = await pending;

    expect(response.status).toBe(408);
    expect(await response.json()).toEqual({ error: 'Request body timed out' });
  });

  it('bounds chunked realtime JSON even without a Content-Length header', async () => {
    const oversized = JSON.stringify({
      action: 'new-session',
      payload: { padding: 'x'.repeat(128 * 1024) },
    });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode(oversized);
        controller.enqueue(bytes.slice(0, 64 * 1024));
        controller.enqueue(bytes.slice(64 * 1024));
        controller.close();
      },
    });
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/cloudflare-realtime', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.92',
        },
        body,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
      {
        MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
        CLOUDFLARE_REALTIME_APP_ID: 'test-app',
        CLOUDFLARE_REALTIME_API_TOKEN: 'test-realtime-secret-at-least-32',
      },
    );

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'Request body too large' });
  });
});

describe('Cloudflare Realtime session ownership boundary', () => {
  const ip = '203.0.113.93';
  const control = createAtomicRateControlBinding();
  const env = {
    MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
    MXQR_TURNSTILE_DISABLED: 'true',
    MXQR_CAPABILITY_POW_DIFFICULTY: '8',
    CLOUDFLARE_REALTIME_APP_ID: 'test-app',
    CLOUDFLARE_REALTIME_API_TOKEN: 'test-realtime-secret-at-least-32',
    MUSIXQUARE_SERVICE_CONTROL: control.binding,
  };

  async function realtimeRequest(
    capabilityToken: string,
    body: Record<string, unknown>,
  ): Promise<Response> {
    return appWorker.fetch(
      new Request('https://musixquare.com/api/cloudflare-realtime', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
          'X-MXQR-Capability': capabilityToken,
        },
        body: JSON.stringify(body),
      }),
      env,
    );
  }

  it('fails closed before provider access when the Realtime signing secret is weak', async () => {
    const upstreamFetch = vi.fn();
    vi.stubGlobal('fetch', upstreamFetch);
    const weakSecretControl = createAtomicRateControlBinding();
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/cloudflare-realtime', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({ action: 'new-session' }),
      }),
      {
        MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
        CLOUDFLARE_REALTIME_APP_ID: 'test-app',
        CLOUDFLARE_REALTIME_API_TOKEN: 'weak',
        MUSIXQUARE_SERVICE_CONTROL: weakSecretControl.binding,
      },
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'REALTIME_SFU_UNAVAILABLE' });
    expect(upstreamFetch).not.toHaveBeenCalled();
  });

  it('keeps the same-IP room burst bounded per browser capability', async () => {
    let nextSession = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        nextSession += 1;
        return Response.json({ sessionId: `rate-session-${nextSession}` });
      }),
    );
    const mint = await mintWithProofOfWork(env, ['realtime'], ip);
    const capabilityToken = ((await mint.json()) as { token: string }).token;

    for (let index = 0; index < 4; index += 1) {
      expect((await realtimeRequest(capabilityToken, { action: 'new-session' })).status).toBe(200);
    }
    const blocked = await realtimeRequest(capabilityToken, { action: 'new-session' });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: 'Too Many Requests' });
  });

  it('bounds mutations per issued session without restoring the old 30-request IP ceiling', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/sessions/new')
          ? Response.json({ sessionId: 'mutation-rate-session' })
          : Response.json({}),
      ),
    );
    const mint = await mintWithProofOfWork(env, ['realtime'], ip);
    const capabilityToken = ((await mint.json()) as { token: string }).token;
    const created = await realtimeRequest(capabilityToken, { action: 'new-session' });
    const publication = (await created.json()) as {
      sessionId: string;
      sessionOwnerToken: string;
    };

    for (let index = 0; index < 8; index += 1) {
      expect(
        (
          await realtimeRequest(capabilityToken, {
            action: 'renegotiate',
            sessionId: publication.sessionId,
            sessionOwnerToken: publication.sessionOwnerToken,
            payload: {},
          })
        ).status,
      ).toBe(200);
    }
    const blocked = await realtimeRequest(capabilityToken, {
      action: 'renegotiate',
      sessionId: publication.sessionId,
      sessionOwnerToken: publication.sessionOwnerToken,
      payload: {},
    });
    expect(blocked.status).toBe(429);
  });

  it('does not let a generic PoW capability mutate a disclosed publication session', async () => {
    let nextSession = 0;
    const upstreamFetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/sessions/new')) {
        nextSession += 1;
        return Response.json({ sessionId: `session-${nextSession}` });
      }
      return Response.json({ tracks: [] });
    });
    vi.stubGlobal('fetch', upstreamFetch);

    const mint = await mintWithProofOfWork(env, ['realtime'], ip);
    const capabilityToken = ((await mint.json()) as { token: string }).token;
    expect(mint.status).toBe(200);

    const victimCreate = await realtimeRequest(capabilityToken, { action: 'new-session' });
    const victim = (await victimCreate.json()) as {
      sessionId: string;
      sessionOwnerToken: string;
    };
    expect(victimCreate.status).toBe(200);
    expect(victim.sessionOwnerToken).toMatch(/\./);

    for (const action of ['tracks-new', 'renegotiate', 'tracks-close']) {
      const attack = await realtimeRequest(capabilityToken, {
        action,
        sessionId: victim.sessionId,
        payload: {},
      });
      expect(attack.status).toBe(403);
      expect(await attack.json()).toEqual({ error: 'REALTIME_SESSION_CAPABILITY_REQUIRED' });
    }

    const attackerCreate = await realtimeRequest(capabilityToken, { action: 'new-session' });
    const attacker = (await attackerCreate.json()) as {
      sessionId: string;
      sessionOwnerToken: string;
    };
    const crossSessionAttack = await realtimeRequest(capabilityToken, {
      action: 'tracks-close',
      sessionId: victim.sessionId,
      sessionOwnerToken: attacker.sessionOwnerToken,
      payload: { tracks: [{ mid: '0' }], force: true },
    });
    expect(crossSessionAttack.status).toBe(403);

    const ownerClose = await realtimeRequest(capabilityToken, {
      action: 'tracks-close',
      sessionId: victim.sessionId,
      sessionOwnerToken: victim.sessionOwnerToken,
      payload: { tracks: [{ mid: '0' }], force: true },
    });
    expect(ownerClose.status).toBe(200);

    // Only the two session creations and the legitimate owner close reach
    // Cloudflare; all arbitrary-session mutations stop at our edge worker.
    expect(upstreamFetch).toHaveBeenCalledTimes(3);
    const ownerCloseUpstream = upstreamFetch.mock.calls[2];
    expect(JSON.parse(String(ownerCloseUpstream[1]?.body))).toEqual({
      tracks: [{ mid: '0' }],
      force: true,
    });
  });
});

describe('Cloudflare app worker YouTube search proxy', () => {
  it('decodes HTML entities in YouTube result metadata', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const upstreamUrl = new URL(String(input));
        expect(upstreamUrl.searchParams.has('key')).toBe(false);
        expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('test-key');
        return Response.json({
          items: [
            {
              id: { videoId: 'dQw4w9WgXcQ' },
              snippet: {
                title: 'Ain&#39;t &amp; &quot;Too Cool&quot; &lt;Live&gt; &rsquo;',
                channelTitle: 'LunchMoney &amp; Crew &constructor; &unknown;',
                publishedAt: '2026-01-01T00:00:00Z',
                thumbnails: {
                  medium: { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' },
                },
              },
            },
          ],
        });
      }),
    );

    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/youtube-search?q=aint', {
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': '203.0.113.31',
        },
      }),
      {
        MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
        YOUTUBE_API_KEY: 'test-key',
      },
    );
    const payload = (await response.json()) as {
      results?: Array<{ title?: string; channelTitle?: string }>;
    };

    expect(response.status).toBe(200);
    expect(payload.results?.[0]?.title).toBe('Ain\'t & "Too Cool" <Live> \u2019');
    expect(payload.results?.[0]?.channelTitle).toBe('LunchMoney & Crew &constructor; &unknown;');
  });

  function searchAs(address: string, query: string, extra: Record<string, unknown> = {}) {
    return appWorker.fetch(
      new Request(`https://musixquare.com/api/youtube-search?q=${encodeURIComponent(query)}`, {
        headers: { Origin: 'https://musixquare.com', 'CF-Connecting-IP': address },
      }),
      {
        MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
        YOUTUBE_API_KEY: 'test-key',
        MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
        ...extra,
      },
    );
  }

  it('asks YouTube once for the same search from several devices', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('caches', {
      default: {
        match: async (request: Request) => {
          const value = store.get(request.url);
          return value === undefined ? undefined : new Response(value);
        },
        put: async (request: Request, response: Response) => {
          expect(response.headers.get('cache-control')).toBe('public, max-age=600');
          store.set(request.url, await response.text());
        },
      },
    });
    const upstream = vi.fn(async () =>
      Response.json({ items: [{ id: { videoId: 'AAAAAAAAAAA' }, snippet: { title: 'Found' } }] }),
    );
    vi.stubGlobal('fetch', upstream);

    const first = await searchAs('203.0.113.51', 'City Pop');
    const second = await searchAs('203.0.113.52', 'city  pop');
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(second.status).toBe(200);
    const { results } = (await first.json()) as { results: unknown[] };
    expect(results).toHaveLength(1);
    expect(await second.json()).toEqual({ query: 'city  pop', results });

    // A setting that changes the answer asks again.
    await searchAs('203.0.113.52', 'city pop', { YOUTUBE_REGION_CODE: 'KR' });
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  describe('logs of a failed paid service', () => {
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      resetWorkerLogForTests();
      warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      warn.mockClear();
    });
    afterEach(() => {
      expect(JSON.stringify(warn.mock.calls)).not.toContain('private');
      warn.mockRestore();
    });

    it('names a spent shared allowance once a minute, without the search words', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          Response.json(
            { error: { errors: [{ reason: 'quotaExceeded', message: 'private project' }] } },
            { status: 403 },
          ),
        ),
      );
      expect((await searchAs('203.0.113.53', 'private words')).status).toBe(429);
      expect((await searchAs('203.0.113.54', 'private words too')).status).toBe(429);
      expect(warn.mock.calls).toEqual([
        [
          '[YouTube] Data API refused a request',
          { operation: 'search', status: 403, reason: 'quotaExceeded' },
        ],
      ]);
    });

    it('names a rejected key, a missing key and an unreachable YouTube', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(
            Response.json(
              {
                error: {
                  status: 'INVALID_ARGUMENT',
                  message: 'private key text',
                  errors: [{ reason: 'badRequest' }],
                  details: [{ reason: 'API_KEY_INVALID' }],
                },
              },
              { status: 400 },
            ),
          )
          .mockRejectedValueOnce(new TypeError('private address')),
      );
      await searchAs('203.0.113.55', 'song');
      await searchAs('203.0.113.55', 'song', { YOUTUBE_API_KEY: '' });
      await searchAs('203.0.113.55', 'song');
      expect(warn.mock.calls).toEqual([
        [
          '[YouTube] Data API refused a request',
          { operation: 'search', status: 400, reason: 'API_KEY_INVALID' },
        ],
        ['[YouTube] Data API request failed', { operation: 'search', reason: 'not_configured' }],
        ['[YouTube] Data API request failed', { operation: 'search', reason: 'TypeError' }],
      ]);
    });

    it.each([
      ['search', 'youtube-search?q=private', 'YOUTUBE_SEARCH_PROXY_FAILED'],
      [
        'playlist',
        'youtube-playlist-manifest?playlistId=PL-private-list',
        'YOUTUBE_PLAYLIST_RESOLUTION_PROXY_FAILED',
      ],
    ])('keeps the status of an unreadable %s answer', async (operation, path, error) => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(new Response('<html>private page</html>', { status: 502 }))
          .mockResolvedValueOnce(new Response('x'.repeat(3 * 1024 * 1024), { status: 503 })),
      );
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com/api/${path}`, {
            headers: { Origin: 'https://musixquare.com', 'CF-Connecting-IP': '203.0.113.59' },
          }),
          {
            MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
            YOUTUBE_API_KEY: 'test-key',
            MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
          },
        );
        expect(response.status).toBe(502);
        expect(await response.json()).toMatchObject({ error });
      }
      expect(warn.mock.calls).toEqual([
        ['[YouTube] Data API request failed', { operation, status: 502, reason: 'SyntaxError' }],
        [
          '[YouTube] Data API request failed',
          { operation, status: 503, reason: 'ResponseBodyTooLargeError' },
        ],
      ]);
    });

    it('names a refused playlist, but not one that is gone or private', async () => {
      const upstream = vi.fn();
      vi.stubGlobal('fetch', upstream);
      for (const [status, reason] of [
        [404, 'playlistNotFound'],
        [403, 'playlistItemsNotAccessible'],
        [403, 'accessNotConfigured'],
      ] as const) {
        upstream.mockResolvedValueOnce(
          Response.json({ error: { errors: [{ reason }] } }, { status }),
        );
        await appWorker.fetch(
          new Request(
            'https://musixquare.com/api/youtube-playlist-manifest?playlistId=PL-private-list',
            { headers: { Origin: 'https://musixquare.com', 'CF-Connecting-IP': '203.0.113.56' } },
          ),
          {
            MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
            YOUTUBE_API_KEY: 'test-key',
            MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
          },
        );
      }
      expect(warn.mock.calls).toEqual([
        [
          '[YouTube] Data API refused a request',
          { operation: 'playlist', status: 403, reason: 'accessNotConfigured' },
        ],
      ]);
    });

    const relay = (extra: Record<string, unknown> = {}) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/cloudflare-realtime', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.57',
          },
          body: JSON.stringify({ action: 'new-session', correlationId: 'private-room' }),
        }),
        {
          MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
          CLOUDFLARE_REALTIME_APP_ID: 'private-app',
          CLOUDFLARE_REALTIME_API_TOKEN: 'private-realtime-secret-at-least-32',
          MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
          ...extra,
        },
      );

    it('names why the system audio relay failed', async () => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(
            Response.json({ errorDescription: 'private detail' }, { status: 401 }),
          )
          .mockRejectedValueOnce(new Error('Network connection lost.')),
      );
      expect((await relay()).status).toBe(401);
      expect((await relay()).status).toBe(502);
      expect((await relay({ CLOUDFLARE_REALTIME_API_TOKEN: '' })).status).toBe(503);
      expect(warn.mock.calls).toEqual([
        ['[Realtime] Cloudflare relay refused a request', { action: 'new-session', status: 401 }],
        ['[Realtime] Cloudflare relay failed', { action: 'new-session', reason: 'network_lost' }],
        ['[Realtime] Cloudflare relay failed', { reason: 'not_configured' }],
      ]);
    });

    it('names why the connection relay failed', async () => {
      const turn = (extra: Record<string, unknown>) =>
        appWorker.fetch(
          new Request('https://musixquare.com/api/get-turn-config', {
            headers: { Origin: 'https://musixquare.com', 'CF-Connecting-IP': '203.0.113.58' },
          }),
          {
            MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
            MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
            ...extra,
          },
        );
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ error: 'private' }, { status: 403 })),
      );
      expect((await turn({})).status).toBe(503);
      const keys = { CLOUDFLARE_TURN_KEY_ID: 'private-id', CLOUDFLARE_TURN_API_TOKEN: 'private' };
      expect((await turn(keys)).status).toBe(503);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('<html>private</html>', { status: 502 })),
      );
      expect((await turn(keys)).status).toBe(503);
      expect(warn.mock.calls).toEqual([
        ['[TURN] Cloudflare config failed', { reason: 'not_configured' }],
        ['[TURN] Cloudflare config failed', { reason: 'CLOUDFLARE_TURN_HTTP_403' }],
        ['[TURN] Cloudflare config failed', { status: 502, reason: 'SyntaxError' }],
      ]);
    });

    it('tells that the rate limiter does not answer', async () => {
      const response = await relay({
        MUSIXQUARE_SERVICE_CONTROL: {
          idFromName: (name: string) => name,
          get: () => ({
            fetch: async (request: Request) =>
              new URL(request.url).pathname.endsWith('/status')
                ? maintenanceControlResponse({
                    enabled: false,
                    revision: 0,
                    updatedAt: null,
                    activatedAt: null,
                  })
                : Response.json({ error: 'RATE_CONTROL_UNAVAILABLE' }, { status: 503 }),
          }),
        },
      });
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ error: 'RATE_LIMIT_UNAVAILABLE' });
      expect(warn.mock.calls).toEqual([['[Rate limit] limiter unavailable', {}]]);
    });
  });
});

describe('Cloudflare app worker YouTube playlist entry route', () => {
  // Apps up to 8.10.9 resolved a playlist's first entry here. Every App at or
  // above the 787 build floor reads /api/youtube-playlist-manifest instead.
  it.each(['GET', 'OPTIONS'])(
    'no longer serves the first-entry route of Apps before 8.10.10 (%s)',
    async (method) => {
      const upstreamFetch = vi.fn(async () => Response.json({ items: [] }));
      vi.stubGlobal('fetch', upstreamFetch);
      const assets = vi.fn(
        async () =>
          new Response('not found', {
            status: 404,
            headers: { 'Content-Type': 'text/plain' },
          }),
      );

      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/youtube-playlist-entry?playlistId=PL_VALID_01', {
          method,
          headers: {
            Origin: 'https://musixquare.com',
            'CF-Connecting-IP': '203.0.113.81',
            ...(method === 'OPTIONS' ? { 'Access-Control-Request-Method': 'GET' } : {}),
          },
        }),
        {
          MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
          YOUTUBE_API_KEY: 'test-key',
          ASSETS: { fetch: assets },
        },
      );

      expect(response.status).toBe(404);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
      expect(upstreamFetch).not.toHaveBeenCalled();
      expect(assets).toHaveBeenCalledOnce();
    },
  );
});

describe('Cloudflare app worker YouTube playlist manifest proxy', () => {
  const manifestRequest = (playlistId = 'PL_MANIFEST_01', extraQuery = '') =>
    new Request(
      `https://musixquare.com/api/youtube-playlist-manifest?playlistId=${encodeURIComponent(playlistId)}${extraQuery}`,
      {
        headers: {
          Origin: 'https://musixquare.com',
          'CF-Connecting-IP': '203.0.113.91',
        },
      },
    );
  const env = {
    MXQR_ALLOW_UNGUARDED_PAID_APIS: 'true',
    YOUTUBE_API_KEY: 'test-key',
  };

  it('hard-limits barrier-concurrent paid requests with the atomic control object', async () => {
    // All consumes in this assertion must belong to one fixed rate window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const control = createAtomicRateControlBinding(11);
    const upstreamFetch = vi.fn(async () =>
      Response.json({
        pageInfo: { totalResults: 1 },
        items: [
          {
            contentDetails: { videoId: 'AAAAAAAAAAA' },
            snippet: { title: 'Atomic limit' },
            status: { privacyStatus: 'public' },
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', upstreamFetch);

    const responses = await Promise.all(
      Array.from({ length: 11 }, () =>
        appWorker.fetch(manifestRequest(), {
          ...env,
          MUSIXQUARE_SERVICE_CONTROL: control.binding,
        }),
      ),
    );

    expect(responses.filter((response) => response.status === 200)).toHaveLength(10);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(1);
    expect(upstreamFetch).toHaveBeenCalledTimes(10);
    expect(control.rateFetchCount()).toBe(11);
  });

  it('paginates the complete ordered playable manifest and preserves duplicate videos', async () => {
    const upstreamFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.searchParams.get('maxResults')).toBe('50');
      expect(url.searchParams.get('playlistId')).toBe('PL_MANIFEST_01');
      if (!url.searchParams.has('pageToken')) {
        return Response.json({
          pageInfo: { totalResults: 5 },
          nextPageToken: 'NEXT_PAGE',
          items: [
            {
              contentDetails: { videoId: 'AAAAAAAAAAA' },
              snippet: { title: 'First &amp; playable' },
              status: { privacyStatus: 'public' },
            },
            {
              contentDetails: { videoId: 'PRIVATE0001' },
              snippet: { title: 'Private video' },
              status: { privacyStatus: 'private' },
            },
            {
              contentDetails: { videoId: 'BBBBBBBBBBB' },
              snippet: { title: 'Second' },
              status: { privacyStatus: 'public' },
            },
          ],
        });
      }
      expect(url.searchParams.get('pageToken')).toBe('NEXT_PAGE');
      return Response.json({
        pageInfo: { totalResults: 5 },
        items: [
          {
            contentDetails: { videoId: 'CCCCCCCCCCC' },
            snippet: { title: 'Third' },
            status: { privacyStatus: 'public' },
          },
          {
            contentDetails: { videoId: 'CCCCCCCCCCC' },
            snippet: { title: 'Third again' },
            status: { privacyStatus: 'public' },
          },
        ],
      });
    });
    vi.stubGlobal('fetch', upstreamFetch);

    const response = await appWorker.fetch(manifestRequest(), env);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'CCCCCCCCCCC'],
      title: 'First & playable',
    });
    expect(upstreamFetch).toHaveBeenCalledTimes(2);
  });

  it('sends the title of every video to an app that asks for them', async () => {
    const item = (videoId: string, title: string, privacyStatus = 'public') => ({
      contentDetails: { videoId },
      snippet: { title },
      status: { privacyStatus },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          pageInfo: { totalResults: 3 },
          items: [
            item('AAAAAAAAAAA', 'How to write &amp;lt;b&amp;gt;'),
            item('PRIVATE0001', 'Private video', 'private'),
            item('BBBBBBBBBBB', 'B'.repeat(250)),
          ],
        }),
      ),
    );

    const response = await appWorker.fetch(manifestRequest('PL_MANIFEST_01', '&titles=1'), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      playlistId: 'PL_MANIFEST_01',
      videoId: 'AAAAAAAAAAA',
      videoIds: ['AAAAAAAAAAA', 'BBBBBBBBBBB'],
      title: 'How to write &lt;b&gt;',
      titles: ['How to write &lt;b&gt;', 'B'.repeat(200)],
    });

    const unknown = await appWorker.fetch(manifestRequest('PL_MANIFEST_01', '&titles=yes'), env);
    expect(unknown.status).toBe(400);
  });

  it('bounds an upstream manifest body that stalls after its headers', async () => {
    vi.useFakeTimers();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"pageInfo":{"totalResults":1}'));
      },
    });
    let markResponseStarted!: () => void;
    const responseStarted = new Promise<void>((resolve) => {
      markResponseStarted = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        markResponseStarted();
        return new Response(body, { headers: { 'content-type': 'application/json' } });
      }),
    );

    const pending = appWorker.fetch(manifestRequest(), env);
    await responseStarted;
    await vi.advanceTimersByTimeAsync(8_001);
    const response = await pending;

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'YOUTUBE_PLAYLIST_RESOLUTION_PROXY_FAILED' });
  });

  it('fails explicitly when the upstream manifest is too large or incomplete', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ pageInfo: { totalResults: 5_001 }, items: [] })),
    );
    const tooLarge = await appWorker.fetch(manifestRequest(), env);
    expect(tooLarge.status).toBe(413);
    expect(await tooLarge.json()).toEqual({ error: 'YOUTUBE_PLAYLIST_MANIFEST_TOO_LARGE' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          pageInfo: { totalResults: 2 },
          items: [
            {
              contentDetails: { videoId: 'AAAAAAAAAAA' },
              snippet: { title: 'Only returned item' },
              status: { privacyStatus: 'public' },
            },
          ],
        }),
      ),
    );
    const incomplete = await appWorker.fetch(manifestRequest(), env);
    expect(incomplete.status).toBe(502);
    expect(await incomplete.json()).toEqual({ error: 'YOUTUBE_PLAYLIST_MANIFEST_INCOMPLETE' });
  });

  it('counts the videos that arrive, not only the number that YouTube names', async () => {
    const answer = async (received: number) => {
      const items = Array.from({ length: received }, () => ({
        contentDetails: { videoId: 'AAAAAAAAAAA' },
        snippet: { title: 'Video' },
        status: { privacyStatus: 'public' },
      }));
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ pageInfo: { totalResults: 5_000 }, items })),
      );
      const response = await appWorker.fetch(manifestRequest(), env);
      return { status: response.status, body: (await response.json()) as Record<string, unknown> };
    };
    const full = await answer(5_000);
    expect(full.status).toBe(200);
    expect(full.body.videoIds).toHaveLength(5_000);
    expect(await answer(5_001)).toEqual({
      status: 413,
      body: { error: 'YOUTUBE_PLAYLIST_MANIFEST_TOO_LARGE' },
    });
  });

  it('fails closed on malformed pages and preserves upstream failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ pageInfo: {}, items: [] })),
    );
    const malformed = await appWorker.fetch(manifestRequest(), env);
    expect(malformed.status).toBe(502);
    expect(await malformed.json()).toEqual({ error: 'YOUTUBE_PLAYLIST_MANIFEST_INCOMPLETE' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: { errors: [{ reason: 'backendError' }] } }, { status: 500 }),
      ),
    );
    const upstreamError = await appWorker.fetch(manifestRequest(), env);
    expect(upstreamError.status).toBe(502);
    expect(await upstreamError.json()).toEqual({
      error: 'YOUTUBE_PLAYLIST_RESOLUTION_FAILED',
      upstreamStatus: 500,
      reason: 'backendError',
    });
  });
});

describe('Cloudflare app worker admin routes without a login', () => {
  const room = '/api/admin/pro-rooms/000001';
  const campaigns = '/api/admin/pro-grants/campaigns';
  const translations = '/api/admin/translations';
  const protectedPaths = [
    '/admin/maintenance-preview',
    '/api/admin/announcement',
    '/api/admin/app-build-floor',
    '/api/admin/articles',
    '/api/admin/articles/visibility',
    '/api/admin/metrics',
    '/api/admin/service-status',
    '/api/admin/service-status/history',
    '/api/admin/status-note',
    '/api/admin/pro-rooms',
    room,
    `${room}/activation-claim`,
    `${room}/api-keys`,
    `${room}/api-keys/AAAAAAAAAAAAAAAA`,
    `${room}/label`,
    `${room}/legacy-owner-detach`,
    `${room}/owner-recovery-claim`,
    `${room}/owner-transfer-claim`,
    `${room}/state`,
    campaigns,
    `${campaigns}/test-event/revoke`,
    `${campaigns}/test-event/status`,
    `${campaigns}/test-event/vouchers`,
    translations,
    `${translations}/export`,
    `${translations}/10000000-0000-4000-8000-000000000001/review`,
  ];
  // The login page and its own calls have to answer before a login.
  const openPaths = [
    '/admin',
    '/admin/',
    '/api/admin/login',
    '/api/admin/logout',
    '/api/admin/session',
  ];

  it.each(protectedPaths)('refuses every method of %s before it touches any data', async (path) => {
    const touched: string[] = [];
    const untouchable = (name: string) =>
      new Proxy(
        {},
        {
          get: (_target, key) => () => {
            touched.push(`${name}.${String(key)}`);
            throw new Error('A request without a login reached the data');
          },
        },
      );
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'admin-session-secret-at-least-32-characters',
      MUSIXQUARE_ADMIN_DB: untouchable('MUSIXQUARE_ADMIN_DB'),
      MUSIXQUARE_AUTH_DB: untouchable('MUSIXQUARE_AUTH_DB'),
      PRO_ROOM_ADMIN_ROOMS: untouchable('PRO_ROOM_ADMIN_ROOMS'),
      DEVELOPER_API_DB: untouchable('DEVELOPER_API_DB'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        touched.push('fetch');
        throw new Error('A request without a login reached the network');
      }),
    );
    const refused: string[] = [];
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com${path}`, {
          method,
          headers: adminMutationHeaders(),
          ...(method === 'GET' || method === 'HEAD' ? {} : { body: '{}' }),
        }),
        env,
      );
      // A method that the route does not have needs no login check.
      expect([401, 405], method).toContain(response.status);
      if (response.status === 401) refused.push(method);
    }
    expect(refused).not.toEqual([]);
    expect(touched).toEqual([]);
  });

  it('knows every admin address of the Worker', async () => {
    const source = await readFile(
      new URL('../../../cloudflare/app-worker.ts', import.meta.url),
      'utf8',
    );
    const known = [...protectedPaths, ...openPaths];
    const literals = [...source.matchAll(/'(\/(?:api\/)?admin(?:\/[^']*)?)'/g)].map(
      ([, address]) => address,
    );
    const patterns = [...source.matchAll(/\/(\^\\\/(?:api\\\/)?admin\\\/.*\$)\/;/g)].map(
      ([, pattern]) => pattern,
    );
    expect(literals.length).toBeGreaterThan(15);
    expect(patterns.length).toBeGreaterThan(7);
    expect(
      literals.filter(
        (address) =>
          !known.includes(address) &&
          !(address.endsWith('/') && known.some((path) => path.startsWith(address))),
      ),
    ).toEqual([]);
    expect(
      patterns.filter((pattern) => !known.some((path) => new RegExp(pattern).test(path))),
    ).toEqual([]);
  });
});

describe('Cloudflare app worker admin dashboard', () => {
  function createMetricsDb(rows: Array<{ bucket_minute: number; event: string; count: number }>) {
    return {
      prepare: vi.fn(() => ({
        bind: vi.fn((sinceMinute: number) => ({
          all: vi.fn(async () => ({
            results: rows.filter((row) => row.bucket_minute >= sinceMinute),
          })),
        })),
      })),
    };
  }

  function createKvStore() {
    const store = new Map<string, string>();
    return {
      get: vi.fn(async (key: string) => store.get(key) || null),
      put: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
    };
  }

  function createSoroRss() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Visible Article</title>
      <link>https://musixquare.com/blog?post=visible-article</link>
      <description>Visible description</description>
      <pubDate>Thu, 18 Jun 2026 12:00:00 GMT</pubDate>
      <content:encoded><![CDATA[<p>Visible body</p>]]></content:encoded>
    </item>
    <item>
      <title>Hidden Article</title>
      <link>https://musixquare.com/blog?post=hidden-article</link>
      <description>Hidden description</description>
      <pubDate>Wed, 17 Jun 2026 12:00:00 GMT</pubDate>
      <content:encoded><![CDATA[<p>Hidden body</p>]]></content:encoded>
    </item>
  </channel>
</rss>`;
  }

  function createSoroRssWithImage() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Fast Article</title>
      <link>https://musixquare.com/blog?post=fast-article</link>
      <description>Fast description</description>
      <pubDate>Thu, 18 Jun 2026 12:00:00 GMT</pubDate>
      <enclosure url="https://app.trysoro.com/images/fast-article.webp" type="image/webp" />
      <content:encoded><![CDATA[<p>Fast body</p>]]></content:encoded>
    </item>
  </channel>
</rss>`;
  }

  function createSoroRssWithScriptBoundaryCharacters() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title><![CDATA[Boundary </script><script src="https://app.trysoro.com/pwn.js"></script> <tag> & \u2028 \u2029]]></title>
      <link>https://musixquare.com/blog?post=boundary-article</link>
      <description><![CDATA[Description </script> <tag> & \u2028 \u2029]]></description>
      <pubDate>Thu, 18 Jun 2026 12:00:00 GMT</pubDate>
      <content:encoded><![CDATA[<p>Boundary body</p>]]></content:encoded>
    </item>
  </channel>
</rss>`;
  }

  function createSoroRssWithUnsafeArticleHtml() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Sanitized Article</title>
      <link>https://musixquare.com/blog?post=sanitized-article</link>
      <description>Sanitized description</description>
      <pubDate>Thu, 18 Jun 2026 12:00:00 GMT</pubDate>
      <content:encoded><![CDATA[
        <h2>Safe heading</h2>
        <p onclick="alert(1)" style="display:none">Safe body</p>
        <script>alert('rss')</script>
        <a href="javascript:alert(1)">Unsafe link</a>
        <a href="https://example.com/read?a=1&amp;b=2" target="_blank">Safe link</a>
      ]]></content:encoded>
    </item>
  </channel>
</rss>`;
  }

  it.each(['/admin', '/admin/'])(
    'uses the dedicated Admin sharing image for the login and dashboard shell at %s',
    async (path) => {
      const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), {});
      const html = await response.text();

      expect(response.status).toBe(200);
      expect(html).toContain('data-login-panel');
      expect(html).toContain('data-admin-tab="operations"');
      expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
      expect(html).toContain('<meta property="og:url" content="https://musixquare.com/admin">');
      expect(html).toContain(
        '<meta property="og:image" content="https://musixquare.com/og-admin.png">',
      );
      expect(html).toContain(
        '<meta name="twitter:image" content="https://musixquare.com/og-admin.png">',
      );
      expect(html).toContain('<meta property="og:image:alt" content="MUSIXQUARE Admin">');
      expect(html).toContain('<meta name="twitter:image:alt" content="MUSIXQUARE Admin">');
      expect(html).not.toContain('/og-image.png');
    },
  );

  it('serves the admin its font sheets and Han order marker during maintenance, and no retired font route', async () => {
    const enabledAt = Date.now() - 30_000;
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(
            async () =>
              new Response(null, {
                headers: {
                  [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
                  [SERVICE_CONTROL_STATUS_ENABLED_HEADER]: '1',
                  [SERVICE_CONTROL_STATUS_REVISION_HEADER]: '1',
                  [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: String(enabledAt),
                  [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: String(enabledAt),
                },
              }),
          ),
        })),
      },
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response('@font-face{}', {
              headers: { 'Content-Type': 'text/css; charset=utf-8' },
            }),
        ),
      },
    };
    await expect(readServiceMaintenance(env)).resolves.toMatchObject({ enabled: true });

    for (const path of ['/web-fonts/first.css', '/web-fonts/stacks.css', '/web-fonts/rest.css']) {
      const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), env);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('Content-Type'), path).toMatch(/^text\/css/u);
    }
    const marker = await appWorker.fetch(new Request('https://musixquare.com/han-order.js'), env);
    expect(marker.status).toBe(200);
    for (const path of [
      '/designsystem/fonts/PretendardVariable.woff2',
      '/web-fonts/first.css/',
      '/web-fonts/other.css',
      '/han-order.js/',
    ]) {
      const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), env);
      expect(response.status, path).toBe(503);
    }
    expect(env.ASSETS.fetch).toHaveBeenCalledTimes(4);
  });

  it('serves only the exact Admin and Maintenance sharing images for read requests during maintenance', async () => {
    const enabledAt = Date.now() - 30_000;
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(
            async () =>
              new Response(null, {
                headers: {
                  [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
                  [SERVICE_CONTROL_STATUS_ENABLED_HEADER]: '1',
                  [SERVICE_CONTROL_STATUS_REVISION_HEADER]: '1',
                  [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: String(enabledAt),
                  [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: String(enabledAt),
                },
              }),
          ),
        })),
      },
      ASSETS: {
        fetch: vi.fn(async () => new Response('png', { headers: { 'Content-Type': 'image/png' } })),
      },
    };
    await expect(readServiceMaintenance(env)).resolves.toMatchObject({
      enabled: true,
      revision: 1,
    });

    for (const path of ['/og-admin.png', '/og-maintenance.png']) {
      for (const method of ['GET', 'HEAD']) {
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com${path}`, { method }),
          env,
        );
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toBe('image/png');
      }
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com${path}`, { method }),
          env,
        );
        expect(response.status).toBe(503);
      }
    }
    for (const path of [
      '/og-blog.png',
      '/og-image.png',
      '/og-admin.png/',
      '/og-maintenance.png/',
    ]) {
      const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), env);
      expect(response.status).toBe(503);
    }
    expect(env.ASSETS.fetch).toHaveBeenCalledTimes(4);
  });

  it('does not treat the legacy unsalted SHA-256 fallback as an admin credential', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD_SHA256: 'sha256:legacy-digest',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
    };

    const page = await appWorker.fetch(new Request('https://musixquare.com/admin'), env);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('data-admin-configured="false"');

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.80' }),
        body: JSON.stringify({ password: 'legacy-password' }),
      }),
      env,
    );
    expect(login.status).toBe(503);
    expect(await login.json()).toEqual({ error: 'ADMIN_NOT_CONFIGURED' });
  });

  it('rejects same-site and cross-site admin mutations without the exact JSON CSRF envelope', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
    };
    const cases = [
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: { Origin: 'https://pro.musixquare.com', 'Content-Type': 'text/plain' },
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: {
          Origin: 'https://pro.musixquare.com',
          'Content-Type': 'application/json',
          'X-MXQR-Admin-CSRF': '1',
        },
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: { Origin: 'https://musixquare.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
    ];

    const responses = await Promise.all(cases.map((request) => appWorker.fetch(request, env)));
    expect(responses.map((response) => response.status)).toEqual([415, 403, 403]);
    await expect(responses[0].json()).resolves.toEqual({ error: 'ADMIN_JSON_REQUIRED' });
    await expect(responses[1].json()).resolves.toEqual({ error: 'ADMIN_CSRF_REJECTED' });
    await expect(responses[2].json()).resolves.toEqual({ error: 'ADMIN_CSRF_REJECTED' });
  });

  it('atomically bounds concurrent admin login failures by pseudonymous client identity', async () => {
    // All consumes in this assertion must belong to one fixed rate window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const control = createAtomicRateControlBinding(20);
    const ip = '203.0.113.201';
    const adminSessionSecret = 'test-admin-session-secret-at-least-32';
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: adminSessionSecret,
      MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: control.binding,
    };
    const login = () =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/admin/login', {
          method: 'POST',
          headers: adminMutationHeaders({ 'CF-Connecting-IP': ip }),
          body: JSON.stringify({ password: 'wrong-admin-password' }),
        }),
        env,
      );

    const responses = await Promise.all(Array.from({ length: 20 }, login));
    const statuses = responses.map((response) => response.status);

    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(10);
    expect(control.rateFetchCount()).toBe(20);
    const rateObjectNames = control
      .objectNames()
      .filter((name) => name.startsWith('musixquare-abuse-rate-v1:app-admin-login:'));
    const rateKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(adminSessionSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const expectedIdentity = Buffer.from(
      await crypto.subtle.sign(
        'HMAC',
        rateKey,
        new TextEncoder().encode(`admin-login-rate:ipv4:${ip}`),
      ),
    ).toString('base64url');
    expect(rateObjectNames).toEqual([
      `musixquare-abuse-rate-v1:app-admin-login:${expectedIdentity}`,
    ]);

    const unauthorized = responses.find((response) => response.status === 401);
    const limited = responses.find((response) => response.status === 429);
    await expect(unauthorized?.json()).resolves.toEqual({ error: 'INVALID_PASSWORD' });
    await expect(limited?.json()).resolves.toEqual({ error: 'Too Many Requests' });
    expect(Number(limited?.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
  });

  it('counts admin login attempts of one IPv6 /64 together', async () => {
    // All consumes in this assertion must belong to one fixed rate window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
    };
    const login = async (ip: string) =>
      (
        await appWorker.fetch(
          new Request('https://musixquare.com/api/admin/login', {
            method: 'POST',
            headers: adminMutationHeaders({ 'CF-Connecting-IP': ip }),
            body: JSON.stringify({ password: 'wrong-admin-password' }),
          }),
          env,
        )
      ).status;

    for (let host = 1; host <= 10; host += 1) {
      expect(await login(`2001:db8:1:2::${host.toString(16)}`)).toBe(401);
    }
    expect(await login('2001:db8:1:2:ffff::1')).toBe(429);
    expect(await login('2001:db8:1:3::1')).toBe(401);
  });

  it('fails admin login closed when the atomic rate limiter is unavailable', async () => {
    const control = {
      idFromName: vi.fn((name: string) => name),
      get: vi.fn(() => ({
        fetch: vi.fn(async (request: Request) => {
          if (new URL(request.url).pathname === '/internal/service-maintenance/v1/status') {
            return maintenanceControlResponse({
              enabled: false,
              revision: 0,
              updatedAt: null,
              activatedAt: null,
            });
          }
          return Response.json({ error: 'RATE_CONTROL_UNAVAILABLE' }, { status: 503 });
        }),
      })),
    };
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.202' }),
        body: JSON.stringify({ password: 'wrong-admin-password' }),
      }),
      {
        MXQR_ADMIN_PASSWORD: 'admin-password-strong',
        MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
        MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
        MUSIXQUARE_SERVICE_CONTROL: control,
      },
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: 'RATE_LIMIT_UNAVAILABLE' });
  });

  it('sets an HttpOnly admin session cookie and serves current D1-backed metrics', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    const nowMinute = Math.floor(Date.now() / 60000);
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: createMetricsDb([
        { bucket_minute: nowMinute - 31 * 24 * 60, event: 'guest_joined', count: 99 },
        { bucket_minute: nowMinute - 29 * 24 * 60, event: 'guest_joined', count: 4 },
        { bucket_minute: nowMinute - 5, event: 'room_opened', count: 3 },
        { bucket_minute: nowMinute - 5, event: 'host_legacy_url_auth', count: 2 },
        // Retired with the assertion-free Remote Share path (2026-10-26).
        { bucket_minute: nowMinute - 5, event: 'remote_share_upload_assertion_legacy', count: 1 },
        { bucket_minute: nowMinute - 4, event: 'guest_joined', count: 7 },
        { bucket_minute: nowMinute - 3, event: 'guest_auth_failed', count: 1 },
        { bucket_minute: nowMinute - 3, event: 'guest_host_unavailable', count: 9 },
        { bucket_minute: nowMinute - 3, event: 'guest_host_unavailable_reclaim_grace', count: 3 },
        {
          bucket_minute: nowMinute - 3,
          event: 'guest_host_unavailable_host_auth_pending',
          count: 2,
        },
        { bucket_minute: nowMinute - 3, event: 'guest_host_unavailable_no_active_host', count: 4 },
        { bucket_minute: nowMinute - 3, event: 'standard_room_expired', count: 1 },
        { bucket_minute: nowMinute - 2, event: 'guest_room_full', count: 2 },
        { bucket_minute: nowMinute - 2, event: 'guest_reconnect_denied', count: 5 },
        { bucket_minute: nowMinute - 2, event: 'guest_reconnect_state_invalid', count: 8 },
        { bucket_minute: nowMinute - 2, event: 'pro_member_joined', count: 12 },
        { bucket_minute: nowMinute - 2, event: 'pro_room_full', count: 1 },
        { bucket_minute: nowMinute - 2, event: 'guest_pending_capacity', count: 6 },
        { bucket_minute: nowMinute - 2, event: 'guest_identity_capacity', count: 7 },
        { bucket_minute: nowMinute - 1, event: 'ws_message_oversized', count: 3 },
        { bucket_minute: nowMinute - 1, event: 'app_update_required', count: 2 },
        { bucket_minute: nowMinute, event: 'ws_message_rate_limited', count: 4 },
      ]),
    };

    const unauthenticated = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/metrics'),
      env,
    );
    expect(unauthenticated.status).toBe(401);

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.81' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie') || '';

    expect(login.status).toBe(200);
    expect(cookie).toContain('__Host-mxqr_admin=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Secure');

    const metrics = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/metrics', {
        headers: { Cookie: cookie.split(';')[0] },
      }),
      env,
    );
    const payload = (await metrics.json()) as {
      cards?: Array<{ key: string; value: number }>;
      events?: Array<{ key: string; label: string }>;
      summary?: {
        last24?: Record<string, number>;
        daily?: Array<{ events: Record<string, number> }>;
        daily30?: Array<{ events: Record<string, number> }>;
      };
    };

    expect(metrics.status).toBe(200);
    expect(payload.summary?.last24?.room_opened).toBe(3);
    expect(payload.summary?.last24?.host_legacy_url_auth).toBeUndefined();
    expect(payload.summary?.last24?.remote_share_upload_assertion_legacy).toBeUndefined();
    expect(payload.events?.map((event) => event.key)).not.toContain(
      'remote_share_upload_assertion_legacy',
    );
    expect(payload.events?.map((event) => event.key)).toEqual(
      expect.arrayContaining([
        'remote_share_upload_assertion_verified',
        'remote_share_upload_assertion_rejected',
      ]),
    );
    expect(payload.summary?.last24?.guest_joined).toBe(7);
    expect(payload.summary?.last24).toMatchObject({
      guest_host_unavailable: 9,
      guest_host_unavailable_reclaim_grace: 3,
      guest_host_unavailable_host_auth_pending: 2,
      guest_host_unavailable_no_active_host: 4,
      standard_room_expired: 1,
    });
    expect(payload.summary?.last24?.guest_room_full).toBe(2);
    expect(payload.summary?.last24?.guest_reconnect_denied).toBe(5);
    expect(payload.summary?.last24?.guest_reconnect_state_invalid).toBe(8);
    expect(payload.summary?.last24?.pro_member_joined).toBe(12);
    expect(payload.summary?.last24?.pro_room_full).toBe(1);
    expect(payload.summary?.last24?.guest_pending_capacity).toBe(6);
    expect(payload.summary?.last24?.guest_identity_capacity).toBe(7);
    expect(payload.summary?.last24?.ws_message_oversized).toBe(3);
    expect(payload.summary?.last24?.ws_message_rate_limited).toBe(4);
    // Signaling refusals below the App build floor (forced update).
    expect(payload.summary?.last24?.app_update_required).toBe(2);
    expect(payload.events).toContainEqual({
      key: 'app_update_required',
      label: 'App update required refusals',
    });
    expect(payload.summary?.daily).toHaveLength(7);
    expect(payload.summary?.daily30).toHaveLength(30);
    expect(payload.summary?.daily30?.[0]?.events.guest_joined).toBe(4);
    expect(
      payload.summary?.daily30?.reduce((sum, bucket) => sum + bucket.events.guest_joined, 0),
    ).toBe(11);
    // Every event the two metric writers name is in the inventory and the
    // operations document, and nothing else is.
    const source = (file: string) =>
      readFile(new URL(`../../../cloudflare/${file}`, import.meta.url), 'utf8');
    const writers = `${await source('signaling-worker.ts')}${await source('remote-share-worker.ts')}`;
    const listed = payload.events!.map((event) => event.key);
    expect(listed.filter((key) => !writers.includes(`'${key}'`))).toEqual([]);
    const written = [
      ...writers.matchAll(/\brecordMetric\(([^;]*)\);/gu),
      ...writers.matchAll(/\b[A-Z_]+_METRIC = ([^;]*);/gu),
    ].flatMap(
      (call) => call[1]!.match(/(?<=')(?:app|guest|host|pro|standard|ws)_[a-z_]+(?=')/gu) ?? [],
    );
    expect(new Set(written).size).toBeGreaterThan(30);
    expect(written.filter((name) => !listed.includes(name))).toEqual([]);
    const documented = (await source('admin-dashboard-ops.md'))
      .split('\nEvents:\n')[1]!
      .split('\nMetric writes ')[0]!;
    expect([...documented.matchAll(/^\| `([a-z_]+)`/gmu)].map((row) => row[1]).sort()).toEqual(
      [...listed].sort(),
    );
    expect(payload.cards?.find((card) => card.key === 'guest_per_room')?.value).toBe(2.33);
  });

  it('serves active-account status and permanent cumulative room and guest-join history', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-28T12:00:00.000Z'));
    const nowMs = Date.now();
    const nowMinute = Math.floor(nowMs / 60_000);
    const adminDatabase = new sqlite.DatabaseSync(':memory:');
    const authDatabase = new sqlite.DatabaseSync(':memory:');
    centralEntitlementDatabases.add(adminDatabase);
    centralEntitlementDatabases.add(authDatabase);
    adminDatabase.exec(adminMetricsSchema);
    authDatabase.exec(authSchema);
    const increment = adminDatabase.prepare(
      `INSERT INTO mxqr_metric_buckets (bucket_minute, event, count)
       VALUES (?, ?, ?)
       ON CONFLICT(bucket_minute, event)
       DO UPDATE SET count = mxqr_metric_buckets.count + excluded.count`,
    );
    increment.run(nowMinute - 2 * 24 * 60, 'room_opened', 3);
    increment.run(nowMinute - 2 * 24 * 60, 'guest_joined', 5);
    increment.run(nowMinute, 'room_opened', 2);
    increment.run(nowMinute, 'guest_joined', 7);

    const insertAccount = authDatabase.prepare(
      `INSERT INTO mxqr_accounts
        (account_id, google_subject_hash, nickname, profile_complete, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const activeWithSession = 'acct_aaaaaaaaaaaaaaaaaaaaaa';
    const inactive = 'acct_bbbbbbbbbbbbbbbbbbbbbb';
    const recentNoNickname = 'acct_cccccccccccccccccccccc';
    const disabled = 'acct_dddddddddddddddddddddd';
    insertAccount.run(
      activeWithSession,
      'a'.repeat(43),
      'Alpha',
      1,
      'active',
      nowMs - 60 * 86_400_000,
      nowMs - 40 * 86_400_000,
    );
    insertAccount.run(
      inactive,
      'b'.repeat(43),
      'Beta',
      1,
      'active',
      nowMs - 60 * 86_400_000,
      nowMs - 40 * 86_400_000,
    );
    insertAccount.run(
      recentNoNickname,
      'c'.repeat(43),
      null,
      0,
      'active',
      nowMs - 5 * 86_400_000,
      nowMs - 5 * 86_400_000,
    );
    insertAccount.run(
      disabled,
      'd'.repeat(43),
      'Disabled',
      1,
      'disabled',
      nowMs - 60 * 86_400_000,
      nowMs - 40 * 86_400_000,
    );
    authDatabase
      .prepare(
        `INSERT INTO mxqr_account_sessions
          (session_hash, account_id, created_at, last_seen_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        's'.repeat(43),
        activeWithSession,
        nowMs - 20 * 86_400_000,
        nowMs - 86_400_000,
        nowMs + 10 * 86_400_000,
      );

    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: {
        prepare: (sql: string) => new CentralEntitlementStatement(adminDatabase.prepare(sql)),
      },
      MUSIXQUARE_AUTH_DB: {
        prepare: (sql: string) => new CentralEntitlementStatement(authDatabase.prepare(sql)),
      },
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.82' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/metrics', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    const payload = (await response.json()) as {
      accounts: {
        totalAccounts: number;
        nicknameCompleteAccounts: number;
        inactiveAccounts: number;
        inactiveDays: number;
      };
      lifetime: {
        startedAt: string | null;
        totals: { roomsOpened: number; guestJoins: number };
        points: Array<{ start: string; roomsOpened: number; guestJoins: number }>;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.accounts).toEqual({
      totalAccounts: 3,
      nicknameCompleteAccounts: 2,
      inactiveAccounts: 1,
      inactiveDays: 30,
    });
    expect(payload.lifetime.totals).toEqual({ roomsOpened: 5, guestJoins: 12 });
    expect(payload.lifetime.points).toHaveLength(3);
    expect(payload.lifetime.startedAt).toBe(payload.lifetime.points[0]?.start);
    expect(payload.lifetime.points[0]).toMatchObject({ roomsOpened: 3, guestJoins: 5 });
    expect(payload.lifetime.points[1]).toMatchObject({ roomsOpened: 3, guestJoins: 5 });
    expect(payload.lifetime.points.at(-1)).toMatchObject({ roomsOpened: 5, guestJoins: 12 });

    adminDatabase.exec('DELETE FROM mxqr_lifetime_metric_days');
    const uncounted = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/metrics', { headers: { Cookie: cookie } }),
      env,
    );
    expect(await uncounted.json()).toMatchObject({ lifetime: { startedAt: null } });
  });

  it('lets admins hide Soro articles without mutating the RSS backup', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(createSoroRss(), {
            headers: { 'Content-Type': 'application/rss+xml' },
          }),
      ),
    );
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response(
              '<html><head><title>Blog · MUSIXQUARE</title></head><body id="top" class="editorial-page editorial-blog"><div id="soro-blog"></div></body></html>',
              {
                headers: { 'Content-Type': 'text/html' },
              },
            ),
        ),
      },
    };

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.82' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';

    const articles = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/articles', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    const before = (await articles.json()) as {
      articles?: Array<{ slug: string; hidden: boolean }>;
    };

    expect(articles.status).toBe(200);
    expect(before.articles?.map((article) => article.slug)).toEqual([
      'visible-article',
      'hidden-article',
    ]);

    const hide = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/articles/visibility', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({ slug: 'hidden-article', hidden: true }),
      }),
      env,
    );

    expect(hide.status).toBe(200);
    const hidePayload = (await hide.json()) as { hidden?: boolean };
    expect(hidePayload.hidden).toBe(true);

    const blog = await appWorker.fetch(new Request('https://musixquare.com/blog'), env);
    const blogHtml = await blog.text();
    const hiddenArticle = await appWorker.fetch(
      new Request('https://musixquare.com/blog/hidden-article'),
      env,
    );
    const visibleArticle = await appWorker.fetch(
      new Request('https://musixquare.com/blog/visible-article'),
      env,
    );
    const visibleArticleHtml = await visibleArticle.text();
    const backupXml = await env.SORO_RSS_BACKUP.get('soro-rss-latest-good.xml');

    expect(blog.status).toBe(200);
    expect(blog.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
    expect(blog.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(blog.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(blog.headers.get('Pragma')).toBe('no-cache');
    expect(blog.headers.get('Expires')).toBe('0');
    expect(blog.headers.get('ETag')).toBeNull();
    expect(blogHtml).toContain('Visible Article');
    expect(blogHtml).not.toContain('Hidden Article');
    expect(hiddenArticle.status).toBe(404);
    expect(visibleArticle.status).toBe(200);
    expect(visibleArticleHtml).toContain('<title>Visible Article · MUSIXQUARE</title>');
    const legacyLink = await appWorker.fetch(
      new Request('https://musixquare.com/blog?utm=mail&post=visible-article'),
      env,
    );
    expect(legacyLink.status).toBe(301);
    expect(legacyLink.headers.get('Location')).toBe(
      'https://musixquare.com/blog/visible-article?utm=mail',
    );
    expect(visibleArticleHtml).toContain(
      '<body id="top" class="editorial-page editorial-blog" data-soro-source="backup" data-soro-view="article">',
    );
    expect(visibleArticleHtml).not.toContain('lp-try__dot');
    expect(backupXml).toContain('Hidden Article');
  });

  it('preserves concurrent per-article visibility and explicit legacy unhides in D1', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      ASSETS: {
        fetch: async () =>
          new Response('<html><head></head><body><div id="soro-blog"></div></body></html>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      },
    };
    await env.SORO_RSS_BACKUP.put('soro-rss-latest-good.xml', createSoroRss());
    await env.SORO_RSS_BACKUP.put('soro-hidden-slugs.json', JSON.stringify(['hidden-article']));
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders(),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';
    const mutate = (slug: string, hidden: boolean) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/admin/articles/visibility', {
          method: 'POST',
          headers: adminMutationHeaders({ Cookie: cookie }),
          body: JSON.stringify({ slug, hidden }),
        }),
        env,
      );
    const responses = await Promise.all([
      mutate('visible-article', true),
      mutate('hidden-article', false),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(await env.SORO_RSS_BACKUP.get('soro-hidden-slugs.json')).toBe('["hidden-article"]');
    expect(
      (
        await env.MUSIXQUARE_ADMIN_DB.prepare(
          'SELECT slug, hidden FROM mxqr_soro_article_visibility ORDER BY slug',
        ).all()
      ).results,
    ).toEqual([
      { slug: 'hidden-article', hidden: 0 },
      { slug: 'visible-article', hidden: 1 },
    ]);
    const blog = await appWorker.fetch(new Request('https://musixquare.com/blog'), env);
    const html = await blog.text();
    expect(html).toContain('Hidden Article');
    expect(html).not.toContain('Visible Article');
    expect(
      (await appWorker.fetch(new Request('https://musixquare.com/blog/visible-article'), env))
        .status,
    ).toBe(404);
    expect(
      (await appWorker.fetch(new Request('https://musixquare.com/blog/hidden-article'), env))
        .status,
    ).toBe(200);
  });

  it.each(['unavailable', 'missing-table'])(
    'fails closed for Soro visibility when D1 is %s',
    async (failure) => {
      const database = new sqlite.DatabaseSync(':memory:');
      centralEntitlementDatabases.add(database);
      const env = {
        SORO_RSS_BACKUP: createKvStore(),
        MUSIXQUARE_ADMIN_DB: {
          prepare: (sql: string) => {
            if (failure === 'unavailable') throw new Error('D1 unavailable');
            return new CentralEntitlementStatement(database.prepare(sql));
          },
        },
        ASSETS: {
          fetch: async () =>
            new Response('<html><body><div id="soro-blog"></div></body></html>', {
              headers: { 'Content-Type': 'text/html' },
            }),
        },
      };
      await env.SORO_RSS_BACKUP.put('soro-rss-latest-good.xml', createSoroRss());
      for (const pathname of [
        '/blog',
        '/blog/visible-article',
        '/visible-article',
        '/blog?post=visible-article',
      ]) {
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com${pathname}`),
          env,
        );
        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({ error: 'SORO_VISIBILITY_UNAVAILABLE' });
        expect(response.headers.get('Cache-Control')).toContain('no-store');
      }
    },
  );

  it('serves the public blog from RSS backup without blocking on live RSS or image R2 checks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>(() => {
            /* keep the background live refresh pending */
          }),
      ),
    );
    const env = {
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      SORO_IMAGE_BUCKET: {
        head: vi.fn(async () => {
          throw new Error('hot path must not head image objects');
        }),
        get: vi.fn(),
      },
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response('<html><head></head><body><div id="soro-blog"></div></body></html>', {
              headers: { 'Content-Type': 'text/html' },
            }),
        ),
      },
    };
    await env.SORO_RSS_BACKUP.put('soro-rss-latest-good.xml', createSoroRssWithImage());

    const waitUntil = vi.fn();
    const response = await appWorker.fetch(new Request('https://musixquare.com/blog'), env, {
      waitUntil,
    } as any);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('X-Soro-Index-Source')).toBe('backup');
    expect(response.headers.get('X-Soro-Backup-Status')).toBe('cached');
    expect(response.headers.get('X-Soro-Image-Status')).toBe('mapped:1');
    expect(html).toContain('Fast Article');
    expect(html).toMatch(/\/soro-images\/featured\/fast-article\.[A-Za-z0-9_-]{43}\.webp/);
    expect(env.SORO_IMAGE_BUCKET.head).not.toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });

  it('publishes a feed that names a character that does not exist', async () => {
    const feed = createSoroRssWithImage().replace(
      '<title>Fast Article</title>',
      '<title>Fast &#99999999; &#x1F3B5; Article</title>',
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(feed, { headers: { 'Content-Type': 'application/rss+xml' } })),
    );
    const env = {
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      ASSETS: {
        fetch: async () =>
          new Response('<html><head></head><body><div id="soro-blog"></div></body></html>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      },
    };

    const response = await appWorker.fetch(new Request('https://musixquare.com/blog'), env);

    expect(response.headers.get('X-Soro-Index-Source')).toBe('live');
    expect(await response.text()).toContain('Fast &amp;#99999999; \u{1F3B5} Article');
  });

  it('never asks the blog feed about the name of a public page', async () => {
    const feedFetch = vi.fn(async () => new Response(createSoroRss()));
    vi.stubGlobal('fetch', feedFetch);
    const env = {
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) },
    };
    const visit = (pathname: string) =>
      appWorker.fetch(new Request(`https://musixquare.com${pathname}`), env);

    for (const name of [
      ...['about', 'privacy', 'terms', 'faq', 'translate', 'history', 'designsystem'],
      ...['landing', 'changelog', 'roadmap', 'index', 'robots', 'sitemap', 'status'],
    ]) {
      await visit(`/${name}`);
      await visit(`/${name}/`);
      expect(feedFetch, name).not.toHaveBeenCalled();
    }
    // An article's old address without /blog does ask.
    expect((await visit('/visible-article')).headers.get('Location')).toBe(
      'https://musixquare.com/blog/visible-article',
    );
    expect(feedFetch).toHaveBeenCalled();
  });

  it.each(['blog shell', 'standalone fallback'])(
    'uses the common Blog sharing image while preserving article imagery in the %s',
    async (renderer) => {
      const shell = await readFile(
        new URL('../../../public/blog/index.html', import.meta.url),
        'utf8',
      );
      const fallback = renderer === 'standalone fallback';
      const env = {
        MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
        SORO_RSS_BACKUP: createKvStore(),
        ASSETS: {
          fetch: vi.fn(
            async () =>
              new Response(fallback ? '' : shell, {
                headers: { 'Content-Type': fallback ? 'application/octet-stream' : 'text/html' },
              }),
          ),
        },
      };
      await env.SORO_RSS_BACKUP.put('soro-rss-latest-good.xml', createSoroRssWithImage());

      const response = await appWorker.fetch(
        new Request('https://musixquare.com/blog/fast-article'),
        env,
      );
      const html = await response.text();
      const imageVersion = createHash('sha256')
        .update('https://app.trysoro.com/images/fast-article.webp')
        .digest('base64url');
      const articleImage = `https://musixquare.com/soro-images/featured/fast-article.${imageVersion}.webp`;

      expect(response.status).toBe(200);
      expect(html).toContain('<meta property="og:title" content="Fast Article">');
      expect(html).toContain('<meta property="og:description" content="Fast description">');
      expect(html).toContain('<meta name="twitter:title" content="Fast Article">');
      expect(html).toContain('<meta name="twitter:description" content="Fast description">');
      expect(html).toContain(
        '<meta property="og:image" content="https://musixquare.com/og-blog.png">',
      );
      expect(html).toContain(
        '<meta name="twitter:image" content="https://musixquare.com/og-blog.png">',
      );
      expect(html).toContain('<meta property="og:image:alt" content="MUSIXQUARE Blog">');
      expect(html).toContain('<meta name="twitter:image:alt" content="MUSIXQUARE Blog">');
      expect(html.match(/<meta property="og:image"/g)).toHaveLength(1);
      expect(html.match(/<meta name="twitter:image"/g)).toHaveLength(1);
      expect(html).toContain(
        `<img class="soro-${fallback ? 'article' : 'blog-article'}-image" src="${articleImage}"`,
      );
      expect(html).toContain('<p>Fast body</p>');
      const serialized = html.match(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
      )?.[1];
      expect(JSON.parse(serialized || '')).toMatchObject({
        '@type': 'BlogPosting',
        headline: 'Fast Article',
        image: articleImage,
      });

      if (!fallback) {
        const index = await appWorker.fetch(new Request('https://musixquare.com/blog'), env);
        expect(await index.text()).toContain(
          `<img class="soro-blog-card-image" src="${articleImage}"`,
        );
      }
      // The article links the shared font sheets like every public page,
      // and its own styles declare no face and set no stack.
      expect(publicFontLinkProblems(html, { rest: 'body' })).toEqual([]);
      for (const style of inlineStyles(html)) expect(publicFontCssProblems(style)).toEqual([]);
      expect(html).not.toMatch(/pretendard/iu);
    },
  );

  it('sanitizes untrusted RSS article HTML before inserting it into the blog shell', async () => {
    // The waitUntil context queues a live RSS refresh; keep it off the network.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const env = {
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response('<html><head></head><body><div id="soro-blog"></div></body></html>', {
              headers: { 'Content-Type': 'text/html' },
            }),
        ),
      },
    };
    await env.SORO_RSS_BACKUP.put('soro-rss-latest-good.xml', createSoroRssWithUnsafeArticleHtml());

    const response = await appWorker.fetch(
      new Request('https://musixquare.com/blog/sanitized-article'),
      env,
      { waitUntil: vi.fn() } as any,
    );
    const html = await response.text();
    const articleContent =
      html.match(/<div class="soro-blog-article-content">([\s\S]*?)<\/div>/)?.[1] || '';

    expect(response.status).toBe(200);
    expect(articleContent).toContain('<h2>Safe heading</h2>');
    expect(articleContent).toContain('<p>Safe body</p>');
    expect(articleContent).toContain('<a>Unsafe link</a>');
    expect(articleContent).toContain(
      '<a href="https://example.com/read?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">Safe link</a>',
    );
    expect(articleContent).not.toMatch(/<(?:script|style|iframe|object|svg|math)\b/i);
    expect(articleContent).not.toMatch(/\bon[a-z]+\s*=|\sstyle\s*=|javascript:/i);
  });

  it.each([
    { renderer: 'blog index', path: '/blog', fallback: false },
    { renderer: 'article shell', path: '/blog/literal-article', fallback: false },
    { renderer: 'article fallback', path: '/blog/literal-article', fallback: true },
  ])('preserves replacement-like RSS text in the $renderer', async ({ path, fallback }) => {
    const title = "Use $$ $& $` $' <tag>";
    const description = "Price $$5; match $&; prefix $`; suffix $'.";
    const shell =
      '<html><head><title>Original title</title><meta name="description" content="Original description"></head><body><div id="soro-blog"></div><footer>Unique footer</footer></body></html>';
    const env = {
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response(fallback ? '' : shell, {
              headers: { 'Content-Type': fallback ? 'application/octet-stream' : 'text/html' },
            }),
        ),
      },
    };
    await env.SORO_RSS_BACKUP.put(
      'soro-rss-latest-good.xml',
      `<rss><channel><item>
      <title><![CDATA[${title}]]></title>
      <description><![CDATA[${description}]]></description>
      <link>https://musixquare.com/blog/literal-article</link>
      <pubDate>Fri, 04 Sep 2026 12:00:00 GMT</pubDate>
      <content:encoded><![CDATA[<p>${description}</p>]]></content:encoded>
    </item></channel></rss>`,
    );
    const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), env);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html.match(/<html\b/g)).toHaveLength(1);
    expect(html.match(/<body\b/g)).toHaveLength(1);
    expect(html).toContain("Use $$ $&amp; $` $' &lt;tag&gt;");
    expect(html).toContain("Price $$5; match $&amp;; prefix $`; suffix $'.");
    if (!fallback) expect(html.match(/Unique footer/g)).toHaveLength(1);
    if (path !== '/blog') {
      expect(html).toContain(`<p>${description}</p>`);
      const serialized = html.match(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
      )?.[1];
      expect(JSON.parse(serialized || '')).toMatchObject({ headline: title, description });
      expect(html).toContain(`<title>Use $$ $&amp; $\` $' &lt;tag&gt; · MUSIXQUARE</title>`);
    }
  });

  it.each([
    {
      renderer: 'blog shell template',
      contentType: 'text/html',
      shell: '<html><head></head><body><div id="soro-blog"></div></body></html>',
    },
    {
      renderer: 'standalone fallback',
      contentType: 'application/octet-stream',
      shell: '',
    },
  ])(
    'escapes JSON-LD script boundaries in the $renderer renderer',
    async ({ contentType, shell }) => {
      const env = {
        MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
        SORO_RSS_BACKUP: createKvStore(),
        ASSETS: {
          fetch: vi.fn(
            async () =>
              new Response(shell, {
                headers: { 'Content-Type': contentType },
              }),
          ),
        },
      };
      await env.SORO_RSS_BACKUP.put(
        'soro-rss-latest-good.xml',
        createSoroRssWithScriptBoundaryCharacters(),
      );

      const response = await appWorker.fetch(
        new Request('https://musixquare.com/blog/boundary-article'),
        env,
      );
      const html = await response.text();
      const jsonLdMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);

      expect(response.status).toBe(200);
      const cspDirectives = (response.headers.get('Content-Security-Policy') || '')
        .split(';')
        .map((directive) => directive.trim());
      expect(cspDirectives.find((directive) => directive.startsWith('script-src'))).not.toContain(
        'trysoro.com',
      );
      expect(cspDirectives.find((directive) => directive.startsWith('frame-src'))).not.toContain(
        'trysoro.com',
      );
      expect(jsonLdMatch).not.toBeNull();
      const serializedJsonLd = jsonLdMatch?.[1] || '';
      expect(serializedJsonLd).not.toMatch(/[<>&\u2028\u2029]/u);
      expect(serializedJsonLd).toContain('\\u003c/script\\u003e');
      expect(serializedJsonLd).toContain('\\u003ctag\\u003e');
      expect(serializedJsonLd).toContain('\\u0026');
      expect(serializedJsonLd).toContain('\\u2028');
      expect(serializedJsonLd).toContain('\\u2029');
      expect(JSON.parse(serializedJsonLd)).toMatchObject({
        headline:
          'Boundary </script><script src="https://app.trysoro.com/pwn.js"></script> <tag> & \u2028 \u2029',
        description: 'Description </script> <tag> & \u2028 \u2029',
      });
    },
  );

  it.each([false, true])(
    'renders an RSS article with an invalid date (fallback: %s)',
    async (fallback) => {
      const env = {
        MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
        SORO_RSS_BACKUP: createKvStore(),
        ASSETS: {
          fetch: vi.fn(
            async () =>
              new Response(
                fallback ? '' : '<html><head></head><body><div id="soro-blog"></div></body></html>',
                {
                  headers: { 'Content-Type': fallback ? 'application/octet-stream' : 'text/html' },
                },
              ),
          ),
        },
      };
      await env.SORO_RSS_BACKUP.put(
        'soro-rss-latest-good.xml',
        createSoroRss().replace(
          /<pubDate>[^<]*<\/pubDate>/g,
          '<pubDate>date unavailable</pubDate>',
        ),
      );
      const index = await appWorker.fetch(new Request('https://musixquare.com/blog'), env);
      expect(index.status).toBe(200);
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/blog/visible-article'),
        env,
      );
      const html = await response.text();
      expect(response.status).toBe(200);
      expect(html).toContain('Visible Article');
      expect(html).toContain('<p>Visible body</p>');
      expect(html).not.toContain('<time');
      if (fallback) {
        const footer = html.match(/<footer>[\s\S]*?<\/footer>/)?.[0];
        expect(footer).toContain('<a href="/sitemap">Sitemap</a>');
        // The same Status link as the static blog index footer, right after Sitemap.
        expect(footer).toMatch(
          /<a href="\/sitemap">Sitemap<\/a>\s*<a href="\/status">Status<\/a>\s*<a href="\/translate">/u,
        );
        expect(footer?.match(/href="\/status"/gu)).toHaveLength(1);
        expect(footer).not.toContain('>App</a>');
      }
      const serialized = html.match(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
      )?.[1];
      expect(JSON.parse(serialized || '')).not.toHaveProperty('datePublished');
    },
  );

  it('lets admins publish a session announcement for active clients', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      MUSIXQUARE_SERVICE_CONTROL: createAnnouncementControlBinding(),
    };

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.82' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';

    const pastExpiry = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({
          enabled: true,
          message: 'Maintenance starts in five minutes.',
          expiresAt: '2026-06-18T11:59:00.000Z',
          expectedRevision: 0,
          requestId: '123e4567-e89b-42d3-a456-426614174020',
        }),
      }),
      env,
    );

    expect(pastExpiry.status).toBe(400);
    expect(await pastExpiry.json()).toEqual({ error: 'EXPIRES_AT_IN_PAST' });

    const save = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({
          enabled: true,
          message: 'Maintenance starts in five minutes.',
          expiresAt: '2026-06-18T13:00:00.000Z',
          expectedRevision: 0,
          requestId: '123e4567-e89b-42d3-a456-426614174021',
        }),
      }),
      env,
    );
    const saved = (await save.json()) as {
      revision?: number;
      announcement?: { id?: string; enabled?: boolean; message?: string };
      active?: boolean;
      history?: Array<{ id?: string; action?: string; enabled?: boolean; message?: string }>;
    };

    expect(save.status).toBe(200);
    expect(saved).toMatchObject({ revision: 1 });
    expect(saved.announcement?.enabled).toBe(true);
    expect(saved.active).toBe(true);
    expect(saved.announcement?.message).toBe('Maintenance starts in five minutes.');
    expect(saved.announcement?.id).toMatch(/^[A-Za-z0-9._:-]+$/);
    expect(saved.history?.[0]).toMatchObject({
      action: 'published',
      enabled: true,
      message: 'Maintenance starts in five minutes.',
    });

    const adminRead = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    const adminPayload = (await adminRead.json()) as {
      active?: boolean;
      history?: Array<{ action?: string; enabled?: boolean; message?: string }>;
    };
    expect(adminPayload.active).toBe(true);
    expect(adminPayload).toMatchObject({ revision: 1 });
    expect(adminPayload.history?.[0]).toMatchObject({
      action: 'published',
      enabled: true,
      message: 'Maintenance starts in five minutes.',
    });

    const current = await appWorker.fetch(
      new Request('https://musixquare.com/api/announcement/current'),
      env,
    );
    const payload = (await current.json()) as {
      enabled?: boolean;
      id?: string;
      message?: string;
    };

    expect(current.status).toBe(200);
    expect(current.headers.get('Cache-Control')).toBe('public, max-age=30');
    expect(payload).toEqual({
      enabled: true,
      id: saved.announcement?.id,
      message: 'Maintenance starts in five minutes.',
      postedAt: '2026-06-18T12:00:00.000Z',
      expiresAt: '2026-06-18T13:00:00.000Z',
      revision: 1,
    });

    vi.setSystemTime(new Date('2026-06-18T13:00:01.000Z'));
    const expired = await appWorker.fetch(
      new Request('https://musixquare.com/api/announcement/current'),
      env,
    );

    expect(await expired.json()).toEqual({ enabled: false, revision: 1 });

    const replayAfterExpiry = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({
          enabled: true,
          message: 'Maintenance starts in five minutes.',
          expiresAt: '2026-06-18T13:00:00.000Z',
          expectedRevision: 0,
          requestId: '123e4567-e89b-42d3-a456-426614174021',
        }),
      }),
      env,
    );
    expect(replayAfterExpiry.status).toBe(200);
    await expect(replayAfterExpiry.json()).resolves.toMatchObject({
      revision: 1,
      announcement: { id: saved.announcement?.id },
      history: [{ id: saved.history?.[0]?.id }],
    });

    const clear = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({
          enabled: false,
          message: '',
          expiresAt: null,
          expectedRevision: 1,
          requestId: '123e4567-e89b-42d3-a456-426614174022',
        }),
      }),
      env,
    );
    const cleared = (await clear.json()) as {
      history?: Array<{ action?: string; enabled?: boolean; message?: string }>;
    };
    expect(cleared.history?.[0]).toMatchObject({
      action: 'cleared',
      enabled: false,
      message: '',
    });
    expect(cleared.history?.[1]).toMatchObject({
      action: 'published',
      enabled: true,
      message: 'Maintenance starts in five minutes.',
    });
    vi.useRealTimers();
  });

  it('refuses the three-field body of admin tabs before 8.3.20 and preserves a DO-side expiry rejection', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    let crossExpiryBoundary = false;
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
      SORO_RSS_BACKUP: createKvStore(),
      MUSIXQUARE_SERVICE_CONTROL: createAnnouncementControlBinding((request) => {
        if (
          crossExpiryBoundary &&
          new URL(request.url).pathname === '/internal/admin-announcement/v1/state'
        ) {
          vi.setSystemTime(Date.now() + 2);
        }
      }),
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.84' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';

    // Admin tabs before 8.3.20 posted message, enabled and expiresAt only.
    // Every admin page since sends expectedRevision and requestId as well.
    for (const expiresAt of [null, new Date(Date.now() + 60_000).toISOString()]) {
      const legacy = await appWorker.fetch(
        new Request('https://musixquare.com/api/admin/announcement', {
          method: 'POST',
          headers: adminMutationHeaders({ Cookie: cookie }),
          body: JSON.stringify({
            enabled: true,
            message: 'Saved by an admin tab before 8.3.20',
            expiresAt,
          }),
        }),
        env,
      );
      expect(legacy.status).toBe(400);
      await expect(legacy.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    }
    const unchanged = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(unchanged.status).toBe(200);
    await expect(unchanged.json()).resolves.toMatchObject({ revision: 0, history: [] });

    const expiresAt = new Date(Date.now() + 1).toISOString();
    crossExpiryBoundary = true;
    const expiredInsideControl = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({
          enabled: true,
          message: 'Too late at the serialization point',
          expiresAt,
          expectedRevision: 0,
          requestId: '123e4567-e89b-42d3-a456-426614174026',
        }),
      }),
      env,
    );
    expect(expiredInsideControl.status).toBe(400);
    await expect(expiredInsideControl.json()).resolves.toEqual({
      error: 'EXPIRES_AT_IN_PAST',
    });
  });

  it('replays an announcement retry whose truncation exposes trailing whitespace', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: createAnnouncementControlBinding(),
    };
    const now = Math.floor(Date.now() / 1000);
    const token = await signedAdminSessionFixture(env.MXQR_ADMIN_SESSION_SECRET, {
      v: 1,
      iat: now,
      exp: now + 12 * 60 * 60,
      nonce: 'abcdefghijklmnopqrstuv',
    });
    const message = `${'a'.repeat(279)} b`;
    let savedId = '';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/admin/announcement', {
          method: 'POST',
          headers: adminMutationHeaders({ Cookie: `__Host-mxqr_admin=${token}` }),
          body: JSON.stringify({
            enabled: true,
            message,
            expiresAt: null,
            expectedRevision: 0,
            requestId: '123e4567-e89b-42d3-a456-426614174027',
          }),
        }),
        env,
      );
      expect(response.status).toBe(200);
      const payload = (await response.json()) as {
        revision: number;
        announcement: { id: string; message: string };
        history: Array<{ id: string; message: string }>;
      };
      savedId ||= payload.announcement.id;
      expect(payload.revision).toBe(1);
      expect(payload.announcement).toMatchObject({ id: savedId, message: 'a'.repeat(279) });
      expect(payload.history).toHaveLength(1);
      expect(payload.history[0]).toMatchObject({ id: savedId, message: 'a'.repeat(279) });
    }
  });

  it('replays an announcement write once and lets one of two concurrent writes win', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: createAnnouncementControlBinding(),
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.83' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';

    const saved = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({
          enabled: true,
          message: 'New canonical value',
          expiresAt: null,
          expectedRevision: 0,
          requestId: '123e4567-e89b-42d3-a456-426614174023',
        }),
      }),
      env,
    );
    expect(saved.status).toBe(200);
    const savedPayload = (await saved.json()) as Record<string, unknown>;
    expect(savedPayload).toMatchObject({
      revision: 1,
      announcement: { message: 'New canonical value' },
      history: [{ message: 'New canonical value', action: 'published' }],
    });

    const replay = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: cookie }),
        body: JSON.stringify({
          enabled: true,
          message: 'New canonical value',
          expiresAt: null,
          expectedRevision: 0,
          requestId: '123e4567-e89b-42d3-a456-426614174023',
        }),
      }),
      env,
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      revision: 1,
      announcement: savedPayload.announcement,
      history: savedPayload.history,
    });

    const requests = [
      ['Concurrent first', '123e4567-e89b-42d3-a456-426614174024'],
      ['Concurrent second', '123e4567-e89b-42d3-a456-426614174025'],
    ].map(([message, requestId]) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/admin/announcement', {
          method: 'POST',
          headers: adminMutationHeaders({ Cookie: cookie }),
          body: JSON.stringify({
            enabled: true,
            message,
            expiresAt: null,
            expectedRevision: 1,
            requestId,
          }),
        }),
        env,
      ),
    );
    const raced = await Promise.all(requests);
    expect(raced.map((response) => response.status).sort()).toEqual([200, 409]);
    const conflict = raced.find((response) => response.status === 409);
    await expect(conflict?.json()).resolves.toMatchObject({
      error: 'ADMIN_ANNOUNCEMENT_CONFLICT',
      revision: 2,
      announcement: { message: expect.stringMatching(/^Concurrent (first|second)$/) },
      history: [
        { message: expect.stringMatching(/^Concurrent (first|second)$/) },
        { message: 'New canonical value' },
      ],
    });
  });

  it('validates announcement dates and permits disabling expired notices', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: createAnnouncementControlBinding(),
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.87' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';
    const mutate = (enabled: boolean, expiresAt: unknown, revision: number) =>
      appWorker.fetch(
        new Request('https://musixquare.com/api/admin/announcement', {
          method: 'POST',
          headers: adminMutationHeaders({ Cookie: cookie }),
          body: JSON.stringify({
            message: 'Notice with an exact expiry',
            enabled,
            expiresAt,
            expectedRevision: revision,
            requestId: crypto.randomUUID(),
          }),
        }),
        env,
      );
    for (const invalid of [
      '2031-02-29T12:00:00Z',
      '2032-02-30T12:00:00.123+09:00',
      '2031-04-31T12:00Z',
    ]) {
      const response = await mutate(true, invalid, 0);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'INVALID_EXPIRES_AT' });
    }
    const expiresAt = '2032-02-29T12:00:01.234+09:00';
    const saved = await mutate(true, expiresAt, 0);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      revision: 1,
      announcement: { expiresAt: '2032-02-29T03:00:01.234Z', enabled: true },
    });
    // Refresh the session after advancing beyond the original expiry.
    vi.setSystemTime(new Date('2032-02-29T03:00:02Z'));
    const renewedLogin = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.87' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const renewedCookie = renewedLogin.headers.get('Set-Cookie')?.split(';')[0] || '';
    const disabled = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        method: 'POST',
        headers: adminMutationHeaders({ Cookie: renewedCookie }),
        body: JSON.stringify({
          message: 'Notice with an exact expiry',
          enabled: false,
          expiresAt,
          expectedRevision: 1,
          requestId: crypto.randomUUID(),
        }),
      }),
      env,
    );
    expect(disabled.status).toBe(200);
    expect(await disabled.json()).toMatchObject({
      revision: 2,
      active: false,
      announcement: { enabled: false, expiresAt: '2032-02-29T03:00:01.234Z' },
    });
    const current = await appWorker.fetch(
      new Request('https://musixquare.com/api/announcement/current'),
      env,
    );
    expect(current.status).toBe(200);
    expect(await current.json()).toEqual({ enabled: false, revision: 2 });
  });

  it('exposes canonical revisions across separate caches without publishing disabled notice content', async () => {
    vi.useFakeTimers();
    const now = Date.UTC(2030, 0, 1);
    vi.setSystemTime(now);
    const binding = createAnnouncementControlBinding();
    const envA = { MUSIXQUARE_SERVICE_CONTROL: binding };
    // Distinct namespace identities model two isolate-local caches reading the
    // same underlying objects. A mutation only invalidates its caller's cache.
    const envB = { MUSIXQUARE_SERVICE_CONTROL: { ...binding } };
    const read = async (env: typeof envA) => {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/announcement/current'),
        env,
      );
      expect(response.status).toBe(200);
      return response.json();
    };
    expect(await read(envB)).toEqual({ enabled: false, revision: 0 });
    const input = {
      message: 'New notice',
      enabled: true,
      expiresAt: null,
      expectedRevision: 0,
      requestId: 'announcement-cache-publish',
    };
    expect(await updateAdminAnnouncementControl(envA, input)).toMatchObject({ status: 'ok' });
    expect(await read(envA)).toMatchObject({ enabled: true, revision: 1, message: 'New notice' });
    expect(await read(envB)).toEqual({ enabled: false, revision: 0 });
    vi.setSystemTime(now + 31_000);
    expect(await read(envB)).toMatchObject({ enabled: true, revision: 1, message: 'New notice' });
    expect(
      await updateAdminAnnouncementControl(envA, {
        ...input,
        enabled: false,
        expectedRevision: 1,
        requestId: 'announcement-cache-disable',
      }),
    ).toMatchObject({ status: 'ok' });
    expect(await read(envA)).toEqual({ enabled: false, revision: 2 });
  });

  it('publishes when an announcement was posted, also after only its expiry changed', async () => {
    vi.useFakeTimers();
    const now = Date.UTC(2030, 0, 1, 8);
    const hour = 3_600_000;
    vi.setSystemTime(now);
    const env = { MUSIXQUARE_SERVICE_CONTROL: createAnnouncementControlBinding() };
    const readPostedAt = async () => {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/announcement/current'),
        env,
      );
      return ((await response.json()) as { postedAt?: string }).postedAt;
    };
    let revision = 0;
    const save = async (message: string, enabled: boolean, expiresAt: string | null) => {
      expect(
        await updateAdminAnnouncementControl(env, {
          message,
          enabled,
          expiresAt,
          expectedRevision: revision,
          requestId: `announcement-posted-at-${revision}`,
        }),
      ).toMatchObject({ status: 'ok' });
      revision += 1;
    };
    const at = (time: number) => new Date(time).toISOString();

    await save('Maintenance in thirty minutes', true, null);
    expect(await readPostedAt()).toBe(at(now));
    vi.setSystemTime(now + hour);
    await save('Maintenance in thirty minutes', true, at(now + 2 * hour));
    expect(await readPostedAt()).toBe(at(now));

    // Another text, and the same text put up again, are posted anew.
    vi.setSystemTime(now + 3 * hour);
    await save('Maintenance in thirty minutes', true, null);
    expect(await readPostedAt()).toBe(at(now + 3 * hour));
    vi.setSystemTime(now + 4 * hour);
    await save('Maintenance in thirty minutes', false, null);
    expect(await readPostedAt()).toBeUndefined();
    vi.setSystemTime(now + 5 * hour);
    await save('Maintenance in thirty minutes', true, null);
    expect(await readPostedAt()).toBe(at(now + 5 * hour));
    vi.setSystemTime(now + 6 * hour);
    await save('Maintenance is over', true, null);
    expect(await readPostedAt()).toBe(at(now + 6 * hour));
  });

  it('returns an uncacheable unavailable response during a healthy announcement mutation', async () => {
    let releaseMutation!: () => void;
    const pendingMutation = new Promise<void>((resolve) => {
      releaseMutation = resolve;
    });
    let mutationCount = 0;
    const env = {
      MUSIXQUARE_SERVICE_CONTROL: createAnnouncementControlBinding(async (request) => {
        if (new URL(request.url).pathname.endsWith('/admin-announcement/v1/state')) {
          mutationCount += 1;
          if (mutationCount === 2) await pendingMutation;
        }
      }),
    };
    const input = {
      message: 'Current notice',
      enabled: true,
      expiresAt: null,
      expectedRevision: 0,
      requestId: 'announcement-current-before-mutation',
    };
    expect(await updateAdminAnnouncementControl(env, input)).toMatchObject({ status: 'ok' });
    const mutation = updateAdminAnnouncementControl(env, {
      ...input,
      message: 'Next notice',
      expectedRevision: 1,
      requestId: 'announcement-pending-mutation',
    });
    try {
      await vi.waitFor(() => expect(mutationCount).toBe(2));
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/announcement/current'),
        env,
      );
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0');
      expect(await response.json()).toEqual({ error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE' });
    } finally {
      releaseMutation();
      await mutation;
    }
    const current = await appWorker.fetch(
      new Request('https://musixquare.com/api/announcement/current'),
      env,
    );
    expect(current.status).toBe(200);
    expect(await current.json()).toMatchObject({ enabled: true, message: 'Next notice' });
  });

  it('answers unavailable when the announcement control does not answer', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            if (new URL(request.url).pathname === '/internal/service-maintenance/v1/status') {
              return maintenanceControlResponse({
                enabled: false,
                revision: 0,
                updatedAt: null,
                activatedAt: null,
              });
            }
            throw new Error('announcement control offline');
          }),
        })),
      },
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.84' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      { ...env, MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding },
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';
    const admin = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(admin.status).toBe(503);
    await expect(admin.json()).resolves.toEqual({
      error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE',
    });

    const current = await appWorker.fetch(
      new Request('https://musixquare.com/api/announcement/current'),
      env,
    );
    expect(current.status).toBe(503);
    expect(current.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    await expect(current.json()).resolves.toEqual({
      error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE',
    });
  });

  it('rejects a control revision-zero sentinel with a latent expiry', async () => {
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            const pathname = new URL(request.url).pathname;
            if (pathname === '/internal/service-maintenance/v1/status') {
              return maintenanceControlResponse({
                enabled: false,
                revision: 0,
                updatedAt: null,
                activatedAt: null,
              });
            }
            return Response.json({
              announcementState: {
                revision: 0,
                announcement: {
                  id: '',
                  message: '',
                  enabled: false,
                  expiresAt: '2026-08-09T00:00:00.000Z',
                  updatedAt: '',
                },
                history: [],
              },
            });
          }),
        })),
      },
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.85' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      { ...env, MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding },
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';

    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        headers: { Cookie: cookie },
      }),
      env,
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE',
    });
  });

  it('rejects a control history entry whose action contradicts its canonical content', async () => {
    const updatedAt = '2026-08-08T00:00:00.000Z';
    const current = {
      id: 'canonical-current',
      message: 'Current notice',
      enabled: true,
      expiresAt: null,
      updatedAt,
    };
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            const pathname = new URL(request.url).pathname;
            if (pathname === '/internal/service-maintenance/v1/status') {
              return maintenanceControlResponse({
                enabled: false,
                revision: 0,
                updatedAt: null,
                activatedAt: null,
              });
            }
            return Response.json({
              announcementState: {
                revision: 2,
                announcement: current,
                history: [
                  { ...current, action: 'published' },
                  {
                    id: 'canonical-older',
                    message: '',
                    enabled: false,
                    expiresAt: null,
                    updatedAt: '2026-08-07T00:00:00.000Z',
                    action: 'published',
                  },
                ],
              },
            });
          }),
        })),
      },
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.86' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      { ...env, MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding },
    );
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0] || '';

    const admin = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/announcement', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(admin.status).toBe(503);
    await expect(admin.json()).resolves.toEqual({
      error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE',
    });

    const publicResponse = await appWorker.fetch(
      new Request('https://musixquare.com/api/announcement/current'),
      env,
    );
    expect(publicResponse.status).toBe(503);
    expect(publicResponse.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    await expect(publicResponse.json()).resolves.toEqual({
      error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE',
    });
  });

  it('registers PRO rooms and issues claims through the cross-script Durable Object binding', async () => {
    type RegistryRow = {
      room_code: string;
      label: string;
      status: string;
      suspension_reason?: string | null;
      activation_state: string;
      room_generation: number;
      created_at: number;
      updated_at: number;
    };
    const rows = new Map<string, RegistryRow>();
    let failAudit = false;
    let activationClaim = 'v1.payload.secret-claim';
    let failOwnerStatusProjection = false;
    const audits: Array<{
      actorId: string;
      action: string;
      result: string;
      roomCode: string;
      roomGeneration: number;
      createdAt: number;
    }> = [];
    const db = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/INSERT OR IGNORE INTO mxqr_pro_room_registry/i.test(sql)) {
            const [roomCode, label, timestamp, limit] = values as [string, string, number, number?];
            if (rows.has(roomCode)) return { meta: { changes: 0 } };
            const activeCount = [...rows.values()].filter(
              (row) => row.status !== 'decommissioned',
            ).length;
            if (/SELECT COUNT\(\*\)/i.test(sql) && activeCount >= Number(limit)) {
              return { meta: { changes: 0 } };
            }
            rows.set(roomCode, {
              room_code: roomCode,
              label,
              status: /'provisioning'/i.test(sql) ? 'provisioning' : 'registered',
              activation_state: 'unactivated',
              room_generation: 0,
              created_at: timestamp,
              updated_at: timestamp,
            });
            return { meta: { changes: 1 } };
          }
          if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
            if (failAudit) throw new Error('audit unavailable');
            const [actorId, action, result, roomCode, roomGeneration, createdAt] = values as [
              string,
              string,
              string,
              string,
              number,
              number,
            ];
            audits.push({ actorId, action, result, roomCode, roomGeneration, createdAt });
            return { meta: { changes: 1 } };
          }
          if (/UPDATE/i.test(sql)) {
            const roomCode = String(values[0]);
            if (
              failOwnerStatusProjection &&
              roomCode === '000006' &&
              /SET status = \?3/i.test(sql)
            ) {
              throw new Error('owner status projection unavailable');
            }
            const row = rows.get(roomCode);
            if (
              row &&
              (!/room_generation = \?2/i.test(sql) || row.room_generation === Number(values[1]))
            ) {
              if (/SET status = 'registered'/i.test(sql)) {
                row.status = 'registered';
                row.suspension_reason = null;
                row.activation_state = String(values[2]);
                row.updated_at = Number(values[3]);
              } else if (/SET status = \?3/i.test(sql)) {
                row.status = String(values[2]);
                row.suspension_reason = values[3] == null ? null : String(values[3]);
                row.activation_state = String(values[4]);
                row.updated_at = Number(values[5]);
              } else if (/SET status = 'suspended'/i.test(sql)) {
                row.status = 'suspended';
                row.suspension_reason = String(values[2]);
                row.activation_state = 'active';
                row.updated_at = Number(values[3]);
              } else {
                row.activation_state = 'active';
                row.updated_at = Number(values[2]);
              }
              return { meta: { changes: 1 } };
            }
          }
          return { meta: { changes: 0 } };
        };
        const statement = {
          run: vi.fn(async () => executeRun()),
          all: vi.fn(async () => ({ results: [{ name: 'room_generation' }] })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => executeRun(...values)),
            first: vi.fn(async () => rows.get(String(values[0])) || null),
            all: vi.fn(async () => ({
              results: /WHERE room_code/i.test(sql)
                ? [rows.get(String(values[0]))].filter(Boolean)
                : [...rows.values()].sort((left, right) =>
                    left.room_code.localeCompare(right.room_code),
                  ),
            })),
          })),
        };
        return statement;
      }),
    };
    const seen: Array<{
      roomCode: string;
      roomGeneration: string;
      url: string;
      authorization: string;
    }> = [];
    const provisionAttempts = new Map<string, number>();
    const canonicalOperationalStates = new Map<string, string>();
    const namespace = {
      idFromName: vi.fn((roomCode: string) => roomCode),
      get: vi.fn((objectName: string) => ({
        fetch: vi.fn(async (request: Request) => {
          const url = new URL(request.url);
          const roomCode = request.headers.get('x-mxqr-pro-room-code') || '';
          const generationHeader = request.headers.get('x-mxqr-pro-room-generation');
          const roomGeneration = Number(generationHeader ?? '0');
          if (url.pathname === '/internal/admin/status/project') {
            const status = canonicalOperationalStates.get(roomCode) ?? 'unactivated';
            return projectCanonicalAdminStatusFixture(
              request,
              db,
              status,
              status === 'suspended'
                ? roomCode === '000006'
                  ? 'owner_account_deleted'
                  : 'operator_suspended'
                : null,
            );
          }
          expect(generationHeader).toBe('0');
          seen.push({
            roomCode: objectName,
            roomGeneration: String(roomGeneration),
            url: url.pathname,
            authorization: request.headers.get('Authorization') || '',
          });
          if (url.pathname === '/internal/admin/provision') {
            const attempt = (provisionAttempts.get(roomCode) || 0) + 1;
            provisionAttempts.set(roomCode, attempt);
            if (roomCode === '000003' && attempt === 1) {
              return Response.json({ error: 'PROVISION_FAILED' }, { status: 503 });
            }
            return Response.json({
              ok: true,
              roomCode,
              roomGeneration,
              status: 'unactivated',
            });
          }
          if (url.pathname === '/internal/admin/status') {
            canonicalOperationalStates.set(
              roomCode,
              roomCode === '000006' ? 'suspended' : 'active',
            );
            if (roomCode === '000006') {
              return Response.json({
                roomCode,
                roomGeneration,
                provisioned: true,
                status: 'suspended',
                suspensionReason: 'owner_account_deleted',
                ownerAccountLinked: false,
              });
            }
            return Response.json({
              roomCode,
              roomGeneration,
              provisioned: true,
              status: 'active',
              suspensionReason: null,
              ownerAccountLinked: roomCode !== '000002',
            });
          }
          if (url.pathname === '/internal/admin/suspend') {
            canonicalOperationalStates.set(roomCode, 'suspended');
            return Response.json({
              ok: true,
              roomCode,
              roomGeneration,
              status: 'suspended',
              suspensionReason: 'operator_suspended',
              changed: true,
            });
          }
          if (url.pathname === '/internal/admin/resume') {
            canonicalOperationalStates.set(roomCode, 'active');
            return Response.json({
              ok: true,
              roomCode,
              roomGeneration,
              status: 'active',
              suspensionReason: null,
              changed: true,
            });
          }
          if (url.pathname === '/internal/admin/owner-recovery-claim') {
            return Response.json({
              roomCode,
              roomGeneration,
              recoveryUrl:
                roomCode === '000005'
                  ? `https://musixquare.com.evil/${roomCode}#pro-recovery=v1.payload.signature`
                  : `https://musixquare.com/${roomCode}#pro-recovery=v1.payload.signature`,
              expiresAt: Date.now() + 10 * 60 * 1000,
              ownerAccountLinked: roomCode === '000002',
            });
          }
          if (roomCode === '000004') {
            return Response.json({ error: 'PRO_ROOM_ACTIVATION_UNAVAILABLE' }, { status: 409 });
          }
          return Response.json({
            roomCode,
            roomGeneration,
            activationUrl: `https://musixquare.com/${roomCode}#pro-claim=${activationClaim}`,
            expiresAt: Date.now() + 24 * 60 * 60 * 1000,
          });
        }),
      })),
    };
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: withCentralEntitlementLedger(db),
      PRO_ROOM_ADMIN_ROOMS: namespace,
    };

    const unauthenticated = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms'),
      env,
    );
    expect(unauthenticated.status).toBe(401);
    expect(namespace.get).not.toHaveBeenCalled();

    const unauthenticatedRecovery = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000001/owner-recovery-claim', {
        method: 'POST',
        headers: adminMutationHeaders(),
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    expect(unauthenticatedRecovery.status).toBe(401);
    expect(namespace.get).not.toHaveBeenCalled();

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.83' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
    const adminHeaders = adminMutationHeaders({
      Cookie: cookie,
      'Cf-Access-Authenticated-User-Email': 'operator@example.com',
    });

    const list = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', { headers: adminHeaders }),
      env,
    );
    expect(list.status).toBe(200);
    expect(list.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(await list.json()).toMatchObject({
      rooms: [{ roomCode: '000000' }],
    });

    const registered = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode: '000002', label: 'Friends' }),
      }),
      env,
    );
    expect(registered.status).toBe(201);
    expect(await registered.json()).toMatchObject({
      room: { roomCode: '000002' },
      alreadyRegistered: false,
    });

    const registeredAgain = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode: '000002', label: 'Another name' }),
      }),
      env,
    );
    expect(registeredAgain.status).toBe(200);
    expect(await registeredAgain.json()).toMatchObject({
      room: { roomCode: '000002', label: 'Friends' },
      alreadyRegistered: true,
    });

    const claim = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/activation-claim', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    const claimPayload = (await claim.json()) as { activationUrl?: string };
    expect(claim.status).toBe(200);
    expect(claimPayload.activationUrl).toBe(
      'https://musixquare.com/000002#pro-claim=v1.payload.secret-claim',
    );

    activationClaim = 'secret-claim';
    const brokenClaim = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/activation-claim', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    expect(brokenClaim.status).toBe(502);
    expect(await brokenClaim.json()).toEqual({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' });

    rows.get('000002')!.activation_state = 'active';
    const recoveryClaim = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/owner-recovery-claim', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    expect(recoveryClaim.status).toBe(200);
    expect(recoveryClaim.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(await recoveryClaim.json()).toMatchObject({
      roomCode: '000002',
      recoveryUrl: 'https://musixquare.com/000002#pro-recovery=v1.payload.signature',
      ownerAccountLinked: true,
    });

    const suspended = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/state', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0, status: 'suspended' }),
      }),
      env,
    );
    expect(suspended.status).toBe(200);
    expect(await suspended.json()).toEqual({
      ok: true,
      roomCode: '000002',
      roomGeneration: 0,
      status: 'suspended',
      suspensionReason: 'operator_suspended',
      changed: true,
    });
    expect(rows.get('000002')).toMatchObject({ status: 'suspended', activation_state: 'active' });

    const suspendedClaim = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/activation-claim', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    expect(suspendedClaim.status).toBe(409);
    expect(await suspendedClaim.json()).toEqual({ error: 'PRO_ROOM_SUSPENDED' });

    const resumed = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/state', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0, status: 'active' }),
      }),
      env,
    );
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).toEqual({
      ok: true,
      roomCode: '000002',
      roomGeneration: 0,
      status: 'active',
      suspensionReason: null,
      changed: true,
    });
    expect(rows.get('000002')).toMatchObject({ status: 'registered', activation_state: 'active' });

    failAudit = true;
    const withheldClaim = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/owner-recovery-claim', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    expect(withheldClaim.status).toBe(503);
    expect(await withheldClaim.json()).toEqual({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' });
    failAudit = false;

    rows.set('000006', {
      room_code: '000006',
      label: 'Owner deleted during status read',
      status: 'registered',
      suspension_reason: null,
      activation_state: 'active',
      room_generation: 0,
      created_at: Date.now(),
      updated_at: Date.now(),
    });
    failOwnerStatusProjection = true;

    const incomplete = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode: '000003', label: 'Retry room' }),
      }),
      env,
    );
    expect(incomplete.status).toBe(503);
    expect(rows.get('000003')?.status).toBe('provisioning');

    const pendingList = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', { headers: adminHeaders }),
      env,
    );
    const pendingPayload = (await pendingList.json()) as { rooms?: unknown[] };
    failOwnerStatusProjection = false;
    expect(pendingPayload.rooms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ roomCode: '000003', status: 'provisioning' }),
        expect.objectContaining({
          roomCode: '000002',
          activationState: 'active',
          ownerAccountLinked: false,
        }),
        expect.objectContaining({
          roomCode: '000006',
          status: 'suspended',
          suspensionReason: 'owner_account_deleted',
          ownerAccountLinked: false,
        }),
      ]),
    );
    expect(rows.get('000006')).toMatchObject({
      status: 'registered',
      suspension_reason: null,
      activation_state: 'active',
    });

    const recovered = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode: '000003', label: 'Retry room' }),
      }),
      env,
    );
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toMatchObject({
      room: { roomCode: '000003', status: 'registered' },
      alreadyRegistered: false,
    });

    rows.set('000004', {
      room_code: '000004',
      label: 'Already active room',
      status: 'registered',
      activation_state: 'unactivated',
      room_generation: 0,
      created_at: Date.now(),
      updated_at: Date.now(),
    });
    const staleClaim = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000004/activation-claim', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    expect(staleClaim.status).toBe(409);
    expect(rows.get('000004')?.activation_state).toBe('active');

    rows.set('000005', {
      room_code: '000005',
      label: 'Invalid recovery response room',
      status: 'registered',
      activation_state: 'active',
      room_generation: 0,
      created_at: Date.now(),
      updated_at: Date.now(),
    });
    const invalidRecoveryClaim = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000005/owner-recovery-claim', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      env,
    );
    expect(invalidRecoveryClaim.status).toBe(502);
    expect(await invalidRecoveryClaim.json()).toEqual({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' });

    for (let index = 1; index < 1000; index += 1) {
      const roomCode = `0${String(index).padStart(5, '0')}`;
      rows.set(roomCode, {
        room_code: roomCode,
        label: `Room ${roomCode}`,
        status: 'registered',
        activation_state: 'unactivated',
        room_generation: 0,
        created_at: Date.now(),
        updated_at: Date.now(),
      });
    }
    expect(rows.size).toBe(1000);
    const capacityReached = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode: '001000', label: 'Over capacity' }),
      }),
      env,
    );
    expect(capacityReached.status).toBe(409);
    expect(await capacityReached.json()).toEqual({ error: 'PRO_ROOM_REGISTRY_CAPACITY_REACHED' });

    expect(seen).toEqual([
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/provision',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/provision',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/activation-claim',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/activation-claim',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/owner-recovery-claim',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/suspend',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/status',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/resume',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/owner-recovery-claim',
        authorization: '',
      },
      {
        roomCode: '000003:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/provision',
        authorization: '',
      },
      {
        roomCode: '000002:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/status',
        authorization: '',
      },
      {
        roomCode: '000006:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/status',
        authorization: '',
      },
      {
        roomCode: '000003:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/provision',
        authorization: '',
      },
      {
        roomCode: '000004:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/activation-claim',
        authorization: '',
      },
      {
        roomCode: '000004:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/status',
        authorization: '',
      },
      {
        roomCode: '000005:generation:0',
        roomGeneration: '0',
        url: '/internal/admin/owner-recovery-claim',
        authorization: '',
      },
    ]);
    expect(claim.headers.has('Authorization')).toBe(false);
    expect(audits).toMatchObject([
      { action: 'room.register', result: 'created', roomCode: '000002', roomGeneration: 0 },
      {
        action: 'room.register',
        result: 'already_registered',
        roomCode: '000002',
        roomGeneration: 0,
      },
      {
        action: 'activation_claim.issue',
        result: 'issued',
        roomCode: '000002',
        roomGeneration: 0,
      },
      {
        action: 'activation_claim.issue',
        result: 'invalid_service_response',
        roomCode: '000002',
        roomGeneration: 0,
      },
      {
        action: 'owner_recovery_claim.issue',
        result: 'issued',
        roomCode: '000002',
        roomGeneration: 0,
      },
      { action: 'room.suspend', result: 'changed', roomCode: '000002', roomGeneration: 0 },
      {
        action: 'activation_claim.issue',
        result: 'room_suspended',
        roomCode: '000002',
        roomGeneration: 0,
      },
      { action: 'room.resume', result: 'changed', roomCode: '000002', roomGeneration: 0 },
      {
        action: 'room.register',
        result: 'provision_failed',
        roomCode: '000003',
        roomGeneration: 0,
      },
      {
        action: 'room.register',
        result: 'provisioning_recovered',
        roomCode: '000003',
        roomGeneration: 0,
      },
      {
        action: 'activation_claim.issue',
        result: 'service_rejected',
        roomCode: '000004',
        roomGeneration: 0,
      },
      {
        action: 'owner_recovery_claim.issue',
        result: 'invalid_service_response',
        roomCode: '000005',
        roomGeneration: 0,
      },
      {
        action: 'room.register',
        result: 'registry_capacity_reached',
        roomCode: '001000',
        roomGeneration: 0,
      },
    ]);
    expect(audits.every((entry) => /^admin_[A-Za-z0-9_-]{32}$/.test(entry.actorId))).toBe(true);
    expect(JSON.stringify(audits)).not.toContain('secret-claim');
    expect(JSON.stringify(audits)).not.toContain('pro-claim');
    expect(JSON.stringify(audits)).not.toContain('operator@example.com');

    // Every refusal of a closed room leaves a row, and says so when it cannot.
    rows.get('000002')!.status = 'decommissioned';
    const refuseClosedRoom = (path: string, body: object) =>
      appWorker.fetch(
        new Request(`https://musixquare.com/api/admin/pro-rooms/000002/${path}`, {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({ roomGeneration: 0, ...body }),
        }),
        env,
      );
    for (const [path, body, action] of [
      ['activation-claim', {}, 'activation_claim.issue'],
      ['owner-recovery-claim', {}, 'owner_recovery_claim.issue'],
      ['state', { status: 'suspended' }, 'room.suspend'],
      ['state', { status: 'active' }, 'room.resume'],
    ] as const) {
      const refused = await refuseClosedRoom(path, body);
      expect(refused.status).toBe(410);
      expect(await refused.json()).toEqual({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' });
      expect(audits.at(-1)).toMatchObject({
        action,
        result: 'permanently_decommissioned',
        roomCode: '000002',
        roomGeneration: 0,
      });
    }
    failAudit = true;
    const unaudited = await refuseClosedRoom('activation-claim', {});
    expect(unaudited.status).toBe(503);
    expect(await unaudited.json()).toEqual({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' });
  });

  it('preserves an unexpired owner transfer and reissues only after the authoritative claim expires', async () => {
    const targetAccountId = 'acct_0123456789abcdefghijkl';
    const previousOwnerAccountId = 'acct_abcdefghijkl0123456789';
    const room = {
      room_code: '000002',
      label: 'Pending transfer room',
      status: 'suspended',
      suspension_reason: 'ownership_transfer_pending' as string | null,
      activation_state: 'active',
      room_generation: 6,
      created_at: Date.now() - 10_000,
      updated_at: Date.now() - 1_000,
    };
    const auditResults: string[] = [];
    let transferIssuance: {
      target_account_id: string;
      state: string;
      expires_at: number;
    } | null = null;
    let issuanceLedgerConflict = false;
    let issuanceLedgerThrows = false;
    const registryDb = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
            auditResults.push(String(values[2]));
            return { meta: { changes: 1 } };
          }
          if (/UPDATE mxqr_pro_room_registry/i.test(sql) && /SET status = 'suspended'/i.test(sql)) {
            room.status = 'suspended';
            room.suspension_reason = String(values[2]);
            room.activation_state = 'active';
            room.updated_at = Number(values[3]);
            return { meta: { changes: 1 } };
          }
          if (/INSERT OR IGNORE INTO mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
            if (issuanceLedgerThrows) throw new Error('simulated issuance ledger outage');
            if (issuanceLedgerConflict) return { meta: { changes: 0 } };
            transferIssuance = {
              target_account_id: String(values[3]),
              state: 'issued',
              expires_at: Number(values[5]),
            };
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        };
        return {
          run: vi.fn(async () => executeRun()),
          all: vi.fn(async () => ({
            results: /pragma table_info\(mxqr_pro_room_registry\)/i.test(sql)
              ? [{ name: 'room_generation' }, { name: 'suspension_reason' }]
              : /pragma table_info\(mxqr_pro_room_admin_audit\)/i.test(sql)
                ? [{ name: 'room_generation' }]
                : [],
          })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => executeRun(...values)),
            first: vi.fn(async () => {
              if (/FROM mxqr_pro_room_registry/i.test(sql) && values[0] === room.room_code) {
                return { ...room };
              }
              if (/FROM mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
                return transferIssuance ? { ...transferIssuance } : null;
              }
              return null;
            }),
            all: vi.fn(async () => ({ results: [] })),
          })),
        };
      }),
    };
    let targetStoreThrows = false;
    const authDb = {
      prepare: vi.fn((sql: string) => ({
        bind: vi.fn((targetKey: string) => ({
          first: vi.fn(async () => {
            if (targetStoreThrows) throw new Error('simulated account store outage');
            return targetKey === targetAccountId ||
              (/nickname_key = \?1/i.test(sql) && targetKey === 'new owner')
              ? {
                  account_id: targetAccountId,
                  nickname: 'New owner',
                  nickname_key: 'new owner',
                }
              : null;
          }),
        })),
      })),
    };
    let existingTransferExpired = false;
    const claimCalls: Array<{ targetAccountId?: string }> = [];
    const namespace = {
      idFromName: vi.fn((name: string) => name),
      get: vi.fn(() => ({
        fetch: vi.fn(async (request: Request) => {
          const pathname = new URL(request.url).pathname;
          if (pathname === '/internal/admin/status') {
            return Response.json({
              roomCode: room.room_code,
              roomGeneration: room.room_generation,
              provisioned: true,
              status: 'suspended',
              suspensionReason: 'ownership_transfer_pending',
              ownerAccountLinked: true,
              ownerAccountId: previousOwnerAccountId,
            });
          }
          expect(pathname).toBe('/internal/admin/owner-transfer-claim');
          claimCalls.push((await request.json()) as { targetAccountId?: string });
          if (!existingTransferExpired) {
            return Response.json(
              { error: 'OWNER_TRANSFER_RECONCILIATION_REQUIRED' },
              { status: 409 },
            );
          }
          return Response.json({
            ok: true,
            roomCode: room.room_code,
            roomGeneration: room.room_generation,
            status: 'suspended',
            suspensionReason: 'ownership_transfer_pending',
            targetAccountId,
            claimGeneration: 7,
            transferUrl: `https://musixquare.com/${room.room_code}#pro-transfer=v1.payload.signature`,
            expiresAt: Date.now() + 5 * 60 * 1000,
          });
        }),
      })),
    };
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: withCentralEntitlementLedger(registryDb),
      MUSIXQUARE_AUTH_DB: authDb,
      PRO_ROOM_ADMIN_ROOMS: namespace,
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.108' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
    const issue = (targetAccount = targetAccountId) =>
      appWorker.fetch(
        new Request(
          `https://musixquare.com/api/admin/pro-rooms/${room.room_code}/owner-transfer-claim`,
          {
            method: 'POST',
            headers: adminMutationHeaders({ Cookie: cookie }),
            body: JSON.stringify({ roomGeneration: room.room_generation, targetAccount }),
          },
        ),
        env,
      );

    const malformed = await appWorker.fetch(
      new Request(
        `https://musixquare.com/api/admin/pro-rooms/${room.room_code}/owner-transfer-claim`,
        {
          method: 'POST',
          headers: adminMutationHeaders({ Cookie: cookie }),
          body: '{',
        },
      ),
      env,
    );
    expect(malformed.status).toBe(400);
    expect(auditResults).toEqual(['invalid_json']);

    targetStoreThrows = true;
    const targetStoreUnavailable = await issue();
    targetStoreThrows = false;
    expect(targetStoreUnavailable.status).toBe(503);
    await expect(targetStoreUnavailable.json()).resolves.toEqual({
      error: 'ACCOUNT_STORE_UNAVAILABLE',
    });
    expect(auditResults).toEqual(['invalid_json', 'target_store_unavailable']);

    const unavailable = await issue('Unknown exact nickname');
    expect(unavailable.status).toBe(409);
    await expect(unavailable.json()).resolves.toEqual({
      error: 'OWNER_TRANSFER_TARGET_UNAVAILABLE',
    });
    expect(claimCalls).toHaveLength(0);
    expect(auditResults).toEqual([
      'invalid_json',
      'target_store_unavailable',
      'target_unavailable',
    ]);

    const unexpired = await issue();
    expect(unexpired.status).toBe(409);
    expect(await unexpired.json()).toEqual({
      error: 'PRO_ROOM_OWNER_TRANSFER_RECONCILIATION_REQUIRED',
    });
    expect(auditResults).toEqual([
      'invalid_json',
      'target_store_unavailable',
      'target_unavailable',
      'reconcile_required',
    ]);

    existingTransferExpired = true;
    issuanceLedgerConflict = true;
    const ledgerConflict = await issue('New owner');
    issuanceLedgerConflict = false;
    expect(ledgerConflict.status).toBe(503);
    const ledgerConflictPayload = await ledgerConflict.json();
    expect(ledgerConflictPayload).toEqual({
      error: 'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED',
    });
    expect(JSON.stringify(ledgerConflictPayload)).not.toContain('pro-transfer');
    expect(auditResults.at(-1)).toBe('issuance_ledger_conflict');

    issuanceLedgerThrows = true;
    const ledgerUnavailable = await issue('New owner');
    issuanceLedgerThrows = false;
    expect(ledgerUnavailable.status).toBe(503);
    const ledgerUnavailablePayload = await ledgerUnavailable.json();
    expect(ledgerUnavailablePayload).toEqual({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' });
    expect(JSON.stringify(ledgerUnavailablePayload)).not.toContain('pro-transfer');
    expect(auditResults.at(-1)).toBe('issuance_ledger_unavailable');

    const reissued = await issue('New owner');
    expect(reissued.status).toBe(200);
    expect(reissued.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(await reissued.json()).toMatchObject({
      roomCode: '000002',
      roomGeneration: 6,
      targetAccountId,
      targetNickname: 'New owner',
      transferUrl: 'https://musixquare.com/000002#pro-transfer=v1.payload.signature',
    });
    expect(claimCalls).toEqual(
      Array.from({ length: 4 }, () => ({ targetAccountId, roomGeneration: 6 })),
    );
    expect(auditResults.slice(-3)).toEqual([
      'issuance_ledger_conflict',
      'issuance_ledger_unavailable',
      'issued',
    ]);

    room.status = 'decommissioned';
    room.suspension_reason = null;
    const terminal = await issue();
    expect(terminal.status).toBe(410);
    await expect(terminal.json()).resolves.toEqual({
      error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED',
    });
    expect(auditResults.at(-1)).toBe('permanently_decommissioned');
  });

  it('updates only the current PRO room generation label with transactional audit', async () => {
    type RegistryRow = {
      room_code: string;
      label: string;
      status: string;
      activation_state: string;
      room_generation: number;
      created_at: number;
      updated_at: number;
    };
    const roomCode = '000001';
    const rows = new Map<string, RegistryRow>([
      [
        roomCode,
        {
          room_code: roomCode,
          label: 'Original label',
          status: 'registered',
          activation_state: 'active',
          room_generation: 4,
          created_at: Date.now(),
          updated_at: Date.now(),
        },
      ],
    ]);
    const audits: Array<{
      actorId: string;
      action: string;
      result: string;
      roomCode: string;
      roomGeneration: number;
      createdAt: number;
    }> = [];
    let failAudit = false;
    let changeDuringSave: ((row: RegistryRow, timestamp: number) => void) | null = null;

    const executeRun = (sql: string, values: unknown[]) => {
      if (/INSERT OR IGNORE INTO mxqr_pro_room_registry/i.test(sql)) {
        const [seedCode, label, timestamp] = values as [string, string, number];
        if (rows.has(seedCode)) return { meta: { changes: 0 } };
        rows.set(seedCode, {
          room_code: seedCode,
          label,
          status: 'registered',
          activation_state: 'unactivated',
          room_generation: 0,
          created_at: timestamp,
          updated_at: timestamp,
        });
        return { meta: { changes: 1 } };
      }
      if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
        if (failAudit) throw new Error('audit unavailable');
        const [actorId, action, result, auditRoomCode, roomGeneration, createdAt] =
          values.length === 4 && /'room\.label\.update', 'authorized'/i.test(sql)
            ? [values[0], 'room.label.update', 'authorized', values[1], values[2], values[3]]
            : values;
        audits.push({
          actorId: String(actorId),
          action: String(action),
          result: String(result),
          roomCode: String(auditRoomCode),
          roomGeneration: Number(roomGeneration),
          createdAt: Number(createdAt),
        });
        return { meta: { changes: 1 } };
      }
      if (/SET label = \?4, updated_at = \?5/i.test(sql)) {
        const [targetCode, roomGeneration, oldLabel, nextLabel, timestamp] = values as [
          string,
          number,
          string,
          string,
          number,
        ];
        const row = rows.get(targetCode);
        if (changeDuringSave && row) {
          changeDuringSave(row, timestamp);
          changeDuringSave = null;
          return { meta: { changes: 0 } };
        }
        if (
          !row ||
          row.room_generation !== roomGeneration ||
          row.label !== oldLabel ||
          !['registered', 'suspended'].includes(row.status)
        ) {
          return { meta: { changes: 0 } };
        }
        row.label = nextLabel;
        row.updated_at = timestamp;
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    };

    const db = {
      prepare: vi.fn((sql: string) => ({
        run: vi.fn(async () => executeRun(sql, [])),
        all: vi.fn(async () => ({ results: [{ name: 'room_generation' }] })),
        bind: vi.fn((...values: unknown[]) => ({
          run: vi.fn(async () => executeRun(sql, values)),
          first: vi.fn(async () => rows.get(String(values[0])) || null),
          all: vi.fn(async () => ({
            results: /WHERE room_code/i.test(sql)
              ? [rows.get(String(values[0]))].filter(Boolean)
              : [...rows.values()],
          })),
        })),
      })),
      batch: vi.fn(async (statements: Array<{ run: () => Promise<unknown> }>) => {
        const rowSnapshot = structuredClone([...rows.entries()]) as Array<[string, RegistryRow]>;
        const auditLength = audits.length;
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          return results;
        } catch (error) {
          rows.clear();
          for (const [key, value] of rowSnapshot) rows.set(key, value);
          audits.splice(auditLength);
          throw error;
        }
      }),
    };
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: db,
    };

    const unauthenticated = await appWorker.fetch(
      new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}/label`, {
        method: 'POST',
        headers: adminMutationHeaders(),
        body: JSON.stringify({ roomGeneration: 4, label: 'Updated label' }),
      }),
      env,
    );
    expect(unauthenticated.status).toBe(401);

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.88' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const headers = adminMutationHeaders({
      Cookie: (login.headers.get('Set-Cookie') || '').split(';')[0],
      'Cf-Access-Authenticated-User-Email': 'operator@example.com',
    });
    const updateLabel = (body: unknown) =>
      appWorker.fetch(
        new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}/label`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        }),
        env,
      );

    for (const invalidBody of [
      { roomGeneration: 4, label: '' },
      { roomGeneration: 4, label: 'x'.repeat(65) },
      { roomGeneration: 4, label: 'Unsafe\u202e label' },
      { roomGeneration: 4, label: 'Updated label', extra: true },
    ]) {
      const response = await updateLabel(invalidBody);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'INVALID_REQUEST' });
    }

    const updated = await updateLabel({ roomGeneration: 4, label: '  Updated label  ' });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toEqual({
      ok: true,
      roomCode,
      roomGeneration: 4,
      label: 'Updated label',
      changed: true,
    });
    expect(rows.get(roomCode)?.label).toBe('Updated label');

    const replay = await updateLabel({ roomGeneration: 4, label: 'Updated label' });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ label: 'Updated label', changed: false });

    const stale = await updateLabel({ roomGeneration: 3, label: 'Stale edit' });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: 'PRO_ROOM_GENERATION_MISMATCH' });
    expect(rows.get(roomCode)?.label).toBe('Updated label');

    failAudit = true;
    const unaudited = await updateLabel({ roomGeneration: 4, label: 'Never committed' });
    expect(unaudited.status).toBe(503);
    expect(await unaudited.json()).toEqual({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' });
    expect(rows.get(roomCode)?.label).toBe('Updated label');
    failAudit = false;

    changeDuringSave = (row, timestamp) => {
      row.label = 'Concurrent label';
      row.updated_at = timestamp - 1;
    };
    const conflict = await updateLabel({ roomGeneration: 4, label: 'Conflicting label' });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: 'PRO_ROOM_LABEL_CONFLICT' });
    expect(rows.get(roomCode)?.label).toBe('Concurrent label');
    expect(audits.slice(-2)).toEqual([
      expect.objectContaining({ result: 'authorized', roomGeneration: 4 }),
      expect.objectContaining({ result: 'registry_changed', roomGeneration: 4 }),
    ]);

    // Whatever changed the room during the save, the row after 'authorized'
    // says that the new label was not stored.
    const beforeRace = { ...rows.get(roomCode)! };
    for (const [change, status, error] of [
      [() => rows.delete(roomCode), 404, 'PRO_ROOM_NOT_FOUND'],
      [(row) => (row.room_generation = 5), 409, 'PRO_ROOM_GENERATION_MISMATCH'],
      [(row) => (row.status = 'decommissioning'), 410, 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED'],
      [(row) => (row.status = 'provisioning'), 409, 'PRO_ROOM_PROVISIONING_INCOMPLETE'],
    ] satisfies Array<[(row: RegistryRow) => unknown, number, string]>) {
      changeDuringSave = change;
      const raced = await updateLabel({ roomGeneration: 4, label: 'Conflicting label' });
      expect(raced.status).toBe(status);
      expect(await raced.json()).toEqual({ error });
      expect(audits.slice(-2)).toEqual([
        expect.objectContaining({ result: 'authorized', roomGeneration: 4 }),
        expect.objectContaining({ result: 'registry_changed', roomGeneration: 4 }),
      ]);
      rows.set(roomCode, { ...beforeRace });
    }

    rows.get(roomCode)!.status = 'provisioning';
    const provisioning = await updateLabel({ roomGeneration: 4, label: 'Too early' });
    expect(provisioning.status).toBe(409);
    expect(await provisioning.json()).toEqual({ error: 'PRO_ROOM_PROVISIONING_INCOMPLETE' });

    rows.get(roomCode)!.status = 'decommissioned';
    const terminal = await updateLabel({ roomGeneration: 4, label: 'Too late' });
    expect(terminal.status).toBe(410);
    expect(await terminal.json()).toEqual({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' });

    rows.delete(roomCode);
    const missing = await updateLabel({ roomGeneration: 4, label: 'Nobody' });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'PRO_ROOM_NOT_FOUND' });

    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'room.label.update', result: 'authorized' }),
        expect.objectContaining({ action: 'room.label.update', result: 'already_applied' }),
        expect.objectContaining({ action: 'room.label.update', result: 'generation_mismatch' }),
        expect.objectContaining({ action: 'room.label.update', result: 'provisioning_incomplete' }),
        expect.objectContaining({ action: 'room.label.update', result: 'room_closed' }),
        expect.objectContaining({ action: 'room.label.update', result: 'room_not_found' }),
      ]),
    );
    expect(audits.every((entry) => entry.roomGeneration >= 0)).toBe(true);
    expect(JSON.stringify(audits)).not.toContain('Updated label');
    expect(JSON.stringify(audits)).not.toContain('Concurrent label');
    expect(JSON.stringify(audits)).not.toContain('operator@example.com');
  });

  it('permanently decommissions a PRO room only after strict admin confirmation', async () => {
    type RegistryRow = {
      room_code: string;
      label: string;
      status: string;
      activation_state: string;
      room_generation: number;
      created_at: number;
      updated_at: number;
    };
    const roomCode = '000001';
    const requestId = '123e4567-e89b-42d3-a456-426614174000';
    const registryRows = new Map<string, RegistryRow>([
      [
        roomCode,
        {
          room_code: roomCode,
          label: 'Friends & Family',
          status: 'registered',
          activation_state: 'active',
          room_generation: 0,
          created_at: Date.now() - 10_000,
          updated_at: Date.now() - 1_000,
        },
      ],
    ]);
    const generationHistory = new Map<
      string,
      {
        room_code: string;
        room_generation: number;
        status: string;
        decommissioned_at: number;
        request_id: string | null;
      }
    >();
    const generationAllocations = new Set<string>([`${roomCode}:0`]);
    const proAudits: Array<{
      action: string;
      result: string;
      roomCode: string;
      roomGeneration: number;
    }> = [];
    let generationCutoverStatus: 'disabled' | 'ready' = 'disabled';
    let generationCutoverEverEnabled = false;
    let disableCutoverAfterNextRead = false;
    const adminDb = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/CREATE TABLE IF NOT EXISTS/i.test(sql)) return { meta: { changes: 0 } };
          if (/INSERT OR IGNORE INTO mxqr_pro_room_generation_allocations/i.test(sql)) {
            if (/FROM mxqr_pro_room_registry/i.test(sql)) {
              for (const row of registryRows.values()) {
                generationAllocations.add(`${row.room_code}:${row.room_generation}`);
              }
            } else if (/FROM mxqr_pro_room_generation_history/i.test(sql)) {
              for (const row of generationHistory.values()) {
                generationAllocations.add(`${row.room_code}:${row.room_generation}`);
              }
            }
            return { meta: { changes: 0 } };
          }
          if (/INSERT OR IGNORE INTO mxqr_pro_room_registry/i.test(sql)) {
            const [code, label, timestamp] = values as [string, string, number];
            if (registryRows.has(code)) return { meta: { changes: 0 } };
            if (
              /mxqr_pro_room_generation_allocations/i.test(sql) &&
              ([...generationAllocations].some((entry) => entry.startsWith(`${code}:`)) ||
                [...generationHistory.keys()].some((entry) => entry.startsWith(`${code}:`)))
            ) {
              return { meta: { changes: 0 } };
            }
            registryRows.set(code, {
              room_code: code,
              label,
              status: /'provisioning'/i.test(sql) ? 'provisioning' : 'registered',
              activation_state: 'unactivated',
              room_generation: 0,
              created_at: timestamp,
              updated_at: timestamp,
            });
            generationAllocations.add(`${code}:0`);
            return { meta: { changes: 1 } };
          }
          if (/INSERT OR IGNORE INTO mxqr_pro_room_generation_history/i.test(sql)) {
            if (/SELECT room_code, room_generation/i.test(sql)) {
              const [code, generation] = values as [string, number];
              const row = registryRows.get(code);
              if (!row || row.status !== 'decommissioned' || row.room_generation !== generation) {
                return { meta: { changes: 0 } };
              }
              const key = `${code}:${generation}`;
              if (generationHistory.has(key)) return { meta: { changes: 0 } };
              generationHistory.set(key, {
                room_code: code,
                room_generation: generation,
                status: 'decommissioned',
                decommissioned_at: row.updated_at,
                request_id: null,
              });
              return { meta: { changes: 1 } };
            }
            const [code, generation, historyRequestId, timestamp] = values as [
              string,
              number,
              string | null,
              number,
            ];
            const key = `${code}:${generation}`;
            if (generationHistory.has(key)) return { meta: { changes: 0 } };
            generationHistory.set(key, {
              room_code: code,
              room_generation: generation,
              status: 'decommissioned',
              decommissioned_at: timestamp,
              request_id: historyRequestId,
            });
            return { meta: { changes: 1 } };
          }
          if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
            const [, action, result, code, roomGeneration] = values as [
              string,
              string,
              string,
              string,
              number,
              number,
            ];
            proAudits.push({ action, result, roomCode: code, roomGeneration });
            return { meta: { changes: 1 } };
          }
          if (/SET label = 'Decommissioned PRO room', status = 'decommissioned'/i.test(sql)) {
            const [code, generation, timestamp] = values as [string, number, number];
            const row = registryRows.get(code);
            if (!row || row.room_generation !== generation) return { meta: { changes: 0 } };
            row.label = 'Decommissioned PRO room';
            row.status = 'decommissioned';
            row.activation_state = 'unactivated';
            row.updated_at = timestamp;
            return { meta: { changes: 1 } };
          }
          if (/SET status = 'decommissioning'/i.test(sql)) {
            const [code, generation, timestamp] = values as [string, number, number];
            const row = registryRows.get(code);
            if (!row || row.room_generation !== generation || row.status === 'decommissioned') {
              return { meta: { changes: 0 } };
            }
            row.status = 'decommissioning';
            row.activation_state = 'unactivated';
            row.updated_at = timestamp;
            return { meta: { changes: 1 } };
          }
          if (/room_generation = room_generation \+ 1/i.test(sql)) {
            const [code, label, timestamp, generation, , limit] = values as [
              string,
              string,
              number,
              number,
              number,
              number,
            ];
            const row = registryRows.get(code);
            const activeCount = [...registryRows.values()].filter(
              (candidate) => candidate.status !== 'decommissioned',
            ).length;
            if (
              !row ||
              row.status !== 'decommissioned' ||
              row.room_generation !== generation ||
              activeCount >= limit ||
              !generationHistory.has(`${code}:${generation}`) ||
              generationCutoverStatus !== 'ready'
            ) {
              return { meta: { changes: 0 } };
            }
            row.label = label;
            row.status = 'provisioning';
            row.activation_state = 'unactivated';
            row.room_generation += 1;
            generationAllocations.add(`${code}:${row.room_generation}`);
            row.created_at = timestamp;
            row.updated_at = timestamp;
            return { meta: { changes: 1 } };
          }
          if (/SET status = \?3/i.test(sql)) {
            const [code, generation, status, , activationState, timestamp] = values as [
              string,
              number,
              string,
              null,
              string,
              number,
            ];
            const row = registryRows.get(code);
            if (
              !row ||
              row.room_generation !== generation ||
              ['suspended', 'decommissioning', 'decommissioned'].includes(row.status)
            ) {
              return { meta: { changes: 0 } };
            }
            row.status = status;
            row.activation_state = activationState;
            row.updated_at = timestamp;
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        };
        return {
          run: vi.fn(async () => executeRun()),
          all: vi.fn(async () => ({ results: [{ name: 'room_generation' }] })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => executeRun(...values)),
            first: vi.fn(async () => {
              if (/FROM mxqr_pro_room_generation_cutover/i.test(sql)) {
                if (generationCutoverStatus === 'ready') {
                  generationCutoverEverEnabled = true;
                }
                const cutover = {
                  status: generationCutoverStatus,
                  release_sha:
                    generationCutoverStatus === 'ready'
                      ? '1234567890abcdef1234567890abcdef12345678'
                      : null,
                  ever_enabled: generationCutoverEverEnabled ? 1 : 0,
                  floor_release_sha: generationCutoverEverEnabled
                    ? '1234567890abcdef1234567890abcdef12345678'
                    : null,
                };
                if (disableCutoverAfterNextRead) {
                  disableCutoverAfterNextRead = false;
                  generationCutoverStatus = 'disabled';
                }
                return cutover;
              }
              if (/AS has_allocation/i.test(sql) && /AS has_history/i.test(sql)) {
                const code = String(values[0]);
                const generation =
                  values.length > 1 && Number.isSafeInteger(Number(values[1]))
                    ? Number(values[1])
                    : null;
                const matches = (entry: string) =>
                  generation === null
                    ? entry.startsWith(`${code}:`)
                    : entry === `${code}:${generation}`;
                return {
                  has_allocation: [...generationAllocations].some(matches) ? 1 : 0,
                  has_history: [...generationHistory.keys()].some(matches) ? 1 : 0,
                };
              }
              return registryRows.get(String(values[0])) || null;
            }),
            all: vi.fn(async () => ({ results: [...registryRows.values()] })),
          })),
        };
      }),
    };

    let proRoomStatus: 'active' | 'decommissioning' | 'decommissioned' = 'active';
    let rejectNextDecommission = true;
    const proRoomCalls: Array<{
      objectName: string;
      pathname: string;
      roomCodeHeader: string;
      roomGenerationHeader: string;
      body: unknown;
    }> = [];
    let activeObjectName = '';
    const proRoomFetch = vi.fn(async (request: Request) => {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/internal/admin/status/project') {
        return projectCanonicalAdminStatusFixture(request, adminDb, 'unactivated');
      }
      const roomGeneration = Number(request.headers.get('x-mxqr-pro-room-generation') ?? '0');
      proRoomCalls.push({
        objectName: activeObjectName,
        pathname,
        roomCodeHeader: request.headers.get('x-mxqr-pro-room-code') || '',
        roomGenerationHeader: String(roomGeneration),
        body: await request
          .clone()
          .json()
          .catch(() => null),
      });
      if (pathname === '/internal/admin/provision') {
        return Response.json({
          ok: true,
          roomCode,
          roomGeneration,
          status: 'unactivated',
        });
      }
      if (pathname !== '/internal/admin/decommission') {
        return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
      }
      if (rejectNextDecommission) {
        rejectNextDecommission = false;
        return Response.json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, { status: 503 });
      }
      return Response.json(
        {
          ok: true,
          roomCode,
          roomGeneration,
          status: proRoomStatus,
          purgeAfterMs: Date.now() + 600_000,
          completedAtMs: proRoomStatus === 'decommissioned' ? Date.now() : null,
        },
        { status: proRoomStatus === 'decommissioned' ? 200 : 202 },
      );
    });
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_ADMIN_DB: withCentralEntitlementLedger(adminDb, [
        {
          accountId: 'acct_abcdefghijkl0123456789',
          roomCode,
          roomGeneration: 0,
          sourceRef: `legacy-backfill:${roomCode}:0`,
          status: 'active',
        },
      ]),
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((code: string) => code),
        get: vi.fn((objectName: string) => {
          activeObjectName = objectName;
          return { fetch: proRoomFetch };
        }),
      },
    };

    const deleteRequest = (
      headers: Record<string, string>,
      body: unknown = { confirmRoomCode: roomCode, roomGeneration: 0, requestId },
    ) =>
      new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}`, {
        method: 'DELETE',
        headers,
        body: JSON.stringify(body),
      });

    const unauthenticated = await appWorker.fetch(deleteRequest(adminMutationHeaders()), env);
    expect(unauthenticated.status).toBe(401);
    expect(proRoomFetch).not.toHaveBeenCalled();

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.95' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    const cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
    expect(login.status).toBe(200);

    const missingCsrf = await appWorker.fetch(
      deleteRequest({
        Origin: 'https://musixquare.com',
        'Content-Type': 'application/json',
        Cookie: cookie,
      }),
      env,
    );
    expect(missingCsrf.status).toBe(403);

    const wrongContentType = await appWorker.fetch(
      deleteRequest({
        Origin: 'https://musixquare.com',
        'Content-Type': 'text/plain',
        'X-MXQR-Admin-CSRF': '1',
        Cookie: cookie,
      }),
      env,
    );
    expect(wrongContentType.status).toBe(415);

    const adminHeaders = adminMutationHeaders({ Cookie: cookie });
    for (const invalidBody of [
      { confirmRoomCode: '000002', roomGeneration: 0, requestId },
      {
        confirmRoomCode: roomCode,
        roomGeneration: 0,
        requestId: '123e4567-e89b-12d3-a456-426614174000',
      },
      { confirmRoomCode: roomCode, roomGeneration: 0, requestId, extra: true },
      { confirmRoomCode: roomCode, requestId },
    ]) {
      const invalid = await appWorker.fetch(deleteRequest(adminHeaders, invalidBody), env);
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toEqual({ error: 'PRO_ROOM_DELETE_CONFIRMATION_MISMATCH' });
    }
    expect(proRoomFetch).not.toHaveBeenCalled();

    const unavailable = await appWorker.fetch(deleteRequest(adminHeaders), env);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' });
    expect(proAudits.at(-1)).toEqual({
      action: 'room.delete',
      result: 'service_rejected',
      roomCode,
      roomGeneration: 0,
    });
    expect(registryRows.get(roomCode)).toMatchObject({
      status: 'registered',
      activation_state: 'active',
    });

    const unexpected = await appWorker.fetch(deleteRequest(adminHeaders), env);
    expect(unexpected.status).toBe(502);
    expect(await unexpected.json()).toEqual({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' });
    expect(proAudits.at(-1)).toEqual({
      action: 'room.delete',
      result: 'invalid_service_response',
      roomCode,
      roomGeneration: 0,
    });
    expect(registryRows.get(roomCode)).toMatchObject({ status: 'registered' });

    proRoomStatus = 'decommissioning';
    const accepted = await appWorker.fetch(deleteRequest(adminHeaders), env);
    expect(accepted.status).toBe(202);
    expect(await accepted.json()).toMatchObject({
      ok: true,
      roomCode,
      roomGeneration: 0,
      status: 'decommissioning',
    });
    expect(registryRows.get(roomCode)).toMatchObject({
      status: 'decommissioning',
      activation_state: 'unactivated',
    });
    expect(proRoomCalls).toEqual([
      {
        objectName: `${roomCode}:generation:0`,
        pathname: '/internal/admin/decommission',
        roomCodeHeader: roomCode,
        roomGenerationHeader: '0',
        body: { roomCode, roomGeneration: 0, requestId },
      },
      {
        objectName: `${roomCode}:generation:0`,
        pathname: '/internal/admin/decommission',
        roomCodeHeader: roomCode,
        roomGenerationHeader: '0',
        body: { roomCode, roomGeneration: 0, requestId },
      },
      {
        objectName: `${roomCode}:generation:0`,
        pathname: '/internal/admin/decommission',
        roomCodeHeader: roomCode,
        roomGenerationHeader: '0',
        body: { roomCode, roomGeneration: 0, requestId },
      },
    ]);
    expect(proAudits).toContainEqual({
      action: 'room.delete',
      result: 'authorized',
      roomCode,
      roomGeneration: 0,
    });

    proRoomStatus = 'decommissioned';
    const completed = await appWorker.fetch(deleteRequest(adminHeaders), env);
    expect(completed.status).toBe(200);
    expect(await completed.json()).toMatchObject({
      ok: true,
      roomCode,
      roomGeneration: 0,
      status: 'decommissioned',
    });
    expect(registryRows.get(roomCode)).toMatchObject({
      label: 'Decommissioned PRO room',
      status: 'decommissioned',
      activation_state: 'unactivated',
      room_generation: 0,
    });
    expect(generationHistory.get(`${roomCode}:0`)).toMatchObject({
      room_code: roomCode,
      room_generation: 0,
      status: 'decommissioned',
      request_id: requestId,
    });

    const completedReplay = await appWorker.fetch(deleteRequest(adminHeaders), env);
    expect(completedReplay.status).toBe(200);
    expect((await completedReplay.json()) as { status?: string }).toMatchObject({
      status: 'decommissioned',
    });

    const provisionCallCount = proRoomCalls.filter(
      (call) => call.pathname === '/internal/admin/provision',
    ).length;
    const blockedReregister = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode, label: 'Recreated room' }),
      }),
      env,
    );
    expect(blockedReregister.status).toBe(503);
    expect(await blockedReregister.json()).toEqual({
      error: 'PRO_ROOM_GENERATION_CUTOVER_NOT_READY',
    });
    expect(registryRows.get(roomCode)).toMatchObject({
      status: 'decommissioned',
      room_generation: 0,
    });
    expect(
      proRoomCalls.filter((call) => call.pathname === '/internal/admin/provision'),
    ).toHaveLength(provisionCallCount);
    expect(proAudits).toContainEqual({
      action: 'room.register',
      result: 'generation_cutover_not_ready',
      roomCode,
      roomGeneration: 0,
    });

    generationCutoverStatus = 'ready';
    disableCutoverAfterNextRead = true;
    const cutoverRace = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode, label: 'Recreated room' }),
      }),
      env,
    );
    expect(cutoverRace.status).toBe(503);
    expect(await cutoverRace.json()).toEqual({
      error: 'PRO_ROOM_GENERATION_CUTOVER_NOT_READY',
    });
    expect(registryRows.get(roomCode)).toMatchObject({
      status: 'decommissioned',
      room_generation: 0,
    });

    generationCutoverStatus = 'ready';
    const reregister = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode, label: 'Recreated room' }),
      }),
      env,
    );
    expect(reregister.status).toBe(201);
    expect(await reregister.json()).toMatchObject({
      room: {
        roomCode,
        roomGeneration: 1,
        label: 'Recreated room',
        status: 'registered',
        activationState: 'unactivated',
      },
    });
    expect(registryRows.get(roomCode)).toMatchObject({
      label: 'Recreated room',
      status: 'registered',
      activation_state: 'unactivated',
      room_generation: 1,
    });
    expect(
      proRoomCalls.filter((call) => call.pathname === '/internal/admin/provision'),
    ).toHaveLength(provisionCallCount + 1);
    expect(proRoomCalls.at(-1)).toEqual({
      objectName: `${roomCode}:generation:1`,
      pathname: '/internal/admin/provision',
      roomCodeHeader: roomCode,
      roomGenerationHeader: '1',
      body: null,
    });
    expect(proAudits).toContainEqual({
      action: 'room.register',
      result: 'recreated',
      roomCode,
      roomGeneration: 1,
    });

    const callCountAfterReuse = proRoomCalls.length;
    const staleAdminRequests = [
      new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}/activation-claim`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}/owner-recovery-claim`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0 }),
      }),
      new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}/state`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomGeneration: 0, status: 'suspended' }),
      }),
      deleteRequest(adminHeaders),
    ];
    for (const staleRequest of staleAdminRequests) {
      const staleResponse = await appWorker.fetch(staleRequest, env);
      expect(staleResponse.status).toBe(409);
      expect(await staleResponse.json()).toEqual({
        error: 'PRO_ROOM_GENERATION_MISMATCH',
      });
    }
    expect(proRoomCalls).toHaveLength(callCountAfterReuse);
    expect(registryRows.get(roomCode)).toMatchObject({
      room_generation: 1,
      status: 'registered',
    });

    // Simulate out-of-band pointer loss while immutable allocation/history
    // evidence survives. Registration must not silently mint generation zero
    // (or infer max(history)+1); the operator gets an explicit repair fence and
    // no Durable Object provisioning request is made.
    registryRows.delete(roomCode);
    const callCountBeforeRepairFence = proRoomCalls.length;
    const missingPointer = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomCode, label: 'Must not auto-repair' }),
      }),
      env,
    );
    expect(missingPointer.status).toBe(409);
    expect(await missingPointer.json()).toEqual({
      error: 'PRO_ROOM_REGISTRY_REPAIR_REQUIRED',
    });
    expect(registryRows.has(roomCode)).toBe(false);
    expect(proRoomCalls).toHaveLength(callCountBeforeRepairFence);
    expect(proAudits).toContainEqual({
      action: 'room.register',
      result: 'registry_repair_required',
      roomCode,
      roomGeneration: 0,
    });
  });

  it('keeps /admin unindexed and no-store cached', async () => {
    const response = await appWorker.fetch(new Request('https://musixquare.com/admin'), {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
    });
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain(`/admin.css?v=${PRODUCT_VERSION}`);
    expect(html).toContain(`/clearable-editors.js?v=${PRODUCT_VERSION}`);
    expect(html).toContain(`/admin.js?v=${PRODUCT_VERSION}`);
    expect(html.indexOf('/clearable-editors.js')).toBeLessThan(html.indexOf('/admin.js'));
    expect(html).toContain(`data-admin-asset-version="${PRODUCT_VERSION}"`);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('window.__MXQR_ADMIN_SCRIPT_VERSION__');
    expect(html).toContain('a cold edge isolate can briefly admit traffic');
    expect(html).toContain('Use a pre-Worker edge/deployment control');
    expect(html).toContain('data-admin-tab="pro-rooms"');
    expect(html).toContain('data-pro-room-form');
    expect(html).toContain('Reusing a deleted number creates a new, isolated room.');
    expect(html).not.toContain('Reserve a permanent room number');
    // The shared font sheets come before admin.css, rest.css after the scripts.
    expect(publicFontLinkProblems(html, { rest: 'body' })).toEqual([]);
    for (const style of inlineStyles(html)) expect(publicFontCssProblems(style)).toEqual([]);
    expect(html.indexOf('/web-fonts/stacks.css')).toBeLessThan(html.indexOf('/admin.css'));
    expect(html).not.toMatch(/pretendard/iu);
  });

  it('forces admin assets through no-store browser and CDN caching', async () => {
    const assetFetch = vi.fn(
      async () =>
        new Response('admin asset', {
          headers: { 'Cache-Control': 'public, max-age=86400' },
        }),
    );
    const env = { ASSETS: { fetch: assetFetch } };

    for (const path of [
      '/admin.js?v=8.4.70',
      '/admin.css?v=8.4.70',
      '/clearable-editors.js?v=8.4.70',
    ]) {
      const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
      expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
      expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    }
    expect(assetFetch).toHaveBeenCalledTimes(3);
  });

  it('permanently retires every address of the removed UI kit before public routing', async () => {
    const aliases = [
      '/ui_kits',
      '/ui_kits/',
      '/ui_kits/app',
      '/ui_kits/app/index.html',
      '/designsystem/ui_kits',
      '/designsystem/ui_kits/',
      '/designsystem/ui_kits/app/index.html',
      '/DESIGNSYSTEM/UI_KITS/APP',
    ];

    for (const method of ['GET', 'HEAD'] as const) {
      for (const path of aliases) {
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com${path}`, {
            method,
            headers: { Accept: 'text/html,application/xhtml+xml' },
          }),
          {},
        );
        expect(response.status, `${method} ${path}`).toBe(410);
        expect(response.headers.get('Cache-Control'), `${method} ${path}`).toBe('no-store');
        expect(response.headers.get('X-Robots-Tag'), `${method} ${path}`).toBe('noindex, nofollow');
        expect(response.headers.get('Content-Security-Policy'), `${method} ${path}`).toBeTruthy();
        expect(await response.text(), `${method} ${path}`).toBe(method === 'HEAD' ? '' : 'Gone');
      }
    }
  });
});

describe('Cloudflare app worker Developer API key administration', () => {
  type DeveloperKeyRow = {
    key_id: string;
    room_code: string;
    room_generation: number;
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

  function createDeveloperApiAdminEnv(
    options: {
      roomStatus?: string;
      roomGeneration?: number;
      simulateConcurrentIssue?: boolean;
      developerAuthorityEpoch?: number;
      advanceAuthorityEpochAfterIssue?: boolean;
    } = {},
  ) {
    const now = Date.now();
    const registryRows = new Map([
      [
        '000001',
        {
          room_code: '000001',
          label: 'Friends & Family',
          status: options.roomStatus || 'registered',
          suspension_reason: options.roomStatus === 'suspended' ? 'operator_suspended' : null,
          activation_state: 'active',
          room_generation: options.roomGeneration ?? 0,
          created_at: now - 1_000,
          updated_at: now - 1_000,
        },
      ],
    ]);
    const registryDb = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/INSERT OR IGNORE INTO mxqr_pro_room_registry/i.test(sql)) {
            const [roomCode, label, createdAt] = values as [string, string, number];
            if (!registryRows.has(roomCode)) {
              registryRows.set(roomCode, {
                room_code: roomCode,
                label,
                status: 'registered',
                suspension_reason: null,
                activation_state: 'unactivated',
                room_generation: 0,
                created_at: createdAt,
                updated_at: createdAt,
              });
              return { meta: { changes: 1 } };
            }
          }
          if (/UPDATE mxqr_pro_room_registry/i.test(sql)) {
            const roomCode = String(values[0]);
            const row = registryRows.get(roomCode);
            if (
              row &&
              (!/room_generation = \?2/i.test(sql) || row.room_generation === Number(values[1]))
            ) {
              if (/SET status = 'suspended'/i.test(sql)) {
                row.status = 'suspended';
                row.suspension_reason = String(values[2]);
                row.activation_state = 'active';
                row.updated_at = Number(values[3]);
              } else if (/SET status = 'registered'/i.test(sql)) {
                row.status = 'registered';
                row.suspension_reason = null;
                row.activation_state = String(values[2]);
                row.updated_at = Number(values[3]);
              } else if (/SET status = \?3/i.test(sql)) {
                row.status = String(values[2]);
                row.suspension_reason = values[3] == null ? null : String(values[3]);
                row.activation_state = String(values[4]);
                row.updated_at = Number(values[5]);
              }
              return { meta: { changes: 1 } };
            }
          }
          return { meta: { changes: 0 } };
        };
        return {
          run: vi.fn(async () => executeRun()),
          all: vi.fn(async () => ({ results: [{ name: 'room_generation' }] })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => executeRun(...values)),
            first: vi.fn(async () => registryRows.get(String(values[0])) || null),
            all: vi.fn(async () => ({ results: [...registryRows.values()] })),
          })),
        };
      }),
    };

    const keyRows = new Map<string, DeveloperKeyRow>();
    const audits: Array<{
      actorId: string;
      action: string;
      result: string;
      keyId: string;
      roomCode: string;
      roomGeneration: number;
      createdAt: number;
    }> = [];
    let failAudit = false;
    let simulateConcurrentIssue = options.simulateConcurrentIssue === true;
    let developerAuthorityEpoch = options.developerAuthorityEpoch ?? 0;

    const developerDb = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/SET status = 'revoked',\s+revoked_at = expires_at/i.test(sql)) {
            const [roomCode, roomGeneration, timestamp] = values as [string, number, number];
            const triggerCompatibleUpdate =
              /updated_at = CASE\s+WHEN updated_at > expires_at THEN updated_at\s+ELSE expires_at\s+END/i.test(
                sql,
              );
            let changes = 0;
            for (const row of keyRows.values()) {
              if (
                row.room_code === roomCode &&
                row.room_generation === roomGeneration &&
                row.status === 'active' &&
                row.expires_at <= timestamp
              ) {
                row.status = 'revoked';
                row.revoked_at = row.expires_at;
                row.updated_at = triggerCompatibleUpdate
                  ? Math.max(row.updated_at, row.expires_at)
                  : timestamp;
                if (
                  triggerCompatibleUpdate &&
                  !audits.some(
                    (entry) => entry.keyId === row.key_id && entry.action === 'key.expire',
                  )
                ) {
                  audits.push({
                    actorId: 'system:expiry',
                    action: 'key.expire',
                    result: 'expired',
                    keyId: row.key_id,
                    roomCode: row.room_code,
                    roomGeneration: row.room_generation,
                    createdAt: row.expires_at,
                  });
                }
                changes += 1;
              }
            }
            return { meta: { changes } };
          }
          if (/INSERT INTO mxqr_developer_api_keys/i.test(sql)) {
            const [
              keyId,
              roomCode,
              roomGeneration,
              authorityEpoch,
              label,
              digest,
              scopeMask,
              createdAt,
              expiresAt,
            ] = values as [string, string, number, number, string, string, number, number, number];
            const concurrentRow: DeveloperKeyRow = {
              key_id: keyId,
              room_code: roomCode,
              room_generation: roomGeneration,
              authority_epoch: authorityEpoch,
              label,
              secret_digest: digest,
              digest_version: 1,
              scope_mask: scopeMask,
              status: 'active',
              created_at: createdAt,
              updated_at: createdAt,
              expires_at: expiresAt,
              revoked_at: null,
              last_used_hour: null,
            };
            if (simulateConcurrentIssue) {
              simulateConcurrentIssue = false;
              const error = new Error('duplicate key id') as Error & {
                concurrentRow?: DeveloperKeyRow;
              };
              error.concurrentRow = concurrentRow;
              throw error;
            }
            const activeCount = [...keyRows.values()].filter(
              (row) =>
                row.room_code === roomCode &&
                row.room_generation === roomGeneration &&
                row.status === 'active',
            ).length;
            if (activeCount >= 3) throw new Error('developer_api_active_key_limit');
            if (keyRows.has(keyId)) throw new Error('duplicate key id');
            keyRows.set(keyId, concurrentRow);
            if (options.advanceAuthorityEpochAfterIssue) developerAuthorityEpoch += 1;
            return { meta: { changes: 1 } };
          }
          if (
            /INSERT(?: OR IGNORE)? INTO mxqr_developer_api_admin_audit/i.test(sql) &&
            /SELECT \?1, 'key\.issue', 'issued'/i.test(sql)
          ) {
            if (failAudit) throw new Error('audit unavailable');
            const [actorId, keyId, roomCode, roomGeneration, digest, createdAt, auditAt] =
              values as [string, string, string, number, string, number, number];
            const row = keyRows.get(keyId);
            if (
              !row ||
              row.room_code !== roomCode ||
              row.room_generation !== roomGeneration ||
              row.secret_digest !== digest ||
              row.status !== 'active' ||
              row.created_at !== createdAt
            ) {
              return { meta: { changes: 0 } };
            }
            audits.push({
              actorId,
              action: 'key.issue',
              result: 'issued',
              keyId,
              roomCode,
              roomGeneration,
              createdAt: auditAt,
            });
            return { meta: { changes: 1 } };
          }
          if (/INSERT(?: OR IGNORE)? INTO mxqr_developer_api_admin_audit/i.test(sql)) {
            if (failAudit) throw new Error('audit unavailable');
            const [actorId, action, result, keyId, roomCode, roomGeneration, createdAt] =
              values as [string, string, string, string, string, number, number];
            audits.push({
              actorId,
              action,
              result,
              keyId,
              roomCode,
              roomGeneration,
              createdAt,
            });
            return { meta: { changes: 1 } };
          }
          if (/DELETE FROM mxqr_developer_api_keys/i.test(sql)) {
            const [keyId, roomCode, roomGeneration, digest] = values as [
              string,
              string,
              number,
              string,
            ];
            const row = keyRows.get(keyId);
            if (
              row?.room_code === roomCode &&
              row.room_generation === roomGeneration &&
              row.secret_digest === digest
            ) {
              keyRows.delete(keyId);
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (
            /SET status = 'revoked', revoked_at = \?4/i.test(sql) &&
            /expires_at > \?4/i.test(sql)
          ) {
            const [roomCode, roomGeneration, keyId, timestamp] = values as [
              string,
              number,
              string,
              number,
            ];
            const row = keyRows.get(keyId);
            if (
              row?.room_code === roomCode &&
              row.room_generation === roomGeneration &&
              row.status === 'active' &&
              row.expires_at > timestamp
            ) {
              row.status = 'revoked';
              row.revoked_at = timestamp;
              row.updated_at = timestamp;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (/SET status = 'active', revoked_at = NULL/i.test(sql)) {
            const [roomCode, roomGeneration, keyId, timestamp] = values as [
              string,
              number,
              string,
              number,
            ];
            const row = keyRows.get(keyId);
            if (
              row?.room_code === roomCode &&
              row.room_generation === roomGeneration &&
              row.status === 'revoked' &&
              row.revoked_at === timestamp
            ) {
              row.status = 'active';
              row.revoked_at = null;
              row.updated_at = timestamp;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          return { meta: { changes: 0 } };
        };
        const bound = (...values: unknown[]) => ({
          run: vi.fn(async () => executeRun(...values)),
          first: vi.fn(async () => {
            const [roomCode, roomGeneration, keyId] = values as [string, number, string];
            const row = keyRows.get(keyId);
            return row?.room_code === roomCode && row.room_generation === roomGeneration
              ? { ...row }
              : null;
          }),
          all: vi.fn(async () => {
            const roomCode = String(values[0]);
            const roomGeneration = Number(values[1]);
            return {
              results: [...keyRows.values()]
                .filter(
                  (row) => row.room_code === roomCode && row.room_generation === roomGeneration,
                )
                .sort((left, right) => right.created_at - left.created_at)
                .map((row) => ({ ...row })),
            };
          }),
        });
        return { bind: vi.fn(bound), run: vi.fn(async () => executeRun()) };
      }),
      batch: vi.fn(async (statements: Array<{ run: () => Promise<unknown> }>) => {
        const rowSnapshot = new Map(
          [...keyRows.entries()].map(([key, value]) => [key, { ...value }] as const),
        );
        const auditCount = audits.length;
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          return results;
        } catch (error) {
          keyRows.clear();
          for (const [key, value] of rowSnapshot) keyRows.set(key, value);
          audits.splice(auditCount);
          const concurrentRow = (error as Error & { concurrentRow?: DeveloperKeyRow })
            .concurrentRow;
          if (concurrentRow) keyRows.set(concurrentRow.key_id, concurrentRow);
          throw error;
        }
      }),
    };

    return {
      env: {
        MXQR_ADMIN_PASSWORD: 'admin-password-strong',
        MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
        MXQR_DEVELOPER_API_KEY_PEPPER: 'developer-api-test-pepper-at-least-32',
        MUSIXQUARE_ADMIN_DB: registryDb,
        DEVELOPER_API_DB: developerDb,
        PRO_ROOM_ADMIN_ROOMS: {
          idFromName: vi.fn((roomCode: string) => roomCode),
          get: vi.fn((objectName: string) => ({
            fetch: vi.fn(async (request: Request) => {
              const roomCode = request.headers.get('x-mxqr-pro-room-code') || '';
              const roomGeneration = Number(
                request.headers.get('x-mxqr-pro-room-generation') ?? '0',
              );
              expect(objectName).toBe(`${roomCode}:generation:${roomGeneration}`);
              const row = registryRows.get(roomCode);
              if (!row) return Response.json({ error: 'ROOM_NOT_FOUND' }, { status: 404 });
              const status =
                row.status === 'suspended'
                  ? 'suspended'
                  : row.activation_state === 'active'
                    ? 'active'
                    : 'unactivated';
              if (new URL(request.url).pathname === '/internal/admin/status/project') {
                return projectCanonicalAdminStatusFixture(
                  request,
                  registryDb,
                  status,
                  row.suspension_reason ?? null,
                );
              }
              expect(new URL(request.url).pathname).toBe('/internal/admin/status');
              return Response.json({
                roomCode,
                roomGeneration,
                provisioned: true,
                status,
                suspensionReason: status === 'suspended' ? 'operator_suspended' : null,
                developerAuthorityEpoch,
              });
            }),
          })),
        },
      },
      keyRows,
      audits,
      registryRows,
      setFailAudit(value: boolean) {
        failAudit = value;
      },
      setDeveloperAuthorityEpoch(value: number) {
        developerAuthorityEpoch = value;
      },
    };
  }

  async function loginDeveloperApiAdmin(env: Record<string, unknown>) {
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.94' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    expect(login.status).toBe(200);
    return (login.headers.get('Set-Cookie') || '').split(';')[0];
  }

  function issueDeveloperApiKeyRequest(
    cookie: string,
    body: unknown,
    requestId = crypto.randomUUID(),
    roomGeneration = 0,
    roomCode = '000001',
  ) {
    const requestBody =
      body && typeof body === 'object' && !Array.isArray(body)
        ? { ...body, roomGeneration, requestId }
        : body;
    return new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}/api-keys`, {
      method: 'POST',
      headers: adminMutationHeaders({
        Cookie: cookie,
        'Cf-Access-Authenticated-User-Email': 'operator@example.com',
      }),
      body: JSON.stringify(requestBody),
    });
  }

  function revokeDeveloperApiKeyRequest(
    cookie: string,
    roomCode: string,
    keyId: string,
    roomGeneration = 0,
  ) {
    return new Request(`https://musixquare.com/api/admin/pro-rooms/${roomCode}/api-keys/${keyId}`, {
      method: 'DELETE',
      headers: adminMutationHeaders({ Cookie: cookie }),
      body: JSON.stringify({ roomGeneration }),
    });
  }

  it('requires admin auth and strictly validates room-bound key issuance', async () => {
    const { env, keyRows, registryRows } = createDeveloperApiAdminEnv();
    const unauthenticated = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000001/api-keys'),
      env,
    );
    expect(unauthenticated.status).toBe(401);
    expect(keyRows.size).toBe(0);

    const cookie = await loginDeveloperApiAdmin(env);
    for (const invalidBody of [
      { label: '', scopes: ['room:read'] },
      { label: 'Bot', days: 0, scopes: ['room:read'] },
      { label: 'Bot', days: 366, scopes: ['room:read'] },
      { label: 'Bot', scopes: ['room:read', 'room:read'] },
      { label: 'Bot', scopes: ['unknown:scope'] },
      { label: 'Bot', scopes: ['room:read'], extra: true },
    ]) {
      const response = await appWorker.fetch(issueDeveloperApiKeyRequest(cookie, invalidBody), env);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'INVALID_REQUEST' });
    }

    const missingRoom = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000009/api-keys', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(missingRoom.status).toBe(404);

    registryRows.get('000001')!.status = 'suspended';
    registryRows.get('000001')!.suspension_reason = 'operator_suspended';
    const suspended = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, { label: 'Bot', scopes: ['room:read'] }),
      env,
    );
    expect(suspended.status).toBe(409);
    expect(await suspended.json()).toEqual({ error: 'PRO_ROOM_SUSPENDED' });
    expect(keyRows.size).toBe(0);
  });

  it.each(['decommissioning', 'decommissioned'])(
    'gives and changes no key of a %s room',
    async (status) => {
      const { env, keyRows, audits, registryRows } = createDeveloperApiAdminEnv();
      const cookie = await loginDeveloperApiAdmin(env);
      const issue = () =>
        appWorker.fetch(
          issueDeveloperApiKeyRequest(cookie, { label: 'Bot', scopes: ['room:read'] }),
          env,
        );
      expect((await issue()).status).toBe(201);
      const [keyId] = keyRows.keys();
      const before = structuredClone([[...keyRows], audits]);

      registryRows.get('000001')!.status = status;
      for (const response of [
        await issue(),
        await appWorker.fetch(revokeDeveloperApiKeyRequest(cookie, '000001', keyId!), env),
        await appWorker.fetch(
          new Request('https://musixquare.com/api/admin/pro-rooms/000001/api-keys', {
            headers: { Cookie: cookie },
          }),
          env,
        ),
      ]) {
        expect(response.status).toBe(410);
        expect(await response.json()).toEqual({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' });
      }
      expect([[...keyRows], audits]).toEqual(before);
    },
  );

  it('issues a one-time secret, preserves exact v1 digest, and lists no secret material', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-18T12:00:00.000Z'));
    const { env, keyRows, audits, registryRows } = createDeveloperApiAdminEnv();
    const cookie = await loginDeveloperApiAdmin(env);
    const requestId = crypto.randomUUID();
    const issueBody = {
      label: 'Friend bot',
      scopes: ['room:read', 'queue:write', 'effects:control'],
    };
    const response = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, issueBody, requestId),
      env,
    );
    const payload = (await response.json()) as {
      roomCode: string;
      roomGeneration: number;
      apiKey: string;
      key: {
        keyId: string;
        roomGeneration: number;
        scopes: string[];
        status: string;
        expiresAt: number;
      };
    };
    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(payload.roomCode).toBe('000001');
    expect(payload.roomGeneration).toBe(0);
    expect(payload.apiKey).toMatch(/^mxqr_live_[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/);
    expect(payload.key).toMatchObject({
      keyId: expect.stringMatching(/^[A-Za-z0-9_-]{16}$/),
      roomGeneration: 0,
      scopes: ['room:read', 'queue:write', 'effects:control'],
      status: 'active',
      expiresAt: Date.now() + 90 * 86_400_000,
    });

    const [, keyMaterial] = payload.apiKey.split('mxqr_live_');
    const [keyId, secret] = keyMaterial.split('.');
    // Replaying an issue request across builds must yield the same key pair.
    const material = (purpose: string) =>
      createHmac('sha256', String(env.MXQR_DEVELOPER_API_KEY_PEPPER))
        .update([purpose, '000001', '0', requestId].join('\u0000'))
        .digest('base64url');
    expect(keyId).toBe(material('mxqr-developer-api-admin-issue-id:v2').slice(0, 16));
    expect(secret).toBe(material('mxqr-developer-api-admin-issue-secret:v2'));
    const stored = keyRows.get(keyId)!;
    expect(stored.room_code).toBe('000001');
    expect(stored.secret_digest).toBe(
      await deriveDeveloperApiKeyDigest(String(env.MXQR_DEVELOPER_API_KEY_PEPPER), keyId, secret),
    );
    expect(stored.scope_mask).toBe(1 | 16 | 128);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'key.issue',
      result: 'issued',
      keyId,
      roomCode: '000001',
      roomGeneration: 0,
    });
    expect(audits[0].actorId).toMatch(/^admin_[A-Za-z0-9_-]{32}$/);
    expect(JSON.stringify(audits)).not.toContain('operator@example.com');
    expect(JSON.stringify(audits)).not.toContain(secret);

    const replay = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, issueBody, requestId),
      env,
    );
    const replayedPayload = (await replay.json()) as { apiKey?: string };
    expect(replay.status).toBe(200);
    expect(replayedPayload.apiKey).toBe(payload.apiKey);
    expect(keyRows.size).toBe(1);
    expect(audits).toHaveLength(1);

    registryRows.get('000001')!.status = 'suspended';
    registryRows.get('000001')!.suspension_reason = 'operator_suspended';
    const suspendedReplay = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, issueBody, requestId),
      env,
    );
    expect(suspendedReplay.status).toBe(409);
    await expect(suspendedReplay.json()).resolves.toEqual({ error: 'PRO_ROOM_NOT_READY' });

    const conflict = await appWorker.fetch(
      issueDeveloperApiKeyRequest(
        cookie,
        { ...issueBody, label: 'Changed integration' },
        requestId,
      ),
      env,
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: 'DEVELOPER_API_IDEMPOTENCY_CONFLICT' });
    expect(keyRows.size).toBe(1);

    const expiryConflict = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, { ...issueBody, days: 30 }, requestId),
      env,
    );
    expect(expiryConflict.status).toBe(409);
    expect(await expiryConflict.json()).toEqual({
      error: 'DEVELOPER_API_IDEMPOTENCY_CONFLICT',
    });

    const list = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000001/api-keys', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    const listText = await list.text();
    const listed = JSON.parse(listText) as {
      roomCode: string;
      maxActiveKeys: number;
      keys: Array<{ keyId: string; scopes: string[]; status: string }>;
    };
    expect(list.status).toBe(200);
    expect(listed).toMatchObject({
      roomCode: '000001',
      roomGeneration: 0,
      maxActiveKeys: 3,
      keys: [{ keyId, scopes: ['room:read', 'queue:write', 'effects:control'], status: 'active' }],
    });
    expect(listText).not.toContain(payload.apiKey);
    expect(listText).not.toContain(secret);
    expect(listText).not.toContain(stored.secret_digest);
    expect(listText).not.toContain('secret_digest');
  });

  it('issues a No expiry key in the Developer API smoke room 000001 and in no other room', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T00:00:00.000Z'));
    // No expiry is 36,525 days (100 years): the schema keeps expires_at later
    // than created_at, so a key always has an expiry.
    const noExpiryDays = 36_525;
    const dayMs = 86_400_000;
    const { env, keyRows, audits, registryRows } = createDeveloperApiAdminEnv();
    registryRows.set('000002', {
      ...registryRows.get('000001')!,
      room_code: '000002',
      label: 'Cafe room',
    });
    let cookie = await loginDeveloperApiAdmin(env);
    const issueBody = { label: 'Release smoke', days: noExpiryDays, scopes: ['room:read'] };

    // Every other room keeps the 1 to 365 day limit.
    const otherRoom = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, issueBody, crypto.randomUUID(), 0, '000002'),
      env,
    );
    expect(otherRoom.status).toBe(400);
    await expect(otherRoom.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    const otherRoomYear = await appWorker.fetch(
      issueDeveloperApiKeyRequest(
        cookie,
        { ...issueBody, label: 'Cafe bot', days: 365 },
        crypto.randomUUID(),
        0,
        '000002',
      ),
      env,
    );
    expect(otherRoomYear.status).toBe(201);

    // The smoke room accepts that one value, not any lifetime past 365 days.
    for (const days of [366, noExpiryDays - 1, noExpiryDays + 1]) {
      const response = await appWorker.fetch(
        issueDeveloperApiKeyRequest(cookie, { ...issueBody, days }),
        env,
      );
      expect(response.status, String(days)).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    }

    const requestId = crypto.randomUUID();
    const issued = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, issueBody, requestId),
      env,
    );
    const payload = (await issued.json()) as {
      apiKey: string;
      key: { keyId: string; status: string; createdAt: number; expiresAt: number };
    };
    expect(issued.status).toBe(201);
    const expiresAt = Date.now() + noExpiryDays * dayMs;
    expect(Number.isSafeInteger(expiresAt)).toBe(true);
    expect(new Date(expiresAt).toISOString()).toBe('2126-11-28T00:00:00.000Z');
    expect(payload.key).toMatchObject({ status: 'active', createdAt: Date.now(), expiresAt });
    expect(keyRows.get(payload.key.keyId)).toMatchObject({
      room_code: '000001',
      created_at: Date.now(),
      expires_at: expiresAt,
    });

    // The requestId replay and the room generation checks still hold.
    const replay = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, issueBody, requestId),
      env,
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ apiKey: payload.apiKey });
    const lifetimeConflict = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, { ...issueBody, days: 365 }, requestId),
      env,
    );
    expect(lifetimeConflict.status).toBe(409);
    await expect(lifetimeConflict.json()).resolves.toEqual({
      error: 'DEVELOPER_API_IDEMPOTENCY_CONFLICT',
    });
    const staleGeneration = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, issueBody, crypto.randomUUID(), 1),
      env,
    );
    expect(staleGeneration.status).toBe(409);
    await expect(staleGeneration.json()).resolves.toEqual({
      error: 'PRO_ROOM_GENERATION_MISMATCH',
    });
    expect(keyRows.size).toBe(2);
    expect(audits.filter(({ action }) => action === 'key.issue')).toHaveLength(2);

    // A year and a day later the 365-day key has expired and the smoke key has not.
    vi.setSystemTime(Date.now() + 366 * dayMs);
    cookie = await loginDeveloperApiAdmin(env);
    const smokeRoomList = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000001/api-keys', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    await expect(smokeRoomList.json()).resolves.toMatchObject({
      keys: [{ keyId: payload.key.keyId, status: 'active', expiresAt }],
    });
    const otherRoomList = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000002/api-keys', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    await expect(otherRoomList.json()).resolves.toMatchObject({ keys: [{ status: 'expired' }] });
  });

  it('issues the CLI key at the current canonical owner epoch and recovers a lost response', async () => {
    const { env, keyRows, audits } = createDeveloperApiAdminEnv({
      roomGeneration: 7,
      developerAuthorityEpoch: 4,
    });
    const cookie = await loginDeveloperApiAdmin(env);
    let output = '';
    let posts = 0;
    const directD1 = vi.fn(() => []);
    const issued = await runDeveloperApiKeyCli({
      argv: ['issue', '--room', '000001', '--label', 'CLI canonical owner', '--days', '30'],
      env: {
        CF_ACCESS_CLIENT_ID: 'fixture-access-id',
        CF_ACCESS_CLIENT_SECRET: 'fixture-access-secret',
        MXQR_ADMIN_SESSION_COOKIE: cookie,
      },
      execute: directD1,
      fetcher: async (input, init) => {
        const response = await appWorker.fetch(new Request(String(input), init), env);
        if (init?.method === 'POST' && ++posts === 1) {
          expect(response.status).toBe(201);
          await response.body?.cancel();
          throw new TypeError('simulated response loss after canonical commit');
        }
        return response;
      },
      stdout: {
        write: (value) => {
          output += value;
        },
      },
    });
    expect(directD1).not.toHaveBeenCalled();
    expect(posts).toBe(2);
    expect(keyRows.size).toBe(1);
    expect(keyRows.get(issued.keyId)).toMatchObject({ room_generation: 7, authority_epoch: 4 });
    expect(audits).toHaveLength(1);
    expect(JSON.parse(output).apiKey).toBe(issued.apiKey);
    expect(output.split(issued.apiKey)).toHaveLength(2);
  });

  it('never exposes a key when owner authority advances across issuance or replay', async () => {
    const raced = createDeveloperApiAdminEnv({ advanceAuthorityEpochAfterIssue: true });
    const racedCookie = await loginDeveloperApiAdmin(raced.env);
    const racedResponse = await appWorker.fetch(
      issueDeveloperApiKeyRequest(
        racedCookie,
        { label: 'Raced owner key', scopes: ['room:read'] },
        crypto.randomUUID(),
      ),
      raced.env,
    );
    expect(racedResponse.status).toBe(409);
    await expect(racedResponse.json()).resolves.toEqual({
      error: 'DEVELOPER_API_AUTHORITY_CHANGED',
    });
    expect(raced.keyRows.size).toBe(0);
    expect(raced.audits.map(({ action, result }) => ({ action, result }))).toEqual([
      { action: 'key.issue', result: 'issued' },
      { action: 'key.issue', result: 'authority_changed' },
    ]);

    const replayed = createDeveloperApiAdminEnv({ developerAuthorityEpoch: 4 });
    const replayCookie = await loginDeveloperApiAdmin(replayed.env);
    const requestId = crypto.randomUUID();
    const body = { label: 'Replay-bound key', scopes: ['room:read'] };
    const issued = await appWorker.fetch(
      issueDeveloperApiKeyRequest(replayCookie, body, requestId),
      replayed.env,
    );
    expect(issued.status).toBe(201);
    const issuedPayload = (await issued.json()) as { apiKey: string };
    expect(issuedPayload.apiKey).toMatch(/^mxqr_live_/);
    replayed.setDeveloperAuthorityEpoch(5);

    const staleReplay = await appWorker.fetch(
      issueDeveloperApiKeyRequest(replayCookie, body, requestId),
      replayed.env,
    );
    expect(staleReplay.status).toBe(409);
    await expect(staleReplay.json()).resolves.toEqual({
      error: 'DEVELOPER_API_AUTHORITY_CHANGED',
    });
    expect(replayed.keyRows.size).toBe(0);
    expect(replayed.audits.at(-1)).toMatchObject({
      action: 'key.issue',
      result: 'authority_changed',
    });
  });

  it('recovers the same raw key when an identical issuance wins a concurrent insert race', async () => {
    const { env, keyRows } = createDeveloperApiAdminEnv({ simulateConcurrentIssue: true });
    const cookie = await loginDeveloperApiAdmin(env);
    const response = await appWorker.fetch(
      issueDeveloperApiKeyRequest(
        cookie,
        { label: 'Concurrent bot', days: 180, scopes: ['room:read', 'queue:write'] },
        crypto.randomUUID(),
      ),
      env,
    );
    const payload = (await response.json()) as { apiKey?: string; key?: { status?: string } };

    expect(response.status).toBe(200);
    expect(payload.apiKey).toMatch(/^mxqr_live_[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/);
    expect(payload.key?.status).toBe('active');
    expect(keyRows.size).toBe(1);
  });

  it('isolates recycled-room key administration from every earlier generation', async () => {
    const fixture = createDeveloperApiAdminEnv({ roomGeneration: 1 });
    const cookie = await loginDeveloperApiAdmin(fixture.env);
    const now = Date.now();
    fixture.keyRows.set('LegacyKeyId00001', {
      key_id: 'LegacyKeyId00001',
      room_code: '000001',
      room_generation: 0,
      authority_epoch: 0,
      label: 'Retired integration',
      secret_digest: 'L'.repeat(43),
      digest_version: 1,
      scope_mask: 1,
      status: 'active',
      created_at: now - 2_000,
      updated_at: now - 2_000,
      expires_at: now + 86_400_000,
      revoked_at: null,
      last_used_hour: null,
    });

    const list = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000001/api-keys', {
        headers: { Cookie: cookie },
      }),
      fixture.env,
    );
    expect(list.status).toBe(200);
    await expect(list.json()).resolves.toMatchObject({
      roomCode: '000001',
      roomGeneration: 1,
      keys: [],
    });

    const staleIssue = await appWorker.fetch(
      issueDeveloperApiKeyRequest(
        cookie,
        { label: 'Stale tab', scopes: ['room:read'] },
        crypto.randomUUID(),
        0,
      ),
      fixture.env,
    );
    expect(staleIssue.status).toBe(409);
    await expect(staleIssue.json()).resolves.toEqual({
      error: 'PRO_ROOM_GENERATION_MISMATCH',
    });

    const issued = await appWorker.fetch(
      issueDeveloperApiKeyRequest(
        cookie,
        { label: 'Current integration', scopes: ['room:read'] },
        crypto.randomUUID(),
        1,
      ),
      fixture.env,
    );
    const issuedPayload = (await issued.json()) as {
      roomGeneration?: number;
      key?: { keyId?: string };
    };
    expect(issued.status).toBe(201);
    expect(issuedPayload.roomGeneration).toBe(1);
    const currentKeyId = issuedPayload.key?.keyId || '';
    expect(fixture.keyRows.get(currentKeyId)).toMatchObject({
      room_code: '000001',
      room_generation: 1,
      status: 'active',
    });

    const staleRevoke = await appWorker.fetch(
      revokeDeveloperApiKeyRequest(cookie, '000001', currentKeyId, 0),
      fixture.env,
    );
    expect(staleRevoke.status).toBe(409);
    await expect(staleRevoke.json()).resolves.toEqual({ error: 'PRO_ROOM_GENERATION_MISMATCH' });
    expect(fixture.keyRows.get(currentKeyId)?.status).toBe('active');

    const revoked = await appWorker.fetch(
      revokeDeveloperApiKeyRequest(cookie, '000001', currentKeyId, 1),
      fixture.env,
    );
    expect(revoked.status).toBe(200);
    await expect(revoked.json()).resolves.toMatchObject({
      ok: true,
      roomCode: '000001',
      roomGeneration: 1,
      keyId: currentKeyId,
    });
    expect(fixture.keyRows.get(currentKeyId)?.status).toBe('revoked');
    expect(fixture.keyRows.get('LegacyKeyId00001')?.status).toBe('active');
  });

  it('cleans expired keys, distinguishes list statuses, revokes idempotently, and binds IDs to rooms', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-18T12:00:00.000Z'));
    const { env, keyRows, audits } = createDeveloperApiAdminEnv();
    const cookie = await loginDeveloperApiAdmin(env);
    const base = Date.now() - 10_000;
    keyRows.set('ExpiredKeyId0001', {
      key_id: 'ExpiredKeyId0001',
      room_code: '000001',
      room_generation: 0,
      authority_epoch: 0,
      label: 'Expired bot',
      secret_digest: 'A'.repeat(43),
      digest_version: 1,
      scope_mask: 1 | 2,
      status: 'active',
      created_at: base,
      updated_at: base,
      expires_at: Date.now() - 1,
      revoked_at: null,
      last_used_hour: null,
    });
    keyRows.set('RevokedKeyId0001', {
      key_id: 'RevokedKeyId0001',
      room_code: '000001',
      room_generation: 0,
      authority_epoch: 0,
      label: 'Revoked bot',
      secret_digest: 'B'.repeat(43),
      digest_version: 1,
      scope_mask: 8,
      status: 'revoked',
      created_at: base,
      updated_at: base + 2,
      expires_at: Date.now() + 86_400_000,
      revoked_at: base + 2,
      last_used_hour: base,
    });
    keyRows.set('ActiveKeyId00001', {
      key_id: 'ActiveKeyId00001',
      room_code: '000001',
      room_generation: 0,
      authority_epoch: 0,
      label: 'Active bot',
      secret_digest: 'C'.repeat(43),
      digest_version: 1,
      scope_mask: 64 | 128,
      status: 'active',
      created_at: base + 3,
      updated_at: base + 3,
      expires_at: Date.now() + 86_400_000,
      revoked_at: null,
      last_used_hour: base,
    });

    const probe = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000001/api-keys', {
        method: 'HEAD',
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(probe.status).toBe(200);
    expect(await probe.text()).toBe('');
    expect(keyRows.get('ExpiredKeyId0001')?.status).toBe('active');

    const list = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/pro-rooms/000001/api-keys', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    const payload = (await list.json()) as {
      keys: Array<{ keyId: string; status: string; scopes: string[]; lastUsedAt: number | null }>;
    };
    expect(payload.keys).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keyId: 'ExpiredKeyId0001',
          status: 'expired',
          scopes: ['room:read', 'playback:read'],
        }),
        expect.objectContaining({
          keyId: 'RevokedKeyId0001',
          status: 'revoked',
          scopes: ['queue:read'],
          lastUsedAt: base,
        }),
        expect.objectContaining({
          keyId: 'ActiveKeyId00001',
          status: 'active',
          scopes: ['effects:read', 'effects:control'],
        }),
      ]),
    );
    expect(keyRows.get('ExpiredKeyId0001')).toMatchObject({
      status: 'revoked',
      revoked_at: Date.now() - 1,
      updated_at: Date.now() - 1,
    });
    expect(audits).toContainEqual({
      actorId: 'system:expiry',
      action: 'key.expire',
      result: 'expired',
      keyId: 'ExpiredKeyId0001',
      roomCode: '000001',
      roomGeneration: 0,
      createdAt: Date.now() - 1,
    });

    const wrongRoom = await appWorker.fetch(
      revokeDeveloperApiKeyRequest(cookie, '000000', 'ActiveKeyId00001'),
      env,
    );
    expect(wrongRoom.status).toBe(404);
    expect(await wrongRoom.json()).toEqual({ error: 'DEVELOPER_API_KEY_NOT_FOUND' });

    const revoke = await appWorker.fetch(
      revokeDeveloperApiKeyRequest(cookie, '000001', 'ActiveKeyId00001'),
      env,
    );
    expect(revoke.status).toBe(200);
    expect(await revoke.json()).toEqual({
      ok: true,
      roomCode: '000001',
      roomGeneration: 0,
      keyId: 'ActiveKeyId00001',
    });
    expect(keyRows.get('ActiveKeyId00001')?.status).toBe('revoked');
    expect(audits.at(-1)).toMatchObject({
      action: 'key.revoke',
      result: 'revoked',
      keyId: 'ActiveKeyId00001',
    });

    const repeat = await appWorker.fetch(
      revokeDeveloperApiKeyRequest(cookie, '000001', 'ActiveKeyId00001'),
      env,
    );
    expect(repeat.status).toBe(200);
    expect(audits.filter((entry) => entry.action === 'key.revoke')).toHaveLength(1);
  });

  it('maps the active-key trigger to 409 and never returns a raw key when audit fails', async () => {
    const fixture = createDeveloperApiAdminEnv();
    const cookie = await loginDeveloperApiAdmin(fixture.env);
    const makeRow = (index: number): DeveloperKeyRow => ({
      key_id: `ExistingKey0000${index}`,
      room_code: '000001',
      room_generation: 0,
      authority_epoch: 0,
      label: `Existing ${index}`,
      secret_digest: String(index).repeat(43),
      digest_version: 1,
      scope_mask: 1,
      status: 'active',
      created_at: Date.now() - 1_000,
      updated_at: Date.now() - 1_000,
      expires_at: Date.now() + 86_400_000,
      revoked_at: null,
      last_used_hour: null,
    });
    fixture.keyRows.set('ExistingKey00001', makeRow(1));
    fixture.keyRows.set('ExistingKey00002', makeRow(2));
    fixture.keyRows.set('ExistingKey00003', makeRow(3));
    const limited = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, { label: 'Fourth', scopes: ['room:read'] }),
      fixture.env,
    );
    expect(limited.status).toBe(409);
    expect(await limited.json()).toEqual({ error: 'DEVELOPER_API_ACTIVE_KEY_LIMIT' });

    fixture.keyRows.delete('ExistingKey00003');
    fixture.setFailAudit(true);
    const failedIssue = await appWorker.fetch(
      issueDeveloperApiKeyRequest(cookie, { label: 'No audit', scopes: ['room:read'] }),
      fixture.env,
    );
    const failedText = await failedIssue.text();
    expect(failedIssue.status).toBe(503);
    expect(JSON.parse(failedText)).toEqual({ error: 'DEVELOPER_API_AUDIT_UNAVAILABLE' });
    expect(failedText).not.toContain('mxqr_live_');
    expect(fixture.keyRows.size).toBe(2);
    expect(fixture.audits).toHaveLength(0);

    const before = { ...fixture.keyRows.get('ExistingKey00001')! };
    const failedRevoke = await appWorker.fetch(
      revokeDeveloperApiKeyRequest(cookie, '000001', 'ExistingKey00001'),
      fixture.env,
    );
    expect(failedRevoke.status).toBe(503);
    expect(await failedRevoke.json()).toEqual({ error: 'DEVELOPER_API_AUDIT_UNAVAILABLE' });
    expect(fixture.keyRows.get('ExistingKey00001')).toEqual(before);
  });
});

describe('Cloudflare app worker PRO room facade', () => {
  it('detaches only the exact duplicate legacy owner and safely reconciles a signaling failure', async () => {
    const targetRoomCode = '098108';
    const retainedRoomCode = '020924';
    // Three digits make the text of a completed detach longer than the 50
    // bytes D1 allows in a LIKE pattern.
    const roomGeneration = 120;
    const ownerAccountId = 'acct_0123456789abcdefghijkl';
    const concurrentOwnerAccountId = 'acct_abcdefghijkl0123456789';
    const removalId = 'removal_abcdefghijklmnopqrstuv';

    const sqliteD1 = (database: DatabaseSync) => ({
      prepare(sql: string) {
        return new CentralEntitlementStatement(database.prepare(sql));
      },
      async batch(statements: Array<{ run: () => Promise<unknown> }>) {
        database.exec('BEGIN IMMEDIATE');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          database.exec('COMMIT');
          return results;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      },
    });

    const registryDatabase = new sqlite.DatabaseSync(':memory:');
    registryDatabase.limits.likePatternLength = 50;
    const authDatabase = new sqlite.DatabaseSync(':memory:');
    const developerDatabase = new sqlite.DatabaseSync(':memory:');
    centralEntitlementDatabases.add(registryDatabase);
    centralEntitlementDatabases.add(authDatabase);
    centralEntitlementDatabases.add(developerDatabase);
    const now = Date.now();
    registryDatabase.exec(`
      CREATE TABLE mxqr_pro_room_registry (
        room_code TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        status TEXT NOT NULL,
        suspension_reason TEXT,
        activation_state TEXT NOT NULL,
        room_generation INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO mxqr_pro_room_registry VALUES
        ('${targetRoomCode}', 'Duplicate legacy room', 'registered', NULL, 'active',
         ${roomGeneration}, ${now - 2}, ${now - 2}),
        ('${retainedRoomCode}', 'Retained canonical room', 'registered', NULL, 'active',
         ${roomGeneration}, ${now - 1}, ${now - 1});
    `);
    authDatabase.exec(`
      CREATE TABLE mxqr_account_pro_room_generations (
        account_id TEXT NOT NULL,
        room_code TEXT NOT NULL,
        room_generation INTEGER NOT NULL,
        PRIMARY KEY (account_id, room_code, room_generation)
      );
      INSERT INTO mxqr_account_pro_room_generations VALUES
        ('${ownerAccountId}', '${targetRoomCode}', ${roomGeneration}),
        ('${ownerAccountId}', '${retainedRoomCode}', ${roomGeneration});
    `);
    developerDatabase.exec(`
      CREATE TABLE mxqr_developer_api_keys (
        key_id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        room_generation INTEGER NOT NULL,
        status TEXT NOT NULL,
        revoked_at INTEGER,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE mxqr_developer_api_room_authority_fences (
        room_code TEXT NOT NULL,
        room_generation INTEGER NOT NULL,
        status TEXT NOT NULL,
        reason TEXT NOT NULL,
        fence_digest TEXT NOT NULL,
        fenced_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (room_code, room_generation)
      );
      CREATE TABLE mxqr_developer_api_admin_audit (
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        result TEXT NOT NULL,
        key_id TEXT NOT NULL,
        room_code TEXT NOT NULL,
        room_generation INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (actor_id, action, result, key_id, room_code, room_generation, created_at)
      );
      INSERT INTO mxqr_developer_api_keys VALUES
        ('TargetKey0000001', '${targetRoomCode}', ${roomGeneration}, 'active', NULL, ${now}),
        ('RetainKey0000001', '${retainedRoomCode}', ${roomGeneration}, 'active', NULL, ${now});
    `);

    type OwnerRemoval = {
      accountId: string;
      removalId: string;
      ownerAuthorityEpoch: number;
      fencedCoordinatorEpoch: number;
      projectionAcked: boolean;
    };
    type CanonicalRoom = {
      roomCode: string;
      roomGeneration: number;
      provisioned: true;
      status: 'active' | 'suspended';
      suspensionReason: string | null;
      ownerAccountId: string | null;
      ownerAuthorityEpoch: number;
      ownerAuthorityRemoval: OwnerRemoval | null;
      ownerTransferReconciliation: null;
    };
    const canonicalRooms = new Map<string, CanonicalRoom>([
      [
        targetRoomCode,
        {
          roomCode: targetRoomCode,
          roomGeneration,
          provisioned: true,
          status: 'active',
          suspensionReason: null,
          ownerAccountId,
          ownerAuthorityEpoch: 4,
          ownerAuthorityRemoval: null,
          ownerTransferReconciliation: null,
        },
      ],
      [
        retainedRoomCode,
        {
          roomCode: retainedRoomCode,
          roomGeneration,
          provisioned: true,
          status: 'active',
          suspensionReason: null,
          ownerAccountId,
          ownerAuthorityEpoch: 7,
          ownerAuthorityRemoval: null,
          ownerTransferReconciliation: null,
        },
      ],
    ]);
    const retainedCanonicalBefore = structuredClone(canonicalRooms.get(retainedRoomCode));
    const statusCalls: string[] = [];
    let detachCalls = 0;
    let detachFailuresBeforeApply = 0;
    let ackCalls = 0;
    const adminFetch = vi.fn(async (objectName: string, request: Request) => {
      const roomCode = objectName.slice(0, 6);
      const room = canonicalRooms.get(roomCode);
      expect(room).toBeDefined();
      const pathname = new URL(request.url).pathname;
      if (pathname === '/internal/admin/status/project' && room) {
        return projectCanonicalAdminStatusFixture(
          request,
          centralDb,
          room.status,
          room.suspensionReason,
        );
      }
      if (pathname === '/internal/admin/status') {
        statusCalls.push(roomCode);
        return Response.json({
          ...room,
          ownerAccountLinked: room?.ownerAccountId !== null,
        });
      }
      expect(roomCode).toBe(targetRoomCode);
      if (pathname === '/internal/admin/owner-authority/detach') {
        detachCalls += 1;
        const body = (await request.json()) as Record<string, unknown>;
        expect(body).toEqual({
          accountId: ownerAccountId,
          expectedOwnerAuthorityEpoch: 4,
          roomGeneration,
        });
        if (detachFailuresBeforeApply > 0) {
          detachFailuresBeforeApply -= 1;
          return Response.json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, { status: 503 });
        }
        let changed = false;
        if (room?.ownerAuthorityRemoval === null) {
          changed = true;
          room.status = 'suspended';
          room.suspensionReason = 'ownership_transfer_pending';
          room.ownerAccountId = null;
          room.ownerAuthorityEpoch = 5;
          room.ownerAuthorityRemoval = {
            accountId: ownerAccountId,
            removalId,
            ownerAuthorityEpoch: 5,
            fencedCoordinatorEpoch: 9,
            projectionAcked: false,
          };
        }
        const removal = room?.ownerAuthorityRemoval;
        return Response.json({
          ok: true,
          roomCode: targetRoomCode,
          roomGeneration,
          status: room?.status,
          suspensionReason: room?.suspensionReason,
          previousOwnerAccountId: ownerAccountId,
          expectedOwnerAuthorityEpoch: 4,
          ownerAuthorityEpoch: room?.ownerAuthorityEpoch,
          ownerAuthorityRemoved: true,
          removalId: removal?.removalId,
          removedOwnerAuthorityEpoch: removal?.ownerAuthorityEpoch,
          fencedCoordinatorEpoch: removal?.fencedCoordinatorEpoch,
          projectionAcked: removal?.projectionAcked,
          changed,
          removedSessions: changed ? 1 : 0,
        });
      }
      expect(pathname).toBe('/internal/admin/owner-authority/detach/ack');
      ackCalls += 1;
      const body = (await request.json()) as Record<string, unknown>;
      expect(body).toEqual({
        accountId: ownerAccountId,
        expectedOwnerAuthorityEpoch: 4,
        removalId,
        removedOwnerAuthorityEpoch: 5,
        fencedCoordinatorEpoch: 9,
        roomGeneration,
      });
      const removal = room?.ownerAuthorityRemoval;
      const changed = removal?.projectionAcked !== true;
      if (removal) removal.projectionAcked = true;
      return Response.json({
        ok: true,
        roomCode: targetRoomCode,
        roomGeneration,
        status: room?.status,
        suspensionReason: room?.suspensionReason,
        previousOwnerAccountId: ownerAccountId,
        expectedOwnerAuthorityEpoch: 4,
        ownerAuthorityEpoch: room?.ownerAuthorityEpoch,
        ownerAuthorityRemoved: true,
        removalId,
        removedOwnerAuthorityEpoch: 5,
        fencedCoordinatorEpoch: 9,
        projectionAcked: true,
        changed,
      });
    });

    let signalingAttempts = 0;
    const signalingFetch = vi.fn(async (request: Request) => {
      signalingAttempts += 1;
      const body = (await request.json()) as Record<string, unknown>;
      expect(body).toEqual({
        roomCode: targetRoomCode,
        roomGeneration,
        removalId,
        removedOwnerAuthorityEpoch: 5,
        fencedCoordinatorEpoch: 9,
      });
      if (signalingAttempts === 1) {
        return Response.json({ error: 'SIGNALING_UNAVAILABLE' }, { status: 503 });
      }
      return Response.json({
        ok: true,
        roomCode: targetRoomCode,
        roomGeneration,
        status: 'suspended',
        reason: 'owner_account_deleted',
        fenceStatus: 'installed',
        changed: signalingAttempts === 2,
        removalId,
        removedOwnerAuthorityEpoch: 5,
        fencedCoordinatorEpoch: 9,
        effectiveCoordinatorEpoch: 9,
      });
    });

    const auditFailures = new Map<string, number>();
    const registryDbBase = sqliteD1(registryDatabase);
    const registryDb = {
      ...registryDbBase,
      prepare(sql: string) {
        const statement = registryDbBase.prepare(sql);
        if (!/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) return statement;
        return {
          bind(...values: CentralSqlValue[]) {
            const bound = statement.bind(...values);
            return {
              async run() {
                const action = String(values[1] || '');
                const remaining = auditFailures.get(action) || 0;
                if (remaining > 0) {
                  auditFailures.set(action, remaining - 1);
                  throw new Error(`audit unavailable for ${action}`);
                }
                return bound.run();
              },
            };
          },
        };
      },
    };
    let entitlementPreflightFailures = 0;
    const centralDbBase = withCentralEntitlementLedger(registryDb, [
      {
        accountId: ownerAccountId,
        roomCode: targetRoomCode,
        roomGeneration,
        sourceRef: `legacy-backfill:${targetRoomCode}:${roomGeneration}`,
        status: 'active',
      },
    ]);
    const centralDb = {
      ...centralDbBase,
      prepare(sql: string) {
        const statement = centralDbBase.prepare(sql);
        if (!/SELECT 1 AS allowed[\s\S]*mxqr_pro_account_entitlements entitlement/i.test(sql)) {
          return statement;
        }
        return {
          bind(...values: CentralSqlValue[]) {
            const bound = statement.bind(...values);
            return {
              async first() {
                if (entitlementPreflightFailures > 0) {
                  entitlementPreflightFailures -= 1;
                  throw new Error('entitlement preflight unavailable');
                }
                return bound.first();
              },
            };
          },
        };
      },
    };
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      MUSIXQUARE_ADMIN_DB: centralDb,
      MUSIXQUARE_AUTH_DB: sqliteD1(authDatabase),
      DEVELOPER_API_DB: sqliteD1(developerDatabase),
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn((name: string) => ({
          fetch: (request: Request) => adminFetch(name, request),
        })),
      },
      PRO_SIGNALING_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({ fetch: signalingFetch })),
      },
    };
    const requestBody = (retainRoomCode = retainedRoomCode) =>
      JSON.stringify({
        roomGeneration,
        retainRoomCode,
        confirmRoomCode: targetRoomCode,
      });
    const detachRequest = (cookie = '', retainRoomCode = retainedRoomCode) =>
      new Request(
        `https://musixquare.com/api/admin/pro-rooms/${targetRoomCode}/legacy-owner-detach`,
        {
          method: 'POST',
          headers: adminMutationHeaders(cookie ? { Cookie: cookie } : {}),
          body: requestBody(retainRoomCode),
        },
      );

    const unauthorized = await appWorker.fetch(detachRequest(), env);
    expect(unauthorized.status).toBe(401);
    await expect(unauthorized.json()).resolves.toEqual({ error: 'UNAUTHORIZED' });
    expect(statusCalls).toHaveLength(0);

    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.131' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    expect(login.status).toBe(200);
    const cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
    expect(cookie).not.toBe('');

    const missingCsrf = await appWorker.fetch(
      new Request(
        `https://musixquare.com/api/admin/pro-rooms/${targetRoomCode}/legacy-owner-detach`,
        {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            Cookie: cookie,
          },
          body: requestBody(),
        },
      ),
      env,
    );
    expect(missingCsrf.status).toBe(403);
    expect(statusCalls).toHaveLength(0);

    const retainedCanonical = canonicalRooms.get(retainedRoomCode);
    expect(retainedCanonical).toBeDefined();
    if (retainedCanonical) retainedCanonical.ownerAccountId = concurrentOwnerAccountId;
    const ownerMismatch = await appWorker.fetch(detachRequest(cookie), env);
    expect(ownerMismatch.status).toBe(409);
    await expect(ownerMismatch.json()).resolves.toEqual({
      error: 'PRO_ROOM_LEGACY_DUPLICATE_OWNER_NOT_CONFIRMED',
    });
    expect(detachCalls).toBe(0);
    if (retainedCanonical) retainedCanonical.ownerAccountId = ownerAccountId;
    statusCalls.length = 0;

    // A pre-epoch implementation may already have rows for this room
    // generation. They must not suppress the current authority operation.
    registryDatabase
      .prepare(
        `INSERT INTO mxqr_pro_room_admin_audit
          (actor_id, action, result, room_code, room_generation, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'admin_legacy',
        'legacy_duplicate_owner.detach.intent',
        `retained:${retainedRoomCode}:${roomGeneration}`,
        targetRoomCode,
        roomGeneration,
        now - 100,
      );
    registryDatabase
      .prepare(
        `INSERT INTO mxqr_pro_room_admin_audit
          (actor_id, action, result, room_code, room_generation, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'admin_legacy',
        'legacy_duplicate_owner.detach',
        'changed',
        targetRoomCode,
        roomGeneration,
        now - 99,
      );

    auditFailures.set('legacy_duplicate_owner.detach.intent', 1);
    const intentAuditUnavailable = await appWorker.fetch(detachRequest(cookie), env);
    expect(intentAuditUnavailable.status).toBe(503);
    await expect(intentAuditUnavailable.json()).resolves.toEqual({
      error: 'PRO_ROOM_AUDIT_UNAVAILABLE',
    });
    expect(detachCalls).toBe(0);
    statusCalls.length = 0;

    detachFailuresBeforeApply = 1;
    const uncertainBeforeApply = await appWorker.fetch(detachRequest(cookie), env);
    expect(uncertainBeforeApply.status).toBe(503);
    await expect(uncertainBeforeApply.json()).resolves.toEqual({
      error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED',
    });
    expect(detachCalls).toBe(1);
    expect(canonicalRooms.get(targetRoomCode)).toMatchObject({
      status: 'active',
      ownerAccountId,
      ownerAuthorityEpoch: 4,
      ownerAuthorityRemoval: null,
    });

    // An intent alone is not proof that detach applied. While target is still
    // firstDetach, a changed retained owner must block the retry.
    if (retainedCanonical) retainedCanonical.ownerAccountId = concurrentOwnerAccountId;
    statusCalls.length = 0;
    const unsafeFirstDetachRetry = await appWorker.fetch(detachRequest(cookie), env);
    expect(unsafeFirstDetachRetry.status).toBe(409);
    await expect(unsafeFirstDetachRetry.json()).resolves.toEqual({
      error: 'PRO_ROOM_LEGACY_DUPLICATE_OWNER_NOT_CONFIRMED',
    });
    expect(new Set(statusCalls)).toEqual(new Set([targetRoomCode, retainedRoomCode]));
    expect(detachCalls).toBe(1);
    if (retainedCanonical) retainedCanonical.ownerAccountId = ownerAccountId;
    statusCalls.length = 0;

    const first = await appWorker.fetch(detachRequest(cookie), env);
    expect(first.status).toBe(503);
    await expect(first.json()).resolves.toEqual({
      error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED',
    });
    expect(new Set(statusCalls)).toEqual(new Set([targetRoomCode, retainedRoomCode]));
    expect(canonicalRooms.get(targetRoomCode)).toMatchObject({
      status: 'suspended',
      suspensionReason: 'ownership_transfer_pending',
      ownerAccountId: null,
      ownerAuthorityEpoch: 5,
      ownerAuthorityRemoval: {
        accountId: ownerAccountId,
        removalId,
        ownerAuthorityEpoch: 5,
        fencedCoordinatorEpoch: 9,
        projectionAcked: false,
      },
    });
    expect(canonicalRooms.get(retainedRoomCode)).toEqual(retainedCanonicalBefore);
    expect(ackCalls).toBe(0);
    expect(
      await centralDb
        .prepare(
          `SELECT status FROM mxqr_pro_account_entitlements
            WHERE account_id = ?1 AND room_code = ?2 AND room_generation = ?3`,
        )
        .bind(ownerAccountId, targetRoomCode, roomGeneration)
        .first(),
    ).toEqual({ status: 'active' });
    expect(
      registryDatabase
        .prepare(
          `SELECT status, suspension_reason FROM mxqr_pro_room_registry
            WHERE room_code = ?`,
        )
        .get(targetRoomCode),
    ).toEqual({ status: 'registered', suspension_reason: null });
    expect(
      developerDatabase
        .prepare('SELECT status FROM mxqr_developer_api_keys WHERE room_code = ?')
        .get(targetRoomCode),
    ).toEqual({ status: 'active' });
    expect(
      authDatabase
        .prepare(
          `SELECT 1 AS linked FROM mxqr_account_pro_room_generations
            WHERE account_id = ? AND room_code = ? AND room_generation = ?`,
        )
        .get(ownerAccountId, targetRoomCode, roomGeneration),
    ).toEqual({ linked: 1 });

    // Simulate a rolling upgrade from the baseline implementation: its target
    // DO detach crossed the authority boundary, but no epoch-scoped intent was
    // durable when the first downstream signaling attempt failed. Pre-epoch
    // intent/completion rows above deliberately remain and must not be adopted.
    const removedEpochIntent = registryDatabase
      .prepare(
        `DELETE FROM mxqr_pro_room_admin_audit
          WHERE room_code = ? AND room_generation = ?
            AND action = 'legacy_duplicate_owner.detach.intent'
            AND result LIKE 'authority:%:retained:%'`,
      )
      .run(targetRoomCode, roomGeneration);
    expect(Number(removedEpochIntent.changes)).toBe(1);

    entitlementPreflightFailures = 1;
    const detachedEntitlementUnavailable = await appWorker.fetch(detachRequest(cookie), env);
    expect(detachedEntitlementUnavailable.status).toBe(503);
    await expect(detachedEntitlementUnavailable.json()).resolves.toEqual({
      error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED',
    });
    expect(detachCalls).toBe(2);

    auditFailures.set('legacy_duplicate_owner.detach', 1);
    const auditPending = await appWorker.fetch(detachRequest(cookie), env);
    expect(auditPending.status).toBe(503);
    await expect(auditPending.json()).resolves.toEqual({
      error: 'PRO_ROOM_OWNER_DETACH_AUDIT_PENDING',
    });
    expect(ackCalls).toBe(0);
    expect(detachCalls).toBe(3);

    const wrongRetainedReplay = await appWorker.fetch(detachRequest(cookie, '000001'), env);
    expect(wrongRetainedReplay.status).toBe(409);
    await expect(wrongRetainedReplay.json()).resolves.toEqual({
      error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH',
    });
    expect(detachCalls).toBe(3);

    // The durable upgrade-bootstrap intent now proves the retained-owner
    // precondition. A later legitimate transfer must not strand the already
    // detached target before its completion audit and ack converge.
    if (retainedCanonical) {
      retainedCanonical.ownerAccountId = concurrentOwnerAccountId;
      retainedCanonical.ownerAuthorityEpoch += 1;
    }
    const retainedCanonicalAfterTransfer = structuredClone(retainedCanonical);

    const recovered = await appWorker.fetch(detachRequest(cookie), env);
    expect(recovered.status).toBe(200);
    await expect(recovered.json()).resolves.toEqual({
      ok: true,
      roomCode: targetRoomCode,
      roomGeneration,
      status: 'suspended',
      suspensionReason: 'ownership_transfer_pending',
      ownerAccountLinked: false,
      retainedRoomCode,
      changed: false,
    });
    expect(
      await centralDb
        .prepare(
          `SELECT status FROM mxqr_pro_account_entitlements
            WHERE account_id = ?1 AND room_code = ?2 AND room_generation = ?3`,
        )
        .bind(ownerAccountId, targetRoomCode, roomGeneration)
        .first(),
    ).toEqual({ status: 'orphaned' });
    expect(
      registryDatabase
        .prepare(
          `SELECT status, suspension_reason FROM mxqr_pro_room_registry
            WHERE room_code = ?`,
        )
        .get(targetRoomCode),
    ).toEqual({
      status: 'suspended',
      suspension_reason: 'ownership_transfer_pending',
    });
    expect(
      developerDatabase
        .prepare('SELECT status FROM mxqr_developer_api_keys WHERE room_code = ?')
        .get(targetRoomCode),
    ).toEqual({ status: 'revoked' });
    expect(
      authDatabase
        .prepare(
          `SELECT 1 AS linked FROM mxqr_account_pro_room_generations
            WHERE account_id = ? AND room_code = ? AND room_generation = ?`,
        )
        .get(ownerAccountId, targetRoomCode, roomGeneration),
    ).toBeUndefined();
    expect(canonicalRooms.get(targetRoomCode)?.ownerAuthorityRemoval?.projectionAcked).toBe(true);
    expect(canonicalRooms.get(retainedRoomCode)).toEqual(retainedCanonicalAfterTransfer);
    expect(
      registryDatabase
        .prepare('SELECT * FROM mxqr_pro_room_registry WHERE room_code = ?')
        .get(retainedRoomCode),
    ).toMatchObject({
      room_code: retainedRoomCode,
      status: 'registered',
      suspension_reason: null,
      activation_state: 'active',
      room_generation: roomGeneration,
      created_at: now - 1,
      updated_at: now - 1,
    });
    expect(
      developerDatabase
        .prepare('SELECT status FROM mxqr_developer_api_keys WHERE room_code = ?')
        .get(retainedRoomCode),
    ).toEqual({ status: 'active' });
    expect(
      authDatabase
        .prepare(
          `SELECT 1 AS linked FROM mxqr_account_pro_room_generations
            WHERE account_id = ? AND room_code = ? AND room_generation = ?`,
        )
        .get(ownerAccountId, retainedRoomCode, roomGeneration),
    ).toEqual({ linked: 1 });
    expect(
      await centralDb
        .prepare(
          `SELECT status FROM mxqr_pro_account_entitlements
            WHERE room_code = ?1 AND room_generation = ?2`,
        )
        .bind(retainedRoomCode, roomGeneration)
        .first(),
    ).toBeNull();

    const targetCanonicalAfterRecovery = structuredClone(canonicalRooms.get(targetRoomCode));
    const entitlementAfterRecovery = await centralDb
      .prepare(
        `SELECT source_ref, status, created_at, updated_at
           FROM mxqr_pro_account_entitlements
          WHERE account_id = ?1 AND room_code = ?2 AND room_generation = ?3`,
      )
      .bind(ownerAccountId, targetRoomCode, roomGeneration)
      .first();
    const targetKeyAfterRecovery = developerDatabase
      .prepare(
        `SELECT status, revoked_at, updated_at FROM mxqr_developer_api_keys
          WHERE room_code = ?`,
      )
      .get(targetRoomCode);

    const replay = await appWorker.fetch(detachRequest(cookie), env);
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ ok: true, changed: false });
    expect(canonicalRooms.get(targetRoomCode)).toEqual(targetCanonicalAfterRecovery);
    expect(
      await centralDb
        .prepare(
          `SELECT source_ref, status, created_at, updated_at
             FROM mxqr_pro_account_entitlements
            WHERE account_id = ?1 AND room_code = ?2 AND room_generation = ?3`,
        )
        .bind(ownerAccountId, targetRoomCode, roomGeneration)
        .first(),
    ).toEqual(entitlementAfterRecovery);
    expect(
      developerDatabase
        .prepare(
          `SELECT status, revoked_at, updated_at FROM mxqr_developer_api_keys
            WHERE room_code = ?`,
        )
        .get(targetRoomCode),
    ).toEqual(targetKeyAfterRecovery);
    expect(canonicalRooms.get(retainedRoomCode)).toEqual(retainedCanonicalAfterTransfer);
    expect(
      registryDatabase
        .prepare(
          `SELECT action, result FROM mxqr_pro_room_admin_audit
            WHERE room_code = ? AND room_generation = ?
            ORDER BY id`,
        )
        .all(targetRoomCode, roomGeneration),
    ).toEqual([
      {
        action: 'legacy_duplicate_owner.detach.intent',
        result: `retained:${retainedRoomCode}:${roomGeneration}`,
      },
      { action: 'legacy_duplicate_owner.detach', result: 'changed' },
      {
        action: 'legacy_duplicate_owner.detach.intent.bootstrap',
        result: `authority:4:upgrade-bootstrap:retained:${retainedRoomCode}:${roomGeneration}`,
      },
      {
        action: 'legacy_duplicate_owner.detach',
        result: `authority:4:upgrade-bootstrap:retained:${retainedRoomCode}:${roomGeneration}:reconciled`,
      },
    ]);
    expect(
      registryDatabase
        .prepare(
          `SELECT actor_id FROM mxqr_pro_room_admin_audit
            WHERE room_code = ? AND room_generation = ?
              AND action = 'legacy_duplicate_owner.detach.intent.bootstrap'`,
        )
        .get(targetRoomCode, roomGeneration),
    ).toMatchObject({ actor_id: expect.stringMatching(/^admin_[A-Za-z0-9_-]{32}$/) });
    expect(signalingAttempts).toBe(4);
    expect(detachCalls).toBe(5);
    expect(ackCalls).toBe(2);
  });

  it('atomically supersedes only a stale pre-apply detach intent and freezes it after detach', async () => {
    const targetRoomCode = '098109';
    const staleRetainedRoomCode = '020925';
    const replacementRoomCodes = ['020926', '020927'] as const;
    const roomGeneration = 0;
    const ownerAccountId = 'acct_0123456789abcdefghijkl';
    const otherAccountId = 'acct_abcdefghijkl0123456789';
    const now = Date.now();

    const database = new sqlite.DatabaseSync(':memory:');
    centralEntitlementDatabases.add(database);
    database.exec(`
      CREATE TABLE mxqr_pro_room_registry (
        room_code TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        status TEXT NOT NULL,
        suspension_reason TEXT,
        activation_state TEXT NOT NULL,
        room_generation INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO mxqr_pro_room_registry VALUES
        ('${targetRoomCode}', 'Duplicate target', 'registered', NULL, 'active', 0, ${now}, ${now}),
        ('${staleRetainedRoomCode}', 'Stale retained', 'registered', NULL, 'active', 0, ${now}, ${now}),
        ('${replacementRoomCodes[0]}', 'Replacement one', 'registered', NULL, 'active', 0, ${now}, ${now}),
        ('${replacementRoomCodes[1]}', 'Replacement two', 'registered', NULL, 'active', 0, ${now}, ${now});
    `);
    const registryDb = {
      prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
      async batch(statements: Array<{ run: () => Promise<unknown> }>) {
        database.exec('BEGIN IMMEDIATE');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          database.exec('COMMIT');
          return results;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      },
    };
    const centralDb = withCentralEntitlementLedger(registryDb, [
      {
        accountId: ownerAccountId,
        roomCode: targetRoomCode,
        roomGeneration,
        sourceRef: `legacy-backfill:${targetRoomCode}:${roomGeneration}`,
        status: 'active',
      },
    ]);

    type CanonicalRoom = {
      roomCode: string;
      roomGeneration: number;
      provisioned: true;
      status: 'active' | 'suspended';
      suspensionReason: string | null;
      ownerAccountId: string | null;
      ownerAuthorityEpoch: number;
      ownerAuthorityRemoval: null | {
        accountId: string;
        removalId: string;
        ownerAuthorityEpoch: number;
        fencedCoordinatorEpoch: number;
        projectionAcked: boolean;
      };
      ownerTransferReconciliation: null;
    };
    const canonicalRooms = new Map<string, CanonicalRoom>();
    for (const code of [targetRoomCode, staleRetainedRoomCode, ...replacementRoomCodes]) {
      canonicalRooms.set(code, {
        roomCode: code,
        roomGeneration,
        provisioned: true,
        status: 'active',
        suspensionReason: null,
        ownerAccountId,
        ownerAuthorityEpoch: code === targetRoomCode ? 4 : 7,
        ownerAuthorityRemoval: null,
        ownerTransferReconciliation: null,
      });
    }

    let detachCalls = 0;
    let statusFails = true;
    const adminFetch = vi.fn(async (objectName: string, request: Request) => {
      const roomCode = objectName.slice(0, 6);
      const room = canonicalRooms.get(roomCode);
      expect(room).toBeDefined();
      const pathname = new URL(request.url).pathname;
      if (pathname === '/internal/admin/status') {
        if (statusFails) return Response.json({ error: 'INTERNAL' }, { status: 500 });
        return Response.json({
          ...room,
          ownerAccountLinked: room?.ownerAccountId !== null,
        });
      }
      expect(roomCode).toBe(targetRoomCode);
      expect(pathname).toBe('/internal/admin/owner-authority/detach');
      detachCalls += 1;
      return Response.json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, { status: 503 });
    });
    const env = {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      MUSIXQUARE_ADMIN_DB: centralDb,
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn((name: string) => ({
          fetch: (request: Request) => adminFetch(name, request),
        })),
      },
    };
    const login = await appWorker.fetch(
      new Request('https://musixquare.com/api/admin/login', {
        method: 'POST',
        headers: adminMutationHeaders({ 'CF-Connecting-IP': '203.0.113.132' }),
        body: JSON.stringify({ password: 'admin-password-strong' }),
      }),
      env,
    );
    expect(login.status).toBe(200);
    const cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
    const detachRequest = (retainRoomCode: string) =>
      new Request(
        `https://musixquare.com/api/admin/pro-rooms/${targetRoomCode}/legacy-owner-detach`,
        {
          method: 'POST',
          headers: adminMutationHeaders({ Cookie: cookie }),
          body: JSON.stringify({
            roomGeneration,
            retainRoomCode,
            confirmRoomCode: targetRoomCode,
          }),
        },
      );

    const unreadable = await appWorker.fetch(detachRequest(staleRetainedRoomCode), env);
    expect(unreadable.status).toBe(502);
    await expect(unreadable.json()).resolves.toEqual({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' });
    expect(detachCalls).toBe(0);

    statusFails = false;
    const initial = await appWorker.fetch(detachRequest(staleRetainedRoomCode), env);
    expect(initial.status).toBe(503);
    await expect(initial.json()).resolves.toEqual({
      error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED',
    });
    expect(detachCalls).toBe(1);

    const staleRetained = canonicalRooms.get(staleRetainedRoomCode);
    expect(staleRetained).toBeDefined();
    if (staleRetained) {
      staleRetained.ownerAccountId = otherAccountId;
      staleRetained.ownerAuthorityEpoch += 1;
    }

    // Both replacements are valid, but the audit-id compare-and-swap permits
    // exactly one append-only transition from the stale effective intent.
    const competing = await Promise.all(
      replacementRoomCodes.map((code) => appWorker.fetch(detachRequest(code), env)),
    );
    expect(competing.map((response) => response.status).sort()).toEqual([409, 503]);
    const competingPayloads = await Promise.all(competing.map((response) => response.json()));
    expect(competingPayloads).toContainEqual({
      error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH',
    });
    expect(competingPayloads).toContainEqual({
      error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED',
    });
    expect(detachCalls).toBe(2);

    const intentRows = () =>
      database
        .prepare(
          `SELECT id, action, result FROM mxqr_pro_room_admin_audit
            WHERE room_code = ? AND room_generation = ?
              AND action IN (?, ?, ?)
            ORDER BY id`,
        )
        .all(
          targetRoomCode,
          roomGeneration,
          'legacy_duplicate_owner.detach.intent',
          'legacy_duplicate_owner.detach.intent.bootstrap',
          'legacy_duplicate_owner.detach.intent.supersede',
        ) as Array<{ id: number; action: string; result: string }>;
    const afterCompetition = intentRows();
    expect(afterCompetition).toHaveLength(2);
    expect(afterCompetition[0]).toMatchObject({
      action: 'legacy_duplicate_owner.detach.intent',
      result: `authority:4:retained:${staleRetainedRoomCode}:${roomGeneration}`,
    });
    expect(afterCompetition[1]).toMatchObject({
      action: 'legacy_duplicate_owner.detach.intent.supersede',
    });
    expect(afterCompetition[1]?.result).toMatch(
      new RegExp(
        `^authority:4:supersede:${afterCompetition[0]?.id}:from:${staleRetainedRoomCode}:0:to:(?:${replacementRoomCodes.join('|')}):0$`,
      ),
    );
    const effectiveRetainedRoomCode = afterCompetition[1]?.result.match(/:to:(0\d{5}):0$/)?.[1];
    expect(replacementRoomCodes).toContain(effectiveRetainedRoomCode);
    const competingRetainedRoomCode = replacementRoomCodes.find(
      (code) => code !== effectiveRetainedRoomCode,
    );
    expect(competingRetainedRoomCode).toBeDefined();

    const exactRetry = await appWorker.fetch(detachRequest(effectiveRetainedRoomCode || ''), env);
    expect(exactRetry.status).toBe(503);
    expect(detachCalls).toBe(3);
    expect(intentRows()).toEqual(afterCompetition);

    // A still-valid alternative cannot flip the effective chain back and
    // create ping-pong transitions.
    const losingRetry = await appWorker.fetch(detachRequest(competingRetainedRoomCode || ''), env);
    expect(losingRetry.status).toBe(409);
    await expect(losingRetry.json()).resolves.toEqual({
      error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH',
    });
    expect(detachCalls).toBe(3);
    expect(intentRows()).toEqual(afterCompetition);

    // Once the target is detached, even a newly stale retained room may only
    // use the exact pre-detach effective intent; supersede is forbidden.
    const target = canonicalRooms.get(targetRoomCode);
    expect(target).toBeDefined();
    if (target) {
      target.status = 'suspended';
      target.suspensionReason = 'ownership_transfer_pending';
      target.ownerAccountId = null;
      target.ownerAuthorityEpoch = 5;
      target.ownerAuthorityRemoval = {
        accountId: ownerAccountId,
        removalId: 'removal_abcdefghijklmnopqrstuv',
        ownerAuthorityEpoch: 5,
        fencedCoordinatorEpoch: 9,
        projectionAcked: false,
      };
    }
    const detachedMismatch = await appWorker.fetch(
      detachRequest(competingRetainedRoomCode || ''),
      env,
    );
    expect(detachedMismatch.status).toBe(409);
    await expect(detachedMismatch.json()).resolves.toEqual({
      error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH',
    });
    expect(detachCalls).toBe(3);
    expect(intentRows()).toEqual(afterCompetition);

    // Reset only the test audit roots to model an upgrade from a release that
    // could leave this same detached DO state without an epoch intent. Two
    // valid recovery operators may race, but only one bootstrap root wins.
    const removedIntentChain = database
      .prepare(
        `DELETE FROM mxqr_pro_room_admin_audit
          WHERE room_code = ? AND room_generation = ?
            AND action IN (?, ?, ?)`,
      )
      .run(
        targetRoomCode,
        roomGeneration,
        'legacy_duplicate_owner.detach.intent',
        'legacy_duplicate_owner.detach.intent.bootstrap',
        'legacy_duplicate_owner.detach.intent.supersede',
      );
    expect(Number(removedIntentChain.changes)).toBe(2);
    const bootstrapCompetition = await Promise.all(
      replacementRoomCodes.map((code) => appWorker.fetch(detachRequest(code), env)),
    );
    expect(bootstrapCompetition.map((response) => response.status).sort()).toEqual([409, 503]);
    const bootstrapRows = intentRows();
    expect(bootstrapRows).toHaveLength(1);
    expect(bootstrapRows[0]).toMatchObject({
      action: 'legacy_duplicate_owner.detach.intent.bootstrap',
    });
    expect(bootstrapRows[0]?.result).toMatch(
      new RegExp(
        `^authority:4:upgrade-bootstrap:retained:(?:${replacementRoomCodes.join('|')}):0$`,
      ),
    );
    expect(detachCalls).toBe(4);

    const bootstrapRetainedRoomCode = bootstrapRows[0]?.result.match(/:retained:(0\d{5}):0$/)?.[1];
    expect(replacementRoomCodes).toContain(bootstrapRetainedRoomCode);
    const bootstrapExactRetry = await appWorker.fetch(
      detachRequest(bootstrapRetainedRoomCode || ''),
      env,
    );
    expect(bootstrapExactRetry.status).toBe(503);
    expect(detachCalls).toBe(5);
    expect(intentRows()).toEqual(bootstrapRows);

    // The room list offers the repair only where a detach would find another
    // active room of the same owner to keep.
    const listed = async () => {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/admin/pro-rooms', { headers: { Cookie: cookie } }),
        env,
      );
      const text = await response.text();
      expect(text).not.toContain('acct_');
      const { rooms } = JSON.parse(text) as {
        rooms: Array<{ roomCode: string; ownerHasAnotherRoom?: boolean }>;
      };
      return Object.fromEntries(
        rooms.map((room) => [room.roomCode, room.ownerHasAnotherRoom === true]),
      );
    };
    expect(await listed()).toMatchObject({
      [targetRoomCode]: false,
      [staleRetainedRoomCode]: false,
      [replacementRoomCodes[0]]: true,
      [replacementRoomCodes[1]]: true,
    });
    const suspendedReplacement = canonicalRooms.get(replacementRoomCodes[1]);
    if (suspendedReplacement) {
      suspendedReplacement.status = 'suspended';
      suspendedReplacement.suspensionReason = 'operator_suspended';
    }
    expect(await listed()).toMatchObject({
      [replacementRoomCodes[0]]: false,
      [replacementRoomCodes[1]]: true,
    });
  });

  it('acks each exact owner-removal projection and never replays a stale deletion over a new owner', async () => {
    const roomCode = '000020';
    const roomGeneration = 6;
    const accountId = 'acct_0123456789abcdefghijkl';
    const registryRow: {
      room_code: string;
      label: string;
      status: string;
      suspension_reason: string | null;
      activation_state: string;
      room_generation: number;
      created_at: number;
      updated_at: number;
    } = {
      room_code: roomCode,
      label: 'Owner removal race room',
      status: 'registered',
      suspension_reason: null,
      activation_state: 'active',
      room_generation: roomGeneration,
      created_at: Date.now() - 10_000,
      updated_at: Date.now() - 1_000,
    };
    let registryWrites = 0;
    let auditWrites = 0;
    const adminDb = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
            auditWrites += 1;
            return { meta: { changes: 1 } };
          }
          if (/UPDATE mxqr_pro_room_registry/i.test(sql) && /SET status = \?3/i.test(sql)) {
            registryWrites += 1;
            registryRow.status = String(values[2]);
            registryRow.suspension_reason = values[3] == null ? null : String(values[3]);
            registryRow.activation_state = String(values[4]);
            registryRow.updated_at = Number(values[5]);
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        };
        return {
          run: vi.fn(async () => executeRun()),
          all: vi.fn(async () => ({
            results: /pragma table_info\(mxqr_pro_room_registry\)/i.test(sql)
              ? [{ name: 'room_generation' }, { name: 'suspension_reason' }]
              : /pragma table_info\(mxqr_pro_room_admin_audit\)/i.test(sql)
                ? [{ name: 'room_generation' }]
                : [],
          })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => executeRun(...values)),
            first: vi.fn(async () =>
              /FROM mxqr_pro_room_registry/i.test(sql) ? { ...registryRow } : null,
            ),
            all: vi.fn(async () => ({ results: [] })),
          })),
        };
      }),
    };

    let developerKeyStatus: 'active' | 'revoked' = 'active';
    let authorityFence: {
      status: 'active' | 'cleared';
      reason: string;
      fence_digest: string;
    } | null = null;
    const fenceDigests: string[] = [];
    const developerDb = {
      prepare: vi.fn((sql: string) => {
        const bound = (...values: unknown[]) => ({
          run: vi.fn(async () => {
            if (/INSERT INTO mxqr_developer_api_room_authority_fences/i.test(sql)) {
              const nextDigest = String(values[3]);
              fenceDigests.push(nextDigest);
              authorityFence =
                authorityFence?.fence_digest === nextDigest && authorityFence.status === 'cleared'
                  ? authorityFence
                  : { status: 'active', reason: String(values[2]), fence_digest: nextDigest };
              return { meta: { changes: 1 } };
            }
            if (/UPDATE mxqr_developer_api_keys/i.test(sql)) {
              const changed = developerKeyStatus === 'active' ? 1 : 0;
              developerKeyStatus = 'revoked';
              return { meta: { changes: changed } };
            }
            if (/INSERT OR IGNORE INTO mxqr_developer_api_admin_audit/i.test(sql)) {
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }),
          first: vi.fn(async () =>
            /FROM mxqr_developer_api_room_authority_fences/i.test(sql) && authorityFence
              ? { ...authorityFence, fenced_at: Date.now(), updated_at: Date.now() }
              : null,
          ),
          all: vi.fn(async () => ({
            results:
              /FROM mxqr_developer_api_keys/i.test(sql) &&
              developerKeyStatus === 'active' &&
              authorityFence?.status === 'active'
                ? [{ key_id: 'ActiveKey0000001' }]
                : [],
          })),
        });
        return { bind: vi.fn(bound), run: vi.fn(async () => bound().run()) };
      }),
      batch: vi.fn(async (statements: Array<{ run: () => Promise<unknown> }>) => {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        return results;
      }),
    };

    type Removal = { removalId: string; epoch: number; fencedEpoch: number; acked: boolean };
    let roomStatus: 'active' | 'suspended' = 'suspended';
    let removal: Removal | null = {
      removalId: 'removal_abcdefghijklmnopqrstuv',
      epoch: 2,
      fencedEpoch: 3,
      acked: false,
    };
    let failFirstAck = true;
    const authorityCallOrder: string[] = [];
    const adminFetch = vi.fn(async (request: Request) => {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/internal/admin/account-authority/purge') {
        authorityCallOrder.push('purge');
        if (!removal) {
          return Response.json({
            ok: true,
            roomCode,
            roomGeneration,
            status: roomStatus,
            suspensionReason: roomStatus === 'active' ? null : 'owner_account_deleted',
            ownerAuthorityRemoved: false,
            removalId: null,
            removedOwnerAuthorityEpoch: null,
            fencedCoordinatorEpoch: null,
            projectionAcked: true,
            removedSessions: 0,
          });
        }
        return Response.json({
          ok: true,
          roomCode,
          roomGeneration,
          status: 'suspended',
          suspensionReason: 'owner_account_deleted',
          ownerAuthorityRemoved: true,
          removalId: removal.removalId,
          removedOwnerAuthorityEpoch: removal.epoch,
          fencedCoordinatorEpoch: removal.fencedEpoch,
          projectionAcked: removal.acked,
          removedSessions: 1,
        });
      }
      expect(pathname).toBe('/internal/admin/account-authority/purge/ack');
      authorityCallOrder.push('ack');
      const body = (await request.json()) as {
        accountId: string;
        removalId: string;
        removedOwnerAuthorityEpoch: number;
        fencedCoordinatorEpoch: number;
      };
      expect(body).toEqual({
        accountId,
        removalId: removal?.removalId,
        removedOwnerAuthorityEpoch: removal?.epoch,
        fencedCoordinatorEpoch: removal?.fencedEpoch,
        roomGeneration,
      });
      if (failFirstAck) {
        failFirstAck = false;
        return Response.json({ error: 'ACK_UNAVAILABLE' }, { status: 503 });
      }
      if (!removal) {
        return Response.json({ error: 'OWNER_AUTHORITY_REMOVAL_MISMATCH' }, { status: 409 });
      }
      const changed = !removal.acked;
      if (changed) {
        // The canonical ACK now owns the registry/audit projection under its
        // same serialized owner-removal check.
        registryWrites += 1;
        auditWrites += 1;
        registryRow.status = 'suspended';
        registryRow.suspension_reason = 'owner_account_deleted';
      }
      removal.acked = true;
      return Response.json({
        ok: true,
        roomCode,
        roomGeneration,
        status: 'suspended',
        suspensionReason: 'owner_account_deleted',
        ownerAuthorityRemoved: true,
        removalId: removal.removalId,
        removedOwnerAuthorityEpoch: removal.epoch,
        fencedCoordinatorEpoch: removal.fencedEpoch,
        projectionAcked: true,
        changed,
      });
    });
    let signalingAttempts = 0;
    let forceInvalidStaleProof = false;
    const signalingFetch = vi.fn(async (request: Request) => {
      authorityCallOrder.push('signaling');
      signalingAttempts += 1;
      const body = (await request.json()) as {
        roomCode: string;
        roomGeneration: number;
        removalId: string;
        removedOwnerAuthorityEpoch: number;
        fencedCoordinatorEpoch: number;
      };
      expect(body).toEqual({
        roomCode,
        roomGeneration,
        removalId: removal?.removalId,
        removedOwnerAuthorityEpoch: removal?.epoch,
        fencedCoordinatorEpoch: removal?.fencedEpoch,
      });
      const staleProof = forceInvalidStaleProof || signalingAttempts === 2;
      return Response.json({
        ok: true,
        roomCode,
        roomGeneration,
        status: 'suspended',
        reason: 'owner_account_deleted',
        fenceStatus: staleProof ? 'stale' : 'installed',
        changed: !staleProof,
        removalId: body.removalId,
        removedOwnerAuthorityEpoch: body.removedOwnerAuthorityEpoch,
        fencedCoordinatorEpoch: body.fencedCoordinatorEpoch,
        effectiveCoordinatorEpoch:
          body.fencedCoordinatorEpoch + (staleProof && !forceInvalidStaleProof ? 1 : 0),
      });
    });
    const env = {
      MUSIXQUARE_ADMIN_DB: adminDb,
      DEVELOPER_API_DB: developerDb,
      MXQR_DEVELOPER_API_KEY_PEPPER: 'developer-pepper-for-tests-at-least-32-bytes',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({ fetch: adminFetch })),
      },
      PRO_SIGNALING_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({ fetch: signalingFetch })),
      },
    };

    resetWorkerLogForTests();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    await expect(
      purgeProRoomAccountAuthorityForTests({ accountId, roomCode, roomGeneration }, env),
    ).resolves.toBe(false);
    expect(warn.mock.calls).toEqual([
      ['[PRO account authority] purge stopped', { step: 'room_purge_ack', status: 503 }],
    ]);
    expect(removal?.acked).toBe(false);
    expect(registryRow).toMatchObject({
      status: 'registered',
      suspension_reason: null,
    });
    expect(authorityFence).toMatchObject({ status: 'active', reason: 'owner_account_deleted' });
    expect(developerKeyStatus).toBe('revoked');
    expect(authorityCallOrder.slice(0, 3)).toEqual(['purge', 'signaling', 'ack']);

    await expect(
      purgeProRoomAccountAuthorityForTests({ accountId, roomCode, roomGeneration }, env),
    ).resolves.toBe(true);
    expect(removal?.acked).toBe(true);
    const firstRemovalDigest = fenceDigests.at(-1);

    // A stale response is accepted only when it proves a strictly newer
    // effective authority boundary. Merely labeling the same epoch as stale
    // must stop before any D1 projection or acknowledgement write.
    forceInvalidStaleProof = true;
    const writesBeforeInvalidProof = {
      registryWrites,
      auditWrites,
      fences: fenceDigests.length,
    };
    await expect(
      purgeProRoomAccountAuthorityForTests({ accountId, roomCode, roomGeneration }, env),
    ).resolves.toBe(false);
    expect({ registryWrites, auditWrites, fences: fenceDigests.length }).toEqual(
      writesBeforeInvalidProof,
    );
    expect(warn).toHaveBeenLastCalledWith('[PRO account authority] purge stopped', {
      step: 'signaling_fence',
    });
    expect(warn).toHaveBeenCalledTimes(2);
    forceInvalidStaleProof = false;

    await expect(
      purgeProRoomAccountAuthorityForTests(
        { accountId, roomCode, roomGeneration },
        { ...env, DEVELOPER_API_DB: { prepare: developerDb.prepare } },
      ),
    ).resolves.toBe(false);
    expect(warn).toHaveBeenLastCalledWith('[PRO account authority] purge stopped', {
      step: 'developer_fence_write',
      errorClass: 'DEVELOPER_API_ADMIN_DB_MISSING',
    });
    warn.mockRestore();

    // A completed transfer clears the old removal tuple. A late account-delete
    // retry for the previous owner must become a non-owner no-op and must not
    // overwrite the new active registry/fence/key projection.
    removal = null;
    roomStatus = 'active';
    registryRow.status = 'registered';
    registryRow.suspension_reason = null;
    const transferredFence = authorityFence as {
      status: 'active' | 'cleared';
      reason: string;
      fence_digest: string;
    } | null;
    if (transferredFence) transferredFence.status = 'cleared';
    developerKeyStatus = 'active';
    const writesBeforeStaleRetry = {
      registryWrites,
      auditWrites,
      fences: fenceDigests.length,
      signalingCalls: signalingFetch.mock.calls.length,
    };
    await expect(
      purgeProRoomAccountAuthorityForTests({ accountId, roomCode, roomGeneration }, env),
    ).resolves.toBe(true);
    expect({
      registryWrites,
      auditWrites,
      fences: fenceDigests.length,
      signalingCalls: signalingFetch.mock.calls.length,
    }).toEqual(writesBeforeStaleRetry);
    expect(registryRow.status).toBe('registered');
    expect(developerKeyStatus).toBe('active');

    // If the same account later owns the room and is deleted again, the new
    // DO removal tuple must derive a fresh fence instead of replaying the old
    // cleared digest.
    removal = {
      removalId: 'removal_qrstuvwxyzABCDEFGHIJKL',
      epoch: 4,
      fencedEpoch: 6,
      acked: false,
    };
    roomStatus = 'suspended';
    await expect(
      purgeProRoomAccountAuthorityForTests({ accountId, roomCode, roomGeneration }, env),
    ).resolves.toBe(true);
    expect(fenceDigests.at(-1)).not.toBe(firstRemovalDigest);
    expect(authorityFence).toMatchObject({ status: 'active', reason: 'owner_account_deleted' });
    expect(developerKeyStatus).toBe('revoked');
    expect(registryRow).toMatchObject({
      status: 'suspended',
      suspension_reason: 'owner_account_deleted',
    });
  });

  it('re-suspends a committed transfer when the target account is deleted during finalization', async () => {
    const roomCode = '000021';
    const roomGeneration = 7;
    const targetAccountId = 'acct_0123456789abcdefghijkl';
    const previousOwnerAccountId = 'acct_abcdefghijkl0123456789';
    const registryRow: {
      room_code: string;
      label: string;
      status: string;
      suspension_reason: string | null;
      activation_state: string;
      room_generation: number;
      created_at: number;
      updated_at: number;
    } = {
      room_code: roomCode,
      label: 'Owner recovery room',
      status: 'suspended',
      suspension_reason: 'owner_account_deleted',
      activation_state: 'active',
      room_generation: roomGeneration,
      created_at: Date.now() - 10_000,
      updated_at: Date.now() - 1_000,
    };
    const registryAudits: Array<{ action: string; result: string }> = [];
    let sagaRow: Record<string, unknown> | null = null;
    let issuanceRow: Record<string, unknown> | null = null;
    const adminDb = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
            registryAudits.push({ action: String(values[1]), result: String(values[2]) });
            return { meta: { changes: 1 } };
          }
          if (/INSERT OR IGNORE INTO mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
            sagaRow ||= {
              room_code: values[0],
              room_generation: values[1],
              claim_generation: null,
              transfer_id: null,
              request_id: values[2],
              target_account_id: values[3],
              previous_owner_account_id: null,
              fence_digest: null,
              state: 'intent',
              intent_at: values[4],
              prepared_at: null,
              expires_at: values[5],
              updated_at: values[4],
            };
            return { meta: { changes: 1 } };
          }
          if (/INSERT OR IGNORE INTO mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
            issuanceRow ||= {
              room_code: values[0],
              room_generation: values[1],
              claim_generation: values[2],
              target_account_id: values[3],
              transfer_id: values[4],
              request_id: values[5],
              state: 'prepared',
              issued_at: values[6],
              expires_at: values[7],
              updated_at: values[8],
            };
            return { meta: { changes: 1 } };
          }
          if (/UPDATE mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
            if (issuanceRow) issuanceRow.state = 'prepared';
            return { meta: { changes: issuanceRow ? 1 : 0 } };
          }
          if (/UPDATE mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
            if (sagaRow) {
              if (/SET claim_generation = \?4/i.test(sql)) {
                sagaRow.claim_generation = values[3];
                sagaRow.transfer_id = values[4];
                sagaRow.previous_owner_account_id = values[6];
                sagaRow.fence_digest = values[7];
                sagaRow.state = 'prepared';
                sagaRow.prepared_at = values[8];
                sagaRow.expires_at = values[9];
                sagaRow.updated_at = values[10];
              } else {
                sagaRow.state = String(values[4]);
                sagaRow.updated_at = values[5];
              }
            }
            return { meta: { changes: sagaRow ? 1 : 0 } };
          }
          if (/UPDATE mxqr_pro_room_registry/i.test(sql)) {
            if (/SET status = 'suspended'/i.test(sql) && values.length >= 4) {
              registryRow.status = 'suspended';
              registryRow.suspension_reason = String(values[2]);
              registryRow.activation_state = 'active';
              registryRow.updated_at = Number(values[3]);
              return { meta: { changes: 1 } };
            }
            if (/SET status = \?3/i.test(sql)) {
              registryRow.status = String(values[2]);
              registryRow.suspension_reason = values[3] == null ? null : String(values[3]);
              registryRow.activation_state = String(values[4]);
              registryRow.updated_at = Number(values[5]);
              return { meta: { changes: 1 } };
            }
          }
          return { meta: { changes: 0 } };
        };
        return {
          run: vi.fn(async () => executeRun()),
          all: vi.fn(async () => ({
            results: /pragma table_info\(mxqr_pro_room_registry\)/i.test(sql)
              ? [{ name: 'room_generation' }, { name: 'suspension_reason' }]
              : /pragma table_info\(mxqr_pro_room_admin_audit\)/i.test(sql)
                ? [{ name: 'room_generation' }]
                : [],
          })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => executeRun(...values)),
            first: vi.fn(async () => {
              if (/FROM mxqr_pro_room_owner_transfer_intent_admissions/i.test(sql))
                return { claim_generation: 11 };
              if (/FROM mxqr_pro_room_registry/i.test(sql) && values[0] === roomCode) {
                return { ...registryRow };
              }
              if (/FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
                return sagaRow ? { ...sagaRow } : null;
              }
              return null;
            }),
            all: vi.fn(async () => ({ results: [] })),
          })),
        };
      }),
    };

    let targetChecks = 0;
    const linkedAccounts = new Set([previousOwnerAccountId]);
    const authDb = {
      prepare: vi.fn((sql: string) => ({
        bind: vi.fn((...values: unknown[]) => ({
          first: vi.fn(async () => {
            if (/FROM mxqr_account_sessions s/i.test(sql)) {
              return {
                session_hash: 'session-hash',
                created_at: STUB_SESSION_CREATED_AT,
                account_id: targetAccountId,
                last_seen_at: Date.now(),
                expires_at: Date.now() + 60_000,
                nickname: 'Target owner',
                profile_complete: 1,
                status: 'active',
              };
            }
            if (/FROM mxqr_accounts AS account/i.test(sql)) {
              targetChecks += 1;
              return targetChecks <= 2
                ? { account_id: targetAccountId, nickname: 'Target owner' }
                : null;
            }
            return null;
          }),
          run: vi.fn(async () => {
            if (/INSERT INTO mxqr_account_pro_room_generations/i.test(sql)) {
              linkedAccounts.add(String(values[0]));
              return { meta: { changes: 1 } };
            }
            if (/DELETE FROM mxqr_account_pro_room_generations/i.test(sql)) {
              linkedAccounts.delete(String(values[0]));
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }),
          all: vi.fn(async () => ({ results: [] })),
        })),
      })),
    };

    const developerKey = { status: 'active' as 'active' | 'revoked' };
    let authorityFence: {
      status: 'active' | 'cleared';
      reason: string;
      fence_digest: string;
      fenced_at: number;
      updated_at: number;
    } | null = null;
    const developerDb = {
      prepare: vi.fn((sql: string) => {
        const bound = (...values: unknown[]) => ({
          run: vi.fn(async () => {
            if (/INSERT INTO mxqr_developer_api_room_authority_fences/i.test(sql)) {
              authorityFence = {
                status: 'active',
                reason: String(values[2]),
                fence_digest: String(values[3]),
                fenced_at: Number(values[4]),
                updated_at: Number(values[4]),
              };
              return { meta: { changes: 1 } };
            }
            if (/UPDATE mxqr_developer_api_keys/i.test(sql)) {
              const changed = developerKey.status === 'active' ? 1 : 0;
              developerKey.status = 'revoked';
              return { meta: { changes: changed } };
            }
            if (/INSERT OR IGNORE INTO mxqr_developer_api_admin_audit/i.test(sql)) {
              return { meta: { changes: 1 } };
            }
            if (/SET status = 'cleared'/i.test(sql)) {
              const currentFence = authorityFence;
              if (currentFence && currentFence.fence_digest === values[2]) {
                currentFence.status = 'cleared';
              }
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }),
          first: vi.fn(async () =>
            /FROM mxqr_developer_api_room_authority_fences/i.test(sql) && authorityFence
              ? { ...authorityFence }
              : null,
          ),
          all: vi.fn(async () => ({
            results:
              /FROM mxqr_developer_api_keys/i.test(sql) &&
              developerKey.status === 'active' &&
              authorityFence?.status === 'active'
                ? [{ key_id: 'ActiveKey0000001' }]
                : [],
          })),
        });
        return { bind: vi.fn(bound), run: vi.fn(async () => bound().run()) };
      }),
      batch: vi.fn(async (statements: Array<{ run: () => Promise<unknown> }>) => {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        return results;
      }),
    };

    let durableStatus: 'suspended' | 'active' = 'suspended';
    let durableSuspensionReason: string | null = 'ownership_transfer_pending';
    const adminNamespace = {
      idFromName: vi.fn((name: string) => name),
      get: vi.fn(() => ({
        fetch: vi.fn(async (request: Request) => {
          const pathname = new URL(request.url).pathname;
          if (pathname === '/internal/admin/status/project') {
            return projectCanonicalAdminStatusFixture(
              request,
              adminDb,
              durableStatus,
              durableSuspensionReason,
            );
          }
          if (pathname === '/internal/admin/status') {
            return Response.json({
              roomCode,
              roomGeneration,
              provisioned: true,
              status: durableStatus,
              suspensionReason: durableSuspensionReason,
            });
          }
          if (pathname === '/internal/admin/owner-transfer/commit') {
            expect(linkedAccounts.has(targetAccountId)).toBe(true);
            durableStatus = 'active';
            durableSuspensionReason = null;
            const headers = new Headers({ 'Content-Type': 'application/json' });
            headers.append(
              'Set-Cookie',
              `__Host-mxqr_pro_session_${roomCode}=session-secret; Path=/; HttpOnly; Secure`,
            );
            headers.append(
              'Set-Cookie',
              `__Host-mxqr_pro_owner_${roomCode}=owner-secret; Path=/; HttpOnly; Secure`,
            );
            return new Response(
              JSON.stringify({
                ok: true,
                roomCode,
                roomGeneration,
                status: 'active',
                suspensionReason: null,
                transferId: 'transfer_abcdefghijklmnopqrstuv',
                replayed: false,
                snapshot: { roomCode, status: 'active' },
                session: { expiresAtMs: Date.now() + 60_000 },
              }),
              { headers },
            );
          }
          if (pathname === '/internal/admin/account-authority/purge') {
            durableStatus = 'suspended';
            durableSuspensionReason = 'owner_account_deleted';
            return Response.json({
              ok: true,
              roomCode,
              roomGeneration,
              status: 'suspended',
              suspensionReason: 'owner_account_deleted',
              ownerAuthorityRemoved: true,
              removalId: 'removal_abcdefghijklmnopqrstuv',
              removedOwnerAuthorityEpoch: 9,
              fencedCoordinatorEpoch: 12,
              projectionAcked: false,
              removedSessions: 1,
            });
          }
          expect(pathname).toBe('/internal/admin/account-authority/purge/ack');
          registryRow.status = 'suspended';
          registryRow.suspension_reason = 'owner_account_deleted';
          registryAudits.push({ action: 'room.suspend', result: 'owner_account_deleted' });
          return Response.json({
            ok: true,
            roomCode,
            roomGeneration,
            status: 'suspended',
            suspensionReason: 'owner_account_deleted',
            ownerAuthorityRemoved: true,
            removalId: 'removal_abcdefghijklmnopqrstuv',
            removedOwnerAuthorityEpoch: 9,
            fencedCoordinatorEpoch: 12,
            projectionAcked: true,
            changed: true,
          });
        }),
      })),
    };
    let forwardedPrepare: Request | null = null;
    let prepareAttempts = 0;
    const publicFetch = vi.fn(async (request: Request) => {
      forwardedPrepare = request;
      prepareAttempts += 1;
      expect(linkedAccounts.has(targetAccountId)).toBe(false);
      if (prepareAttempts === 1) {
        return Response.json({ error: 'OWNER_TRANSFER_CLAIM_INVALID' }, { status: 401 });
      }
      if (prepareAttempts === 2) {
        return Response.json({ error: 'OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH' }, { status: 409 });
      }
      const preparedAtMs = Date.now();
      const expiresAtMs = preparedAtMs + 5 * 60 * 1000;
      return Response.json({
        ok: true,
        roomCode,
        roomGeneration,
        status: 'suspended',
        suspensionReason: 'ownership_transfer_pending',
        transferId: 'transfer_abcdefghijklmnopqrstuv',
        commitProof: 'P'.repeat(43),
        targetAccountId,
        previousOwnerAccountId,
        claimGeneration: 11,
        preparedAtMs,
        expiresAtMs,
        committedAtMs: null,
        replayUntilMs: expiresAtMs,
        replayed: false,
      });
    });
    const env = {
      GOOGLE_OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      MXQR_AUTH_SESSION_PEPPER: 'session-pepper-for-tests-at-least-32-bytes',
      MXQR_AUTH_SUBJECT_PEPPER: 'subject-pepper-for-tests-at-least-32-bytes',
      MXQR_OAUTH_STATE_SECRET: 'state-secret-for-tests-at-least-32-bytes',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      MXQR_DEVELOPER_API_KEY_PEPPER: 'developer-pepper-for-tests-at-least-32-bytes',
      MUSIXQUARE_AUTH_DB: authDb,
      MUSIXQUARE_ADMIN_DB: withCentralEntitlementLedger(adminDb, [
        {
          accountId: previousOwnerAccountId,
          roomCode,
          roomGeneration,
          sourceRef: `legacy-backfill:${roomCode}:${roomGeneration}`,
          status: 'active',
        },
      ]),
      DEVELOPER_API_DB: developerDb,
      PRO_ROOM_ADMIN_ROOMS: adminNamespace,
      PRO_SIGNALING_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            const body = (await request.json()) as {
              removalId: string;
              removedOwnerAuthorityEpoch: number;
              fencedCoordinatorEpoch: number;
            };
            return Response.json({
              ok: true,
              roomCode,
              roomGeneration,
              status: 'suspended',
              reason: 'owner_account_deleted',
              fenceStatus: 'installed',
              changed: true,
              removalId: body.removalId,
              removedOwnerAuthorityEpoch: body.removedOwnerAuthorityEpoch,
              fencedCoordinatorEpoch: body.fencedCoordinatorEpoch,
              effectiveCoordinatorEpoch: body.fencedCoordinatorEpoch,
            });
          }),
        })),
      },
      PRO_ROOM_PUBLIC_API: { fetch: publicFetch },
    };

    const transferRequest = () =>
      new Request(`https://musixquare.com/api/pro-room/v1/rooms/${roomCode}/owner-transfer`, {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          Cookie: STUB_SESSION_COOKIE,
        },
        body: JSON.stringify({
          claimToken: ownerTransferClaimFixture({
            roomCode,
            roomGeneration,
            targetAccountId,
            claimGeneration: 11,
          }),
          requestId: 'request_12345678',
        }),
      });

    const invalid = await appWorker.fetch(transferRequest(), env);
    expect(invalid.status).toBe(401);
    await expect(invalid.json()).resolves.toEqual({ error: 'OWNER_TRANSFER_CLAIM_INVALID' });
    expect(linkedAccounts.has(targetAccountId)).toBe(false);

    const mismatch = await appWorker.fetch(transferRequest(), env);
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toEqual({
      error: 'OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH',
    });
    expect(linkedAccounts.has(targetAccountId)).toBe(false);

    const response = await appWorker.fetch(transferRequest(), env);

    await expect(response.json()).resolves.toEqual({
      error: 'OWNER_TRANSFER_TARGET_UNAVAILABLE',
    });
    expect(response.status).toBe(409);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(publicFetch).toHaveBeenCalledTimes(3);
    expect(new URL(forwardedPrepare!.url).pathname).toBe(
      `/v1/rooms/${roomCode}/owner-transfer/prepare`,
    );
    expect(forwardedPrepare!.headers.get('X-MXQR-Account-Assertion')).not.toBeNull();
    expect(targetChecks).toBe(3);
    expect(registryRow).toMatchObject({
      status: 'suspended',
      suspension_reason: 'owner_account_deleted',
      activation_state: 'active',
    });
    expect(durableStatus).toBe('suspended');
    expect(durableSuspensionReason).toBe('owner_account_deleted');
    expect(authorityFence).toMatchObject({
      status: 'active',
      reason: 'owner_account_deleted',
    });
    expect(developerKey.status).toBe('revoked');
    expect(linkedAccounts.has(previousOwnerAccountId)).toBe(false);
    expect(linkedAccounts.has(targetAccountId)).toBe(true);
    expect(registryAudits).toEqual(
      expect.arrayContaining([
        { action: 'owner_transfer.prepare', result: 'success' },
        { action: 'room.suspend', result: 'owner_account_deleted' },
        { action: 'owner_transfer.commit', result: 'target_deleted_during_finalize' },
      ]),
    );
  });

  it('adopts a prepared DO transfer after the D1 saga fill fails and reconciles without persisting secrets', async () => {
    vi.useFakeTimers();
    const startedAtMs = Date.parse('2026-07-20T12:00:00.000Z');
    vi.setSystemTime(startedAtMs);
    const roomCode = '000022';
    const roomGeneration = 8;
    const targetAccountId = 'acct_0123456789abcdefghijkl';
    const previousOwnerAccountId = 'acct_abcdefghijkl0123456789';
    const transferId = 'transfer_abcdefghijklmnopqrstuv';
    const originalRequestId = 'request_12345678';
    const preparedAtMs = startedAtMs - 30_000;
    const expiresAtMs = startedAtMs + 5 * 60_000;
    const committedAtMs = startedAtMs;
    const replayUntilMs = committedAtMs + 10 * 60 * 1000;
    const registryRow: {
      room_code: string;
      label: string;
      status: string;
      suspension_reason: string | null;
      activation_state: string;
      room_generation: number;
      created_at: number;
      updated_at: number;
    } = {
      room_code: roomCode,
      label: 'Replay recovery room',
      status: 'suspended',
      suspension_reason: 'owner_account_deleted',
      activation_state: 'active',
      room_generation: roomGeneration,
      created_at: startedAtMs - 10_000,
      updated_at: startedAtMs - 1_000,
    };
    const registryAudits: Array<{ action: string; result: string }> = [];
    const adminDbBinds: unknown[][] = [];
    let sagaRow: Record<string, unknown> | null = null;
    let issuanceRow: Record<string, unknown> | null = null;
    let failSagaFillOnce = true;
    const adminDb = {
      prepare: vi.fn((sql: string) => {
        const executeRun = (...values: unknown[]) => {
          if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
            registryAudits.push({ action: String(values[1]), result: String(values[2]) });
            return { meta: { changes: 1 } };
          }
          if (/INSERT OR IGNORE INTO mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
            sagaRow ||= {
              room_code: values[0],
              room_generation: values[1],
              claim_generation: null,
              transfer_id: null,
              request_id: values[2],
              target_account_id: values[3],
              previous_owner_account_id: null,
              fence_digest: null,
              state: 'intent',
              intent_at: values[4],
              prepared_at: null,
              expires_at: values[5],
              updated_at: values[4],
            };
            return { meta: { changes: 1 } };
          }
          if (/INSERT OR IGNORE INTO mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
            issuanceRow ||= {
              room_code: values[0],
              room_generation: values[1],
              claim_generation: values[2],
              target_account_id: values[3],
              transfer_id: values[4],
              request_id: values[5],
              state: 'prepared',
              issued_at: values[6],
              expires_at: values[7],
              updated_at: values[8],
            };
            return { meta: { changes: 1 } };
          }
          if (/UPDATE mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
            if (issuanceRow) issuanceRow.state = 'prepared';
            return { meta: { changes: issuanceRow ? 1 : 0 } };
          }
          if (/UPDATE mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
            if (sagaRow) {
              if (/SET claim_generation = \?4/i.test(sql)) {
                if (failSagaFillOnce) {
                  failSagaFillOnce = false;
                  throw new Error('simulated saga fill failure after DO prepare');
                }
                sagaRow.claim_generation = values[3];
                sagaRow.transfer_id = values[4];
                sagaRow.previous_owner_account_id = values[6];
                sagaRow.fence_digest = values[7];
                sagaRow.state = 'prepared';
                sagaRow.prepared_at = values[8];
                sagaRow.expires_at = values[9];
                sagaRow.updated_at = values[10];
              } else {
                sagaRow.state = String(values[4]);
                sagaRow.updated_at = values[5];
              }
            }
            return { meta: { changes: sagaRow ? 1 : 0 } };
          }
          if (/UPDATE mxqr_pro_room_registry/i.test(sql)) {
            if (/SET status = 'suspended'/i.test(sql)) {
              registryRow.status = 'suspended';
              registryRow.suspension_reason = String(values[2]);
              registryRow.activation_state = 'active';
              registryRow.updated_at = Number(values[3]);
              return { meta: { changes: 1 } };
            }
            if (/SET status = \?3/i.test(sql)) {
              registryRow.status = String(values[2]);
              registryRow.suspension_reason = values[3] == null ? null : String(values[3]);
              registryRow.activation_state = String(values[4]);
              registryRow.updated_at = Number(values[5]);
              return { meta: { changes: 1 } };
            }
          }
          return { meta: { changes: 0 } };
        };
        return {
          run: vi.fn(async () => executeRun()),
          all: vi.fn(async () => ({
            results: /pragma table_info\(mxqr_pro_room_registry\)/i.test(sql)
              ? [{ name: 'room_generation' }, { name: 'suspension_reason' }]
              : /pragma table_info\(mxqr_pro_room_admin_audit\)/i.test(sql)
                ? [{ name: 'room_generation' }]
                : /FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql) &&
                    /state NOT IN/i.test(sql) &&
                    sagaRow &&
                    !['complete', 'target_deleted', 'expired', 'superseded'].includes(
                      String(sagaRow.state),
                    )
                  ? [{ ...sagaRow }]
                  : [],
          })),
          bind: vi.fn((...values: unknown[]) => {
            adminDbBinds.push(values);
            return {
              run: vi.fn(async () => executeRun(...values)),
              first: vi.fn(async () => {
                if (/FROM mxqr_pro_room_owner_transfer_intent_admissions/i.test(sql))
                  return values[2] === originalRequestId ? { claim_generation: 12 } : null;
                if (/FROM mxqr_pro_room_registry/i.test(sql) && values[0] === roomCode) {
                  return { ...registryRow };
                }
                if (/FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
                  return sagaRow?.request_id === values[2] ? { ...sagaRow } : null;
                }
                return null;
              }),
              all: vi.fn(async () => ({ results: [] })),
            };
          }),
        };
      }),
    };

    const linkedAccounts = new Set([previousOwnerAccountId]);
    let failPreviousOwnerCleanup = false;
    const authDb = {
      prepare: vi.fn((sql: string) => ({
        bind: vi.fn((...values: unknown[]) => ({
          first: vi.fn(async () => {
            if (/FROM mxqr_account_sessions s/i.test(sql)) {
              return {
                session_hash: 'session-hash',
                created_at: STUB_SESSION_CREATED_AT,
                account_id: targetAccountId,
                last_seen_at: Date.now(),
                expires_at: Date.now() + 60_000,
                nickname: 'Target owner',
                profile_complete: 1,
                status: 'active',
              };
            }
            if (/FROM mxqr_accounts AS account/i.test(sql)) {
              return { account_id: targetAccountId, nickname: 'Target owner' };
            }
            return null;
          }),
          run: vi.fn(async () => {
            if (/INSERT INTO mxqr_account_pro_room_generations/i.test(sql)) {
              linkedAccounts.add(String(values[0]));
              return { meta: { changes: 1 } };
            }
            if (/DELETE FROM mxqr_account_pro_room_generations/i.test(sql)) {
              const accountId = String(values[0]);
              if (accountId === previousOwnerAccountId && failPreviousOwnerCleanup) {
                failPreviousOwnerCleanup = false;
                throw new Error('simulated response-loss boundary');
              }
              linkedAccounts.delete(accountId);
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }),
          all: vi.fn(async () => ({ results: [] })),
        })),
      })),
    };

    const developerKey = { status: 'active' as 'active' | 'revoked' };
    let authorityFence: {
      status: 'active' | 'cleared';
      reason: string;
      fence_digest: string;
      fenced_at: number;
      updated_at: number;
    } | null = null;
    const developerDb = {
      prepare: vi.fn((sql: string) => {
        const bound = (...values: unknown[]) => ({
          run: vi.fn(async () => {
            if (/INSERT INTO mxqr_developer_api_room_authority_fences/i.test(sql)) {
              authorityFence = {
                status: 'active',
                reason: String(values[2]),
                fence_digest: String(values[3]),
                fenced_at: Number(values[4]),
                updated_at: Number(values[4]),
              };
              return { meta: { changes: 1 } };
            }
            if (/UPDATE mxqr_developer_api_keys/i.test(sql)) {
              const changed = developerKey.status === 'active' ? 1 : 0;
              developerKey.status = 'revoked';
              return { meta: { changes: changed } };
            }
            if (/INSERT OR IGNORE INTO mxqr_developer_api_admin_audit/i.test(sql)) {
              return { meta: { changes: 1 } };
            }
            if (/SET status = 'cleared'/i.test(sql)) {
              const currentFence = authorityFence;
              if (currentFence && currentFence.fence_digest === values[2]) {
                currentFence.status = 'cleared';
              }
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }),
          first: vi.fn(async () =>
            /FROM mxqr_developer_api_room_authority_fences/i.test(sql) && authorityFence
              ? { ...authorityFence }
              : null,
          ),
          all: vi.fn(async () => ({
            results:
              /FROM mxqr_developer_api_keys/i.test(sql) &&
              developerKey.status === 'active' &&
              authorityFence?.status === 'active'
                ? [{ key_id: 'ActiveKey0000001' }]
                : [],
          })),
        });
        return { bind: vi.fn(bound), run: vi.fn(async () => bound().run()) };
      }),
      batch: vi.fn(async (statements: Array<{ run: () => Promise<unknown> }>) => {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        return results;
      }),
    };

    let durableStatus: 'suspended' | 'active' = 'suspended';
    let durableSuspensionReason: string | null = 'ownership_transfer_pending';
    let prepared = false;
    let committed = false;
    let commitCalls = 0;
    let reconcileCalls = 0;
    const adminNamespace = {
      idFromName: vi.fn((name: string) => name),
      get: vi.fn(() => ({
        fetch: vi.fn(async (request: Request) => {
          const pathname = new URL(request.url).pathname;
          if (pathname === '/internal/admin/status/project') {
            return projectCanonicalAdminStatusFixture(
              request,
              adminDb,
              durableStatus,
              durableSuspensionReason,
            );
          }
          if (pathname === '/internal/admin/status') {
            return Response.json({
              roomCode,
              roomGeneration,
              provisioned: true,
              status: durableStatus,
              suspensionReason: durableSuspensionReason,
              ownerTransferReconciliation: committed
                ? {
                    phase: 'completed',
                    transferId,
                    claimGeneration: null,
                    requestId: originalRequestId,
                    targetAccountId,
                    previousOwnerAccountId,
                    preparedAtMs,
                    expiresAtMs,
                    committedAtMs,
                    replayUntilMs,
                  }
                : prepared
                  ? {
                      phase: 'pending',
                      transferId,
                      claimGeneration: 12,
                      requestId: originalRequestId,
                      targetAccountId,
                      previousOwnerAccountId,
                      preparedAtMs,
                      expiresAtMs,
                      committedAtMs: null,
                      replayUntilMs: expiresAtMs,
                    }
                  : null,
            });
          }
          expect([
            '/internal/admin/owner-transfer/commit',
            '/internal/admin/owner-transfer/reconcile',
          ]).toContain(pathname);
          const body = (await request.json()) as Record<string, unknown>;
          expect(body.requestId).toBe(originalRequestId);
          if (pathname === '/internal/admin/owner-transfer/reconcile') {
            reconcileCalls += 1;
            expect(Object.keys(body).sort()).toEqual(
              [
                'requestId',
                'revocationReceipt',
                'roomGeneration',
                'targetAccountId',
                'transferId',
              ].sort(),
            );
            expect(body).not.toHaveProperty('commitProof');
          } else {
            commitCalls += 1;
            expect(body.commitProof).toBe('P'.repeat(43));
          }
          committed = true;
          durableStatus = 'active';
          durableSuspensionReason = null;
          if (pathname === '/internal/admin/owner-transfer/reconcile') {
            return Response.json({
              ok: true,
              roomCode,
              roomGeneration,
              status: 'active',
              suspensionReason: null,
              transferId,
              requestId: originalRequestId,
              targetAccountId,
              previousOwnerAccountId,
              replayed: false,
            });
          }
          const responseHeaders = new Headers({ 'Content-Type': 'application/json' });
          responseHeaders.append(
            'Set-Cookie',
            `__Host-mxqr_pro_session_${roomCode}=session-secret; Path=/; HttpOnly; Secure`,
          );
          responseHeaders.append(
            'Set-Cookie',
            `__Host-mxqr_pro_owner_${roomCode}=owner-secret; Path=/; HttpOnly; Secure`,
          );
          return new Response(
            JSON.stringify({
              ok: true,
              roomCode,
              roomGeneration,
              status: 'active',
              suspensionReason: null,
              transferId,
              replayed: commitCalls > 1,
              snapshot: { roomCode, status: 'active' },
              session: { expiresAtMs: Date.now() + 60 * 60 * 1000 },
            }),
            { headers: responseHeaders },
          );
        }),
      })),
    };
    const prepareRequestIds: string[] = [];
    const publicFetch = vi.fn(async (request: Request) => {
      const body = (await request.json()) as { requestId: string };
      prepareRequestIds.push(body.requestId);
      if (!committed) {
        expect(sagaRow).toMatchObject({
          state: 'intent',
          transfer_id: null,
          request_id: originalRequestId,
          target_account_id: targetAccountId,
        });
      }
      if (committed && body.requestId !== originalRequestId) {
        return Response.json({ error: 'OWNER_TRANSFER_CLAIM_USED' }, { status: 409 });
      }
      prepared = true;
      return Response.json({
        ok: true,
        roomCode,
        roomGeneration,
        status: committed ? 'active' : 'suspended',
        suspensionReason: committed ? null : 'ownership_transfer_pending',
        transferId,
        commitProof: 'P'.repeat(43),
        targetAccountId,
        previousOwnerAccountId,
        claimGeneration: committed ? null : 12,
        preparedAtMs,
        expiresAtMs,
        committedAtMs: committed ? committedAtMs : null,
        replayUntilMs: committed ? replayUntilMs : expiresAtMs,
        replayed: committed,
      });
    });
    const env = {
      GOOGLE_OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      MXQR_AUTH_SESSION_PEPPER: 'session-pepper-for-tests-at-least-32-bytes',
      MXQR_AUTH_SUBJECT_PEPPER: 'subject-pepper-for-tests-at-least-32-bytes',
      MXQR_OAUTH_STATE_SECRET: 'state-secret-for-tests-at-least-32-bytes',
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
      MXQR_DEVELOPER_API_KEY_PEPPER: 'developer-pepper-for-tests-at-least-32-bytes',
      MUSIXQUARE_AUTH_DB: authDb,
      MUSIXQUARE_ADMIN_DB: withCentralEntitlementLedger(adminDb, [
        {
          accountId: previousOwnerAccountId,
          roomCode,
          roomGeneration,
          sourceRef: `legacy-backfill:${roomCode}:${roomGeneration}`,
          status: 'active',
        },
      ]),
      DEVELOPER_API_DB: developerDb,
      PRO_ROOM_ADMIN_ROOMS: adminNamespace,
      PRO_ROOM_PUBLIC_API: { fetch: publicFetch },
    };
    const transferRequest = (requestId = originalRequestId) =>
      new Request(`https://musixquare.com/api/pro-room/v1/rooms/${roomCode}/owner-transfer`, {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          Cookie: STUB_SESSION_COOKIE,
        },
        body: JSON.stringify({
          claimToken: ownerTransferClaimFixture({
            roomCode,
            roomGeneration,
            targetAccountId,
            claimGeneration: 12,
          }),
          requestId,
        }),
      });

    const lost = await appWorker.fetch(transferRequest(), env);
    expect(lost.status).toBe(503);
    await expect(lost.json()).resolves.toEqual({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' });
    expect(lost.headers.get('Set-Cookie')).toBeNull();
    expect(prepared).toBe(true);
    expect(committed).toBe(false);
    expect(commitCalls).toBe(0);
    expect(reconcileCalls).toBe(0);
    expect(sagaRow).toMatchObject({ state: 'intent', transfer_id: null });
    expect(registryRow.status).toBe('suspended');
    expect(linkedAccounts.has(previousOwnerAccountId)).toBe(true);
    expect(authorityFence).toBeNull();

    vi.setSystemTime(startedAtMs + 10_000);
    const reconciliationCount = await reconcileOwnerTransferSagasForTests(
      env,
      adminDb,
      startedAtMs + 10_000,
    );
    expect(reconciliationCount).toBe(1);
    expect(committed).toBe(true);
    expect(commitCalls).toBe(0);
    expect(reconcileCalls).toBe(1);
    expect(sagaRow).toMatchObject({ state: 'complete' });
    expect(linkedAccounts.has(previousOwnerAccountId)).toBe(false);
    expect(linkedAccounts.has(targetAccountId)).toBe(true);
    expect(authorityFence).toMatchObject({ status: 'cleared' });

    const replay = await appWorker.fetch(transferRequest(), env);
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toEqual({
      snapshot: { roomCode, status: 'active' },
    });
    expect(replay.headers.get('Set-Cookie')).toContain(
      `__Secure-mxqr_pro_session_${roomCode}=session-secret`,
    );
    expect(replay.headers.get('Set-Cookie')).toContain(
      `__Secure-mxqr_pro_owner_${roomCode}=owner-secret`,
    );
    expect(commitCalls).toBe(1);
    expect(reconcileCalls).toBe(1);
    expect(linkedAccounts.has(previousOwnerAccountId)).toBe(false);
    expect(linkedAccounts.has(targetAccountId)).toBe(true);
    expect(authorityFence).toMatchObject({ status: 'cleared' });
    expect(registryAudits).toEqual(
      expect.arrayContaining([
        { action: 'owner_transfer.prepare', result: 'reconcile_required' },
        { action: 'owner_transfer.commit', result: 'success' },
      ]),
    );

    const differentRequest = await appWorker.fetch(transferRequest('request_abcdefgh'), env);
    expect(differentRequest.status).toBe(401);
    await expect(differentRequest.json()).resolves.toEqual({
      error: 'OWNER_TRANSFER_CLAIM_INVALID',
    });
    expect(differentRequest.headers.get('Set-Cookie')).toBeNull();
    expect(commitCalls).toBe(1);
    expect(reconcileCalls).toBe(1);
    expect(authorityFence).toMatchObject({ status: 'cleared' });
    expect(prepareRequestIds).toEqual([originalRequestId, originalRequestId]);
    const serializedBinds = JSON.stringify(adminDbBinds);
    expect(serializedBinds).not.toContain('20020924');
    expect(serializedBinds).not.toContain('P'.repeat(43));
    expect(serializedBinds).not.toContain('session-secret');
    expect(serializedBinds).not.toContain('owner-secret');
    expect(serializedBinds).not.toContain('C'.repeat(43));
  });

  it('naturally expires unopened claims and pending sagas exactly once during cron reconciliation', async () => {
    const nowMs = 300;
    const issuance = {
      room_code: '000023',
      room_generation: 9,
      claim_generation: 13,
      target_account_id: 'acct_0123456789abcdefghijkl',
      transfer_id: 'transfer_abcdefghijklmnopqrstuv',
      request_id: 'request_12345678',
      state: 'issued',
      issued_at: 100,
      expires_at: 200,
      updated_at: 100,
    };
    const saga = {
      room_code: issuance.room_code,
      room_generation: issuance.room_generation,
      claim_generation: issuance.claim_generation,
      transfer_id: issuance.transfer_id,
      request_id: issuance.request_id,
      target_account_id: issuance.target_account_id,
      previous_owner_account_id: 'acct_abcdefghijkl0123456789',
      fence_digest: 'F'.repeat(43),
      state: 'prepared',
      intent_at: 90,
      prepared_at: 100,
      expires_at: 200,
      updated_at: 100,
    };
    const audits: Array<{ action: string; result: string }> = [];
    const db = {
      prepare: vi.fn((sql: string) => {
        const run = (...values: unknown[]) => {
          if (/^\s*INSERT INTO mxqr_pro_room_admin_audit/i.test(sql)) {
            audits.push({ action: String(values[1]), result: String(values[2]) });
            return { meta: { changes: 1 } };
          }
          if (/UPDATE mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
            if (issuance.state !== 'issued') return { meta: { changes: 0 } };
            const nextState = /SET state = 'expired'/i.test(sql) ? 'expired' : String(values[3]);
            if (issuance.state === 'issued' && nextState === 'expired') {
              audits.push({ action: 'owner_transfer_claim.expire', result: 'expired' });
            }
            issuance.state = nextState;
            issuance.updated_at = Number(values.at(-1));
            return { meta: { changes: 1 } };
          }
          if (/UPDATE mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
            const previousState = saga.state;
            saga.state = String(values[4]);
            saga.updated_at = Number(values[5]);
            if (previousState === 'prepared' && saga.state === 'expired') {
              audits.push({ action: 'owner_transfer.prepare', result: 'expired' });
            }
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        };
        const topLevelResults = () => {
          if (/pragma table_info\(mxqr_pro_room_registry\)/i.test(sql)) {
            return [{ name: 'room_generation' }, { name: 'suspension_reason' }];
          }
          if (/pragma table_info\(mxqr_pro_room_admin_audit\)/i.test(sql)) {
            return [{ name: 'room_generation' }];
          }
          if (/FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql) && /state NOT IN/i.test(sql)) {
            return ['complete', 'target_deleted', 'expired', 'superseded'].includes(saga.state)
              ? []
              : [{ ...saga }];
          }
          return [];
        };
        return {
          run: vi.fn(async () => run()),
          all: vi.fn(async () => ({ results: topLevelResults() })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => run(...values)),
            first: vi.fn(async () =>
              /FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql) ? { ...saga } : null,
            ),
            all: vi.fn(async () => ({
              results:
                /FROM mxqr_pro_room_owner_transfer_issuances/i.test(sql) &&
                /state = 'issued'/i.test(sql) &&
                issuance.state === 'issued' &&
                issuance.expires_at <= Number(values[0])
                  ? [{ ...issuance }]
                  : [],
            })),
          })),
        };
      }),
    };
    const env = {
      MUSIXQUARE_ADMIN_DB: withCentralEntitlementLedger(db, [
        {
          accountId: saga.previous_owner_account_id,
          roomCode: saga.room_code,
          roomGeneration: saga.room_generation,
          sourceRef: `legacy-backfill:${saga.room_code}:${saga.room_generation}`,
          transferRequestId: saga.request_id,
          status: 'transfer_source_active',
        },
        {
          accountId: saga.target_account_id,
          roomCode: saga.room_code,
          roomGeneration: saga.room_generation,
          sourceKind: 'owner_transfer',
          sourceRef: saga.request_id,
          transferRequestId: saga.request_id,
          status: 'reserved',
        },
      ]),
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async () =>
            Response.json({
              roomCode: saga.room_code,
              roomGeneration: saga.room_generation,
              provisioned: true,
              status: 'suspended',
              suspensionReason: 'ownership_transfer_pending',
              ownerTransferReconciliation: {
                phase: 'pending',
                transferId: saga.transfer_id,
                claimGeneration: saga.claim_generation,
                requestId: saga.request_id,
                targetAccountId: saga.target_account_id,
                previousOwnerAccountId: saga.previous_owner_account_id,
                preparedAtMs: saga.prepared_at,
                expiresAtMs: saga.expires_at,
                committedAtMs: null,
                replayUntilMs: saga.expires_at,
              },
            }),
          ),
        })),
      },
    };

    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs)).resolves.toBe(1);
    expect(issuance.state).toBe('expired');
    expect(saga.state).toBe('expired');
    expect(audits).toEqual([
      { action: 'owner_transfer_claim.expire', result: 'expired' },
      { action: 'owner_transfer.prepare', result: 'expired' },
    ]);
    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 1)).resolves.toBe(0);
    expect(audits).toHaveLength(2);
  });

  it('drains fifty expired empty intents before reconciling the next valid transfer', async () => {
    const nowMs = 1_000;
    const emptyRoomCode = '000250';
    const validRoomCode = '000251';
    const targetAccountId = `acct_${'A'.repeat(22)}`;
    const previousOwnerAccountId = `acct_${'B'.repeat(22)}`;
    const validRequestId = 'valid_transfer_request_01';
    const validTransferId = `transfer_${'T'.repeat(22)}`;
    const emptyIntents = Array.from({ length: 50 }, (_, index) => ({
      room_code: emptyRoomCode,
      room_generation: 1,
      claim_generation: null,
      transfer_id: null,
      request_id: `empty_transfer_${String(index).padStart(3, '0')}`,
      target_account_id: targetAccountId,
      previous_owner_account_id: null,
      fence_digest: null,
      state: 'intent',
      intent_at: index + 1,
      prepared_at: null,
      expires_at: 200,
      updated_at: index + 1,
    }));
    const validSaga = {
      room_code: validRoomCode,
      room_generation: 1,
      claim_generation: 9,
      transfer_id: validTransferId,
      request_id: validRequestId,
      target_account_id: targetAccountId,
      previous_owner_account_id: previousOwnerAccountId,
      fence_digest: 'F'.repeat(43),
      state: 'prepared',
      intent_at: 100,
      prepared_at: 100,
      expires_at: 200,
      updated_at: 100,
    };
    const sagas = [...emptyIntents, validSaga];
    let validTargetStatus = 'reserved';
    let validSourcePending = true;

    const db = {
      prepare: vi.fn((sql: string) => {
        const findSaga = (values: unknown[]) => {
          const requestId = String(values[2] || '');
          return sagas.find(
            (saga) =>
              saga.room_code === values[0] &&
              saga.room_generation === Number(values[1]) &&
              saga.request_id === requestId,
          );
        };
        const run = (...values: unknown[]) => {
          if (/UPDATE mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
            const intentUpdate = /state = 'intent'/i.test(sql);
            const requestId = String(values[intentUpdate ? 2 : 3] || '');
            const saga = sagas.find(
              (candidate) =>
                candidate.room_code === values[0] &&
                candidate.room_generation === Number(values[1]) &&
                candidate.request_id === requestId,
            );
            if (!saga) return { meta: { changes: 0 } };
            saga.state = String(values[intentUpdate ? 3 : 4]);
            saga.updated_at = Number(values[intentUpdate ? 4 : 5]);
            return { meta: { changes: 1 } };
          }
          if (
            /UPDATE mxqr_pro_account_entitlements/i.test(sql) &&
            /SET status = 'revoked'/i.test(sql) &&
            values[3] === validRequestId
          ) {
            validTargetStatus = 'revoked';
            return { meta: { changes: 1 } };
          }
          if (
            /UPDATE mxqr_pro_account_entitlements/i.test(sql) &&
            /SET status = CASE status/i.test(sql) &&
            values[3] === validRequestId &&
            validTargetStatus === 'revoked'
          ) {
            validSourcePending = false;
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        };
        const first = (...values: unknown[]) => {
          if (/FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql)) {
            const saga = findSaga(values);
            return saga ? { ...saga } : null;
          }
          if (
            /SELECT entitlement_id, account_id, room_code, room_generation/i.test(sql) &&
            values[0] === validRequestId
          ) {
            return {
              entitlement_id: 1,
              account_id: targetAccountId,
              room_code: validRoomCode,
              room_generation: 1,
              source_kind: 'owner_transfer',
              source_ref: validRequestId,
              transfer_request_id: validRequestId,
              status: validTargetStatus,
            };
          }
          if (
            /SELECT 1 AS pending FROM mxqr_pro_account_entitlements/i.test(sql) &&
            values[2] === validRequestId &&
            validSourcePending
          ) {
            return { pending: 1 };
          }
          return null;
        };
        const all = (...values: unknown[]) => {
          if (/pragma table_info\(mxqr_pro_room_registry\)/i.test(sql)) {
            return [{ name: 'room_generation' }, { name: 'suspension_reason' }];
          }
          if (/pragma table_info\(mxqr_pro_room_admin_audit\)/i.test(sql)) {
            return [{ name: 'room_generation' }];
          }
          if (/FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql) && /state NOT IN/i.test(sql)) {
            return sagas
              .filter(
                (saga) =>
                  !['complete', 'target_deleted', 'expired', 'superseded'].includes(saga.state),
              )
              .sort((left, right) => left.updated_at - right.updated_at)
              .slice(0, 50)
              .map((saga) => ({ ...saga }));
          }
          if (
            /FROM mxqr_pro_room_owner_transfer_issuances/i.test(sql) &&
            /state = 'issued'/i.test(sql)
          ) {
            return [];
          }
          void values;
          return [];
        };
        const statement = {
          run: vi.fn(async () => run()),
          all: vi.fn(async () => ({ results: all() })),
          bind: vi.fn((...values: unknown[]) => ({
            run: vi.fn(async () => run(...values)),
            first: vi.fn(async () => first(...values)),
            all: vi.fn(async () => ({ results: all(...values) })),
          })),
        };
        return statement;
      }),
      batch: vi.fn(async (statements: Array<{ run: () => Promise<unknown> | unknown }>) =>
        Promise.all(statements.map((statement) => statement.run())),
      ),
    };
    const statusReads: string[] = [];
    const env = {
      MUSIXQUARE_ADMIN_DB: db,
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            const roomCode = request.headers.get('x-mxqr-pro-room-code') || '';
            const roomGeneration = Number(request.headers.get('x-mxqr-pro-room-generation') || '');
            statusReads.push(roomCode);
            return Response.json({
              roomCode,
              roomGeneration,
              provisioned: true,
              status: roomCode === validRoomCode ? 'suspended' : 'active',
              suspensionReason: roomCode === validRoomCode ? 'ownership_transfer_pending' : null,
              ownerTransferReconciliation:
                roomCode === validRoomCode
                  ? {
                      phase: 'pending',
                      transferId: validTransferId,
                      claimGeneration: validSaga.claim_generation,
                      requestId: validRequestId,
                      targetAccountId,
                      previousOwnerAccountId,
                      preparedAtMs: validSaga.prepared_at,
                      expiresAtMs: validSaga.expires_at,
                      committedAtMs: null,
                      replayUntilMs: validSaga.expires_at,
                    }
                  : null,
            });
          }),
        })),
      },
    };

    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs)).resolves.toBe(50);
    expect(emptyIntents.every((saga) => saga.state === 'expired')).toBe(true);
    expect(validSaga.state).toBe('prepared');
    expect(statusReads).toHaveLength(50);

    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 1)).resolves.toBe(1);
    expect(validSaga.state).toBe('expired');
    expect(statusReads.at(-1)).toBe(validRoomCode);
    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 2)).resolves.toBe(0);
  });

  it('rotates fifty mismatched intents without mutating their entitlements or starving the next recoverable intent', async () => {
    const nowMs = 1_000;
    const targetAccountId = `acct_${'A'.repeat(22)}`;
    const database = new sqlite.DatabaseSync(':memory:');
    centralEntitlementDatabases.add(database);
    database.exec(adminMetricsSchema);

    const db = {
      prepare: (sql: string) => new CentralEntitlementStatement(database.prepare(sql)),
      batch: async (statements: Array<{ run: () => Promise<unknown> }>) =>
        Promise.all(statements.map((statement) => statement.run())),
    };
    const insertSaga = database.prepare(
      `INSERT INTO mxqr_pro_room_owner_transfer_sagas (
         room_code, room_generation, claim_generation, transfer_id, request_id,
         target_account_id, previous_owner_account_id, fence_digest, state,
         intent_at, prepared_at, expires_at, updated_at
       ) VALUES (?1, ?2, NULL, NULL, ?3, ?4, NULL, NULL, 'intent', ?5, NULL, 200, ?5)`,
    );
    const insertEntitlement = database.prepare(
      `INSERT INTO mxqr_pro_account_entitlements (
         account_id, room_code, room_generation, source_kind, source_ref,
         transfer_request_id, status, created_at, updated_at
       ) VALUES (?1, ?2, 1, 'owner_transfer', ?3, ?3, 'reserved', 1, 1)`,
    );
    const blockers = Array.from({ length: 50 }, (_, index) => {
      const suffix = String(index).padStart(3, '0');
      const saga = {
        roomCode: String(400 + index).padStart(6, '0'),
        requestId: `mismatch_request_${suffix}`,
        mismatchedAccountId: `acct_${index.toString(36).padStart(22, '0')}`,
        mismatchedRoomCode: String(600 + index).padStart(6, '0'),
        updatedAt: index + 1,
      };
      insertSaga.run(saga.roomCode, 1, saga.requestId, targetAccountId, saga.updatedAt);
      insertEntitlement.run(saga.mismatchedAccountId, saga.mismatchedRoomCode, saga.requestId);
      return saga;
    });

    // SQLite accepts integers outside JavaScript's exact range even though
    // D1 exposes them through JS numbers. They must be excluded before LIMIT,
    // not selected and then silently dropped by row normalization.
    for (let index = 0; index < 50; index += 1) {
      insertSaga.run(
        String(700 + index).padStart(6, '0'),
        9_007_199_254_740_992n,
        `unsafe_generation_${String(index).padStart(3, '0')}`,
        targetAccountId,
        0,
      );
    }

    const recoverable = {
      roomCode: '000499',
      requestId: 'recoverable_request_051',
      updatedAt: 100,
    };
    insertSaga.run(
      recoverable.roomCode,
      1,
      recoverable.requestId,
      targetAccountId,
      recoverable.updatedAt,
    );

    const statusReads: string[] = [];
    let terminalMutationApplied = false;
    let timestampMutationApplied = false;
    const env = {
      MUSIXQUARE_ADMIN_DB: db,
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async (request: Request) => {
            const roomCode = request.headers.get('x-mxqr-pro-room-code') || '';
            const roomGeneration = Number(request.headers.get('x-mxqr-pro-room-generation') || '');
            statusReads.push(roomCode);
            if (roomCode === blockers[0]!.roomCode && !terminalMutationApplied) {
              terminalMutationApplied = true;
              database
                .prepare(
                  `UPDATE mxqr_pro_room_owner_transfer_sagas
                      SET state = 'superseded', updated_at = 7777
                    WHERE room_code = ?1 AND room_generation = 1 AND request_id = ?2`,
                )
                .run(roomCode, blockers[0]!.requestId);
            }
            if (roomCode === blockers[1]!.roomCode && !timestampMutationApplied) {
              timestampMutationApplied = true;
              database
                .prepare(
                  `UPDATE mxqr_pro_room_owner_transfer_sagas
                      SET updated_at = 7778
                    WHERE room_code = ?1 AND room_generation = 1 AND request_id = ?2`,
                )
                .run(roomCode, blockers[1]!.requestId);
            }
            return Response.json({
              roomCode,
              roomGeneration,
              provisioned: true,
              status: 'active',
              suspensionReason: null,
              ownerTransferReconciliation: null,
            });
          }),
        })),
      },
    };

    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs)).resolves.toBe(0);
    expect(statusReads).toHaveLength(50);
    expect(statusReads).not.toContain(recoverable.roomCode);
    expect(
      database
        .prepare(
          `SELECT state, updated_at FROM mxqr_pro_room_owner_transfer_sagas
            WHERE room_code = ?1 AND room_generation = 1 AND request_id = ?2`,
        )
        .get(blockers[0]!.roomCode, blockers[0]!.requestId),
    ).toEqual({ state: 'superseded', updated_at: 7777 });
    expect(
      database
        .prepare(
          `SELECT state, updated_at FROM mxqr_pro_room_owner_transfer_sagas
            WHERE room_code = ?1 AND room_generation = 1 AND request_id = ?2`,
        )
        .get(blockers[1]!.roomCode, blockers[1]!.requestId),
    ).toEqual({ state: 'intent', updated_at: 7778 });
    expect(
      database
        .prepare(
          `SELECT COUNT(*) AS count FROM mxqr_pro_room_owner_transfer_sagas
            WHERE request_id LIKE 'mismatch_request_%'
              AND state = 'intent' AND updated_at = ?1`,
        )
        .get(nowMs),
    ).toEqual({ count: 48 });
    expect(
      database
        .prepare(
          `SELECT COUNT(*) AS count FROM mxqr_pro_room_owner_transfer_sagas
            WHERE request_id LIKE 'unsafe_generation_%'
              AND state = 'intent' AND updated_at = 0`,
        )
        .get(),
    ).toEqual({ count: 50 });
    expect(
      database
        .prepare(
          `SELECT COUNT(*) AS count FROM mxqr_pro_account_entitlements
            WHERE source_kind = 'owner_transfer' AND status = 'reserved'`,
        )
        .get(),
    ).toEqual({ count: 50 });

    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 1)).resolves.toBe(1);
    expect(statusReads).toContain(recoverable.roomCode);
    expect(
      database
        .prepare(
          `SELECT state, updated_at FROM mxqr_pro_room_owner_transfer_sagas
            WHERE room_code = ?1 AND room_generation = 1 AND request_id = ?2`,
        )
        .get(recoverable.roomCode, recoverable.requestId),
    ).toEqual({ state: 'expired', updated_at: nowMs + 1 });
    expect(
      database
        .prepare(
          `SELECT COUNT(*) AS count FROM mxqr_pro_room_owner_transfer_sagas
            WHERE request_id LIKE 'mismatch_request_%' AND state = 'expired'`,
        )
        .get(),
    ).toEqual({ count: 0 });
    expect(
      database
        .prepare(
          `SELECT COUNT(*) AS count FROM mxqr_pro_account_entitlements
            WHERE source_kind = 'owner_transfer' AND status <> 'reserved'`,
        )
        .get(),
    ).toEqual({ count: 0 });
  });

  it('terminalizes a decommissioned transfer only after exact tombstone and central cleanup evidence', async () => {
    const nowMs = 1_000;
    const roomCode = '000024';
    const roomGeneration = 10;
    const saga = {
      room_code: roomCode,
      room_generation: roomGeneration,
      claim_generation: 14,
      transfer_id: `transfer_${'T'.repeat(22)}`,
      request_id: 'request_12345678',
      target_account_id: `acct_${'A'.repeat(22)}`,
      previous_owner_account_id: `acct_${'B'.repeat(22)}`,
      fence_digest: 'F'.repeat(43),
      state: 'prepared',
      intent_at: 90,
      prepared_at: 100,
      expires_at: 10_000,
      updated_at: 100,
    };
    const issuance = {
      room_code: roomCode,
      room_generation: roomGeneration,
      claim_generation: saga.claim_generation,
      target_account_id: saga.target_account_id,
      transfer_id: saga.transfer_id,
      request_id: saga.request_id,
      state: 'prepared',
      issued_at: 80,
      expires_at: saga.expires_at,
      updated_at: 100,
    };
    const registry = {
      room_code: roomCode,
      label: 'Decommissioned transfer room',
      status: 'decommissioned',
      suspension_reason: null,
      activation_state: 'unactivated',
      room_generation: roomGeneration,
      created_at: 10,
      updated_at: 900,
    };
    let generationHistory: Record<string, unknown> | null = null;
    const central = {
      entitlement: 'transfer_source_active',
      grant: 'active',
      allocation: 'active',
      redemption: 'fulfilled',
      voucher: 'available',
    };
    let durableGeneration = roomGeneration + 1;
    let failTerminalBatchOnce = true;
    let abortBatches = 0;
    let revokeBatches = 0;
    let terminalBatches = 0;
    // The owner-transfer entitlement identity each abort batch binds (plan
    // step C7-8 names it once): the saga's ids and the sweep time.
    const abortBindings: unknown[][] = [];

    const db = {
      prepare: vi.fn((sql: string) => {
        const run = (...values: unknown[]) => {
          if (
            /^\s*UPDATE mxqr_pro_room_owner_transfer_issuances/i.test(sql) &&
            /SET state = 'superseded'/i.test(sql)
          ) {
            const changed = ['issued', 'prepared'].includes(issuance.state) ? 1 : 0;
            if (changed) {
              issuance.state = 'superseded';
              issuance.updated_at = Number(values[2]);
            }
            return { meta: { changes: changed } };
          }
          if (
            /^\s*UPDATE mxqr_pro_room_owner_transfer_sagas/i.test(sql) &&
            /SET state = 'superseded'/i.test(sql)
          ) {
            const changed = ['complete', 'target_deleted', 'expired', 'superseded'].includes(
              saga.state,
            )
              ? 0
              : 1;
            if (changed) {
              saga.state = 'superseded';
              saga.updated_at = Number(values[5]);
            }
            return { meta: { changes: changed } };
          }
          return { meta: { changes: 0 } };
        };
        const topLevelResults = () => {
          if (/pragma table_info\(mxqr_pro_room_registry\)/i.test(sql)) {
            return [{ name: 'room_generation' }, { name: 'suspension_reason' }];
          }
          if (/pragma table_info\(mxqr_pro_room_admin_audit\)/i.test(sql)) {
            return [{ name: 'room_generation' }];
          }
          if (/FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql) && /state NOT IN/i.test(sql)) {
            return ['complete', 'target_deleted', 'expired', 'superseded'].includes(saga.state)
              ? []
              : [{ ...saga }];
          }
          return [];
        };
        const bound = (...values: unknown[]) => ({
          sql,
          values,
          run: vi.fn(async () => run(...values)),
          first: vi.fn(async () => {
            if (/FROM mxqr_pro_room_registry/i.test(sql)) return { ...registry };
            if (/FROM mxqr_pro_room_generation_history/i.test(sql)) {
              return generationHistory ? { ...generationHistory } : null;
            }
            if (/FROM mxqr_pro_room_owner_transfer_sagas/i.test(sql)) return { ...saga };
            if (/FROM mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
              return ['issued', 'prepared'].includes(issuance.state) ? { pending: 1 } : null;
            }
            return null;
          }),
          all: vi.fn(async () => ({
            results:
              /FROM mxqr_pro_room_owner_transfer_issuances/i.test(sql) &&
              /state = 'issued'/i.test(sql) &&
              issuance.state === 'issued' &&
              issuance.expires_at <= Number(values[0])
                ? [{ ...issuance }]
                : [],
          })),
        });
        return {
          sql,
          run: vi.fn(async () => run()),
          all: vi.fn(async () => ({ results: topLevelResults() })),
          bind: vi.fn(bound),
        };
      }),
      batch: vi.fn(
        async (
          statements: Array<{
            sql: string;
            values?: unknown[];
            run: () => Promise<unknown>;
          }>,
        ) => {
          const sql = statements.map((statement) => statement.sql).join('\n');
          if (/mxqr_pro_room_owner_transfer_issuances/i.test(sql)) {
            terminalBatches += 1;
            if (failTerminalBatchOnce) {
              failTerminalBatchOnce = false;
              throw new Error('simulated terminal batch response loss');
            }
          } else if (/mxqr_pro_grant_vouchers/i.test(sql)) {
            revokeBatches += 1;
          } else {
            abortBatches += 1;
            for (const statement of statements) abortBindings.push(statement.values ?? []);
          }
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          if (/mxqr_pro_grant_vouchers/i.test(sql)) {
            central.entitlement = 'revoked';
            central.grant = 'revoked';
            central.allocation = 'revoked';
            central.redemption = 'revoked';
            central.voucher = 'revoked';
          }
          return results;
        },
      ),
    };
    const env = {
      MUSIXQUARE_ADMIN_DB: db,
      PRO_ROOM_ADMIN_ROOMS: {
        idFromName: vi.fn((name: string) => name),
        get: vi.fn(() => ({
          fetch: vi.fn(async () =>
            Response.json({
              roomCode,
              roomGeneration: durableGeneration,
              provisioned: false,
              status: 'decommissioned',
              suspensionReason: null,
              ownerAccountLinked: false,
              ownerAccountId: null,
              ownerTransferReconciliation: null,
            }),
          ),
        })),
      },
    };

    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs)).resolves.toBe(0);
    expect({ saga: saga.state, issuance: issuance.state, ...central }).toEqual({
      saga: 'prepared',
      issuance: 'prepared',
      entitlement: 'transfer_source_active',
      grant: 'active',
      allocation: 'active',
      redemption: 'fulfilled',
      voucher: 'available',
    });

    durableGeneration = roomGeneration;
    registry.status = 'registered';
    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 1)).resolves.toBe(0);
    expect(revokeBatches).toBe(0);
    expect(saga.state).toBe('prepared');

    registry.status = 'decommissioned';
    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 2)).resolves.toBe(0);
    expect(central).toEqual({
      entitlement: 'revoked',
      grant: 'revoked',
      allocation: 'revoked',
      redemption: 'revoked',
      voucher: 'revoked',
    });
    expect({ saga: saga.state, issuance: issuance.state }).toEqual({
      saga: 'prepared',
      issuance: 'prepared',
    });

    registry.room_generation = roomGeneration + 1;
    registry.status = 'registered';
    generationHistory = {
      room_code: roomCode,
      room_generation: roomGeneration,
      status: 'decommissioned',
      decommissioned_at: nowMs + 2,
    };
    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 3)).resolves.toBe(1);
    expect({ saga: saga.state, issuance: issuance.state }).toEqual({
      saga: 'superseded',
      issuance: 'superseded',
    });
    expect({ abortBatches, revokeBatches, terminalBatches }).toEqual({
      abortBatches: 2,
      revokeBatches: 2,
      terminalBatches: 2,
    });
    const abortIdentity = [saga.target_account_id, roomCode, roomGeneration, saga.request_id];
    expect(abortBindings).toEqual([
      [...abortIdentity, nowMs + 2],
      [...abortIdentity, nowMs + 2],
      [...abortIdentity, nowMs + 3],
      [...abortIdentity, nowMs + 3],
    ]);
    await expect(reconcileOwnerTransferSagasForTests(env, db, nowMs + 4)).resolves.toBe(0);
    expect({ abortBatches, revokeBatches, terminalBatches }).toEqual({
      abortBatches: 2,
      revokeBatches: 2,
      terminalBatches: 2,
    });
  });

  it('exposes a cookie-free same-origin health check through the service binding', async () => {
    const upstreamFetch = vi.fn(async (request: Request) => {
      expect(request.url).toBe('https://pro-room.internal/health');
      expect(request.method).toBe('GET');
      expect(request.headers.get('Accept')).toBe('application/json');
      expect(request.headers.get('Cookie')).toBeNull();
      expect(request.headers.get('Origin')).toBeNull();
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'musixquare-pro-room',
          workerVersionId: 'version-123',
        }),
        {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=60',
            'Set-Cookie': '__Host-must-not-escape=secret; Path=/; HttpOnly; Secure',
          },
        },
      );
    });
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/health', {
        headers: {
          Cookie: '__Host-mxqr_admin=must-not-leak',
          Origin: 'https://evil.example',
          'X-MXQR-Pro-IP-Hash': 'spoofed',
        },
      }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: 'musixquare-pro-room',
      workerVersionId: 'version-123',
    });

    const rejectedMethod = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/health', { method: 'POST' }),
      {},
    );
    expect(rejectedMethod.status).toBe(405);
    expect(rejectedMethod.headers.get('Allow')).toBe('GET, HEAD');

    const rejectedQuery = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/health?cache-bust=1'),
      {},
    );
    expect(rejectedQuery.status).toBe(400);

    const headResponse = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/health', { method: 'HEAD' }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );
    expect(headResponse.status).toBe(200);
    expect(await headResponse.text()).toBe('');
    expect(headResponse.headers.get('Cache-Control')).toBe('no-store, max-age=0');
    expect(upstreamFetch).toHaveBeenCalledTimes(2);
  });

  it('bounds stalled PRO response headers and bodies and cancels their work', async () => {
    vi.useFakeTimers();
    let headerSignal: AbortSignal | null = null;
    const stalledHeaders = appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/health'),
      {
        PRO_ROOM_PUBLIC_API: {
          fetch: vi.fn((request: Request) => {
            headerSignal = request.signal;
            return new Promise<Response>(() => {});
          }),
        },
      },
    );
    await vi.advanceTimersByTimeAsync(5_001);
    const headerResponse = await stalledHeaders;
    expect(headerResponse.status).toBe(502);
    await expect(headerResponse.json()).resolves.toEqual({ error: 'PRO_ROOM_API_UNAVAILABLE' });
    expect((headerSignal as AbortSignal | null)?.aborted).toBe(true);

    const cancel = vi.fn();
    const stalledBody = appWorker.fetch(new Request('https://musixquare.com/api/pro-room/health'), {
      PRO_ROOM_PUBLIC_API: {
        fetch: vi.fn(
          async () =>
            new Response(
              new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode('{"ok":'));
                },
                cancel,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        ),
      },
    });
    await vi.advanceTimersByTimeAsync(5_001);
    const bodyResponse = await stalledBody;
    expect(bodyResponse.status).toBe(502);
    await expect(bodyResponse.json()).resolves.toEqual({ error: 'PRO_ROOM_API_UNAVAILABLE' });
    expect(cancel).toHaveBeenCalledOnce();

    const malformedUtf8 = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/health'),
      {
        PRO_ROOM_PUBLIC_API: {
          fetch: vi.fn(async () => new Response(new Uint8Array([0xc3, 0x28]))),
        },
      },
    );
    expect(malformedUtf8.status).toBe(502);
    await expect(malformedUtf8.json()).resolves.toEqual({ error: 'PRO_ROOM_API_UNAVAILABLE' });
  });

  it.each([
    // The one-field body of Apps up to 8.3.23, which had no receipt. The PRO
    // room refuses it since 2026-10-26; the facade no longer gives it the
    // platform request lifetime.
    { label: 'requestId-free', body: { pin: '12345678' } },
    { label: 'v1', body: { pin: '12345678', requestId: 'session-create-request-0001' } },
  ])('bounds a $label session admission by the App deadline', async ({ body }) => {
    vi.useFakeTimers();
    let upstreamSignal: AbortSignal | null = null;
    const upstreamFetch = vi.fn((request: Request) => {
      upstreamSignal = request.signal;
      return new Promise<Response>(() => undefined);
    });
    let settled = false;
    const pending = appWorker
      .fetch(
        new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.190',
          },
          body: JSON.stringify(body),
        }),
        { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
      )
      .finally(() => {
        settled = true;
      });
    await vi.advanceTimersByTimeAsync(5_001);
    expect(upstreamFetch).toHaveBeenCalledOnce();
    expect(settled).toBe(true);
    const response = await pending;
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({ error: 'PRO_ROOM_API_UNAVAILABLE' });
    expect((upstreamSignal as AbortSignal | null)?.aborted).toBe(true);
  });

  it.each([true, false])(
    'keeps the session actor stable while optional account assertion recovers (PIN: %s)',
    async (withPin) => {
      const accountId = `acct_${'A'.repeat(22)}`;
      let accountSessionReads = 0;
      const authDb = {
        prepare: vi.fn((sql: string) => ({
          bind: vi.fn((..._values: unknown[]) => ({
            first: vi.fn(async () => {
              if (/FROM mxqr_account_sessions s/i.test(sql)) {
                accountSessionReads += 1;
                if (accountSessionReads === 1) throw new Error('temporary account store outage');
                return {
                  session_hash: 'session-hash',
                  created_at: STUB_SESSION_CREATED_AT,
                  account_id: accountId,
                  last_seen_at: Date.now(),
                  expires_at: Date.now() + 60_000,
                  nickname: 'Stable actor',
                  profile_complete: 1,
                  status: 'active',
                };
              }
              return null;
            }),
            run: vi.fn(async () => ({ meta: { changes: 1 } })),
            all: vi.fn(async () => ({ results: [] })),
          })),
        })),
      };
      const adminDb = {
        prepare: vi.fn(() => ({
          bind: vi.fn(() => ({
            first: vi.fn(async () => ({ status: 'registered', room_generation: 0 })),
            all: vi.fn(async () => ({
              results: [{ status: 'registered', room_generation: 0 }],
            })),
          })),
        })),
      };
      const forwarded: Request[] = [];
      const env = {
        GOOGLE_OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
        GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
        MXQR_AUTH_SESSION_PEPPER: 'session-pepper-for-tests-at-least-32-bytes',
        MXQR_AUTH_SUBJECT_PEPPER: 'subject-pepper-for-tests-at-least-32-bytes',
        MXQR_OAUTH_STATE_SECRET: 'state-secret-for-tests-at-least-32-bytes',
        MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
        MUSIXQUARE_AUTH_DB: authDb,
        MUSIXQUARE_ADMIN_DB: adminDb,
        PRO_ROOM_PUBLIC_API: {
          fetch: vi.fn(async (request: Request) => {
            forwarded.push(request);
            return Response.json({ ok: true });
          }),
        },
      };
      const admission = (ip: string) =>
        new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            Cookie: STUB_SESSION_COOKIE,
            'CF-Connecting-IP': ip,
            'X-MXQR-Pro-Session-Actor': 'spoofed-browser-value',
            'X-MXQR-Pro-Entry-Policy': 'optional-v1',
          },
          body: JSON.stringify({
            ...(withPin ? { pin: '12345678' } : {}),
            requestId: 'session-actor-recovery-0001',
          }),
        });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      warn.mockClear();

      expect((await appWorker.fetch(admission('203.0.113.1'), env)).status).toBe(200);
      expect((await appWorker.fetch(admission('203.0.113.2'), env)).status).toBe(200);
      expect(warn.mock.calls).toEqual([
        [
          '[AccountAuth] PRO assertion unavailable',
          { accountRequired: false, errorClass: 'Error' },
        ],
      ]);

      expect(forwarded).toHaveLength(2);
      const actorHints = forwarded.map((request) =>
        request.headers.get('X-MXQR-Pro-Session-Actor'),
      );
      expect(actorHints[0]).toMatch(/^[A-Za-z0-9_-]{43}$/u);
      expect(actorHints[0]).toBe(
        createHmac('sha256', env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET)
          .update(
            ['pro-room-session-actor:v2', '000001', 'session-actor-recovery-0001'].join('\u0000'),
          )
          .digest('base64url'),
      );
      expect(actorHints[1]).toBe(actorHints[0]);
      expect(actorHints).not.toContain('spoofed-browser-value');
      expect(forwarded[0]!.headers.get('X-MXQR-Account-Assertion')).toBeNull();
      expect(forwarded[1]!.headers.get('X-MXQR-Account-Assertion')).not.toBeNull();
      expect(
        forwarded.every(
          (request) => request.headers.get('X-MXQR-Pro-Entry-Policy') === 'optional-v1',
        ),
      ).toBe(true);
      warn.mockRestore();
    },
  );

  it.each(['activation', 'owner-recovery', 'owner-transfer'])(
    'logs why a PRO room %s stopped when the account store fails',
    async (route) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      warn.mockClear();
      const failing = {
        bind: () => ({
          first: async () => {
            throw new Error('D1_ERROR: Network connection lost. session-hash-value');
          },
        }),
      };
      const upstreamFetch = vi.fn(async () => Response.json({ ok: true }));
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com/api/pro-room/v1/rooms/000001/${route}`, {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            Cookie: STUB_SESSION_COOKIE,
          },
          body: '{}',
        }),
        {
          GOOGLE_OAUTH_CLIENT_ID: 'test-client.apps.googleusercontent.com',
          GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
          MXQR_AUTH_SESSION_PEPPER: 'session-pepper-for-tests-at-least-32-bytes',
          MXQR_AUTH_SUBJECT_PEPPER: 'subject-pepper-for-tests-at-least-32-bytes',
          MXQR_OAUTH_STATE_SECRET: 'state-secret-for-tests-at-least-32-bytes',
          MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'assertion-secret-for-tests-at-least-32-bytes',
          MUSIXQUARE_AUTH_DB: { prepare: () => failing },
          MUSIXQUARE_ADMIN_DB: { prepare: () => failing },
          PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch },
        },
      );

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE',
      });
      expect(upstreamFetch).not.toHaveBeenCalled();
      expect(warn.mock.calls).toEqual([
        [
          '[AccountAuth] PRO assertion unavailable',
          { accountRequired: true, errorClass: 'd1_network' },
        ],
      ]);
      warn.mockRestore();
    },
  );

  it.each([
    { requestId: 'optional-admission-invalid-0001', pin: null },
    { requestId: 'optional-admission-invalid-0001', owner: true },
    { requestId: 'short' },
  ])('does not mint a session actor for malformed admission %j', async (body) => {
    const upstreamFetch = vi.fn(async (request: Request) => {
      expect(request.headers.get('X-MXQR-Pro-Session-Actor')).toBeNull();
      return Response.json({ error: 'INVALID_REQUEST' }, { status: 400 });
    });
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
          'X-MXQR-Pro-Session-Actor': 'spoofed-browser-value',
          'X-MXQR-Pro-Entry-Policy': 'optional-v1',
        },
        body: JSON.stringify(body),
      }),
      {
        MXQR_CAPABILITY_SECRET: 'test-capability-secret-at-least-32',
        PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch },
      },
    );
    expect(response.status).toBe(400);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
  });

  it('forwards the public route through the PRO Worker and scopes its cookies to one room', async () => {
    let forwarded: Request | null = null;
    const upstreamFetch = vi.fn(async (request: Request) => {
      forwarded = request;
      const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      headers.append(
        'Set-Cookie',
        '__Host-mxqr_pro_session_000001=session-token; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict',
      );
      headers.append(
        'Set-Cookie',
        '__Host-mxqr_pro_session_renewed_000001=renewed-token; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict',
      );
      headers.append(
        'Set-Cookie',
        '__Host-mxqr_pro_owner_000001=owner-token; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict',
      );
      return new Response(JSON.stringify({ ok: true }), { headers });
    });
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          Cookie:
            '__Host-mxqr_admin=must-not-leak; __Secure-mxqr_pro_session_000001=facade-session; __Secure-mxqr_pro_session_renewed_000001=facade-renewed; __Secure-mxqr_pro_owner_000001=facade-owner; __Secure-mxqr_pro_session_000002=other-room',
          'CF-Connecting-IP': '203.0.113.10',
          'X-MXQR-Pro-Room-Code': '000999',
          'X-MXQR-Pro-IP-Hash': 'spoofed',
        },
        body: JSON.stringify({ pin: '00000001', displayName: 'Peer 1' }),
      }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );

    expect(response.status).toBe(200);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
    expect(forwarded).not.toBeNull();
    expect(forwarded!.url).toBe('https://pro-room.internal/v1/rooms/000001/sessions');
    expect(forwarded!.headers.get('Origin')).toBe('https://musixquare.com');
    expect(forwarded!.headers.get('CF-Connecting-IP')).toBe('203.0.113.10');
    expect(forwarded!.headers.get('X-MXQR-Pro-Room-Code')).toBeNull();
    expect(forwarded!.headers.get('X-MXQR-Pro-IP-Hash')).toBeNull();
    expect(forwarded!.headers.get('Cookie')).toBe(
      '__Host-mxqr_pro_session_000001=facade-session; __Host-mxqr_pro_session_renewed_000001=facade-renewed; __Host-mxqr_pro_owner_000001=facade-owner',
    );
    await expect(forwarded!.json()).resolves.toEqual({
      pin: '00000001',
      displayName: 'Peer 1',
    });

    const getSetCookie = (response.headers as Headers & { getSetCookie?: () => string[] })
      .getSetCookie;
    const setCookies = getSetCookie
      ? getSetCookie.call(response.headers)
      : [response.headers.get('Set-Cookie') || ''];
    expect(setCookies.join('\n')).toContain(
      '__Secure-mxqr_pro_session_000001=session-token; Path=/api/pro-room/v1/rooms/000001;',
    );
    expect(setCookies.join('\n')).toContain(
      '__Secure-mxqr_pro_session_renewed_000001=renewed-token; Path=/api/pro-room/v1/rooms/000001;',
    );
    expect(setCookies.join('\n')).toContain(
      '__Secure-mxqr_pro_owner_000001=owner-token; Path=/api/pro-room/v1/rooms/000001;',
    );
    expect(setCookies.join('\n')).not.toContain('__Host-mxqr_pro_');
  });

  it('finishes a bounded PRO mutation body before invoking the room service', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const upstreamFetch = vi.fn(async (request: Request) => {
      await expect(request.json()).resolves.toEqual({
        pin: '12345678',
        requestId: 'session-create-request-0002',
      });
      return Response.json({ ok: true });
    });
    const body = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value;
        controller.enqueue(new TextEncoder().encode('{"pin":"1234'));
      },
    });
    const responsePromise = appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
        method: 'POST',
        headers: { Origin: 'https://musixquare.com', 'Content-Type': 'application/json' },
        body,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );

    await Promise.resolve();
    await Promise.resolve();
    expect(upstreamFetch).not.toHaveBeenCalled();
    controller.enqueue(
      new TextEncoder().encode('5678","requestId":"session-create-request-0002"}'),
    );
    controller.close();
    const response = await responsePromise;
    expect(response.status).toBe(200);
    expect(upstreamFetch).toHaveBeenCalledOnce();
  });

  it('rejects stalled and oversized PRO bodies without entering the room service', async () => {
    vi.useFakeTimers();
    const upstreamFetch = vi.fn(async () => Response.json({ ok: true }));
    const stalledBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"pin":"'));
      },
    });
    const stalledPromise = appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
        method: 'POST',
        headers: { Origin: 'https://musixquare.com', 'Content-Type': 'application/json' },
        body: stalledBody,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );
    await vi.advanceTimersByTimeAsync(10_001);
    const stalled = await stalledPromise;
    expect(stalled.status).toBe(408);
    await expect(stalled.json()).resolves.toEqual({ error: 'PRO_ROOM_REQUEST_BODY_TIMEOUT' });
    expect(upstreamFetch).not.toHaveBeenCalled();

    vi.useRealTimers();
    const oversizedBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4 * 1024 * 1024));
        controller.enqueue(new Uint8Array([1]));
        controller.close();
      },
    });
    const oversized = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/snapshot', {
        method: 'PUT',
        headers: { Origin: 'https://musixquare.com', 'Content-Type': 'application/json' },
        body: oversizedBody,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );
    expect(oversized.status).toBe(413);
    await expect(oversized.json()).resolves.toEqual({
      error: 'PRO_ROOM_REQUEST_BODY_TOO_LARGE',
    });
    expect(upstreamFetch).not.toHaveBeenCalled();
  });

  it('preserves a supplied Origin for the PRO Worker to reject and fails closed', async () => {
    const upstreamFetch = vi.fn(async (request: Request) => {
      expect(request.headers.get('Origin')).toBe('https://evil.example');
      return new Response(JSON.stringify({ error: 'FORBIDDEN_ORIGIN' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    });
    const rejected = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/bootstrap', {
        headers: { Origin: 'https://evil.example' },
      }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );
    expect(rejected.status).toBe(403);

    const unavailable = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/bootstrap'),
      {},
    );
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('Cache-Control')).toBe('no-store');
    await expect(unavailable.json()).resolves.toEqual({ error: 'PRO_ROOM_API_UNAVAILABLE' });

    const malformed = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/internal/admin/status'),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );
    expect(malformed.status).toBe(404);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
  });

  it('preserves the zero-byte presence entry used by an existing session', async () => {
    const upstreamFetch = vi.fn(async (request: Request) => {
      expect(request.method).toBe('POST');
      expect(request.headers.get('Origin')).toBe('https://musixquare.com');
      expect(request.headers.get('Cookie')).toBe('__Host-mxqr_pro_session_000001=session-token');
      await expect(request.text()).resolves.toBe('');
      return new Response(JSON.stringify({ snapshot: { roomCode: '000001' } }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    });
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/presence/enter', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          Cookie: '__Secure-mxqr_pro_session_000001=session-token',
        },
      }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );

    expect(response.status).toBe(200);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
  });

  it('does not manufacture an Origin for mutation requests that omit it', async () => {
    const upstreamFetch = vi.fn(async (request: Request) => {
      expect(request.method).toBe('POST');
      expect(request.headers.get('Origin')).toBeNull();
      return new Response(JSON.stringify({ error: 'FORBIDDEN_ORIGIN' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    });
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '00000001', displayName: 'Peer 1' }),
      }),
      { PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch } },
    );

    expect(response.status).toBe(403);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
  });
});

describe('Cloudflare app worker public font sheets', () => {
  it('serves /web-fonts/ with the public-page cache policy: never immutable, never no-store', async () => {
    const assetFetch = vi.fn(
      async () =>
        new Response('@font-face{}', {
          headers: {
            'Content-Type': 'text/css; charset=utf-8',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        }),
    );
    for (const path of ['/web-fonts/first.css', '/web-fonts/rest.css', '/web-fonts/stacks.css']) {
      const response = await appWorker.fetch(new Request(`https://musixquare.com${path}`), {
        ASSETS: { fetch: assetFetch },
      });
      expect(response.status, path).toBe(200);
      expect(response.headers.get('Cache-Control'), path).toBe(
        'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
      );
      expect(response.headers.get('Content-Type'), path).toMatch(/^text\/css/u);
      expect(response.headers.get('X-Content-Type-Options'), path).toBe('nosniff');
    }
  });

  it("serves /han-order.js, the public pages' blocking Han order script, with the public-page cache policy", async () => {
    // Every public page waits for it in the head; a stale copy only mirrors
    // the app's resolveHanOrder, so it lives as long as a public page.
    const response = await appWorker.fetch(new Request('https://musixquare.com/han-order.js'), {
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response('document.documentElement;', {
              headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
            }),
        ),
      },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
    );
    expect(response.headers.get('Content-Type')).toMatch(/^text\/javascript/u);
  });

  it('no longer marks the retired design-system font folder immutable', async () => {
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/designsystem/fonts/PretendardVariable.woff2'),
      {
        ASSETS: {
          fetch: vi.fn(
            async () => new Response('wOF2', { headers: { 'Content-Type': 'font/woff2' } }),
          ),
        },
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).not.toBe('public, max-age=31536000, immutable');
  });
});

describe('Cloudflare app worker invite route', () => {
  it.each(['/123456', '/blog', '/blog/conditional-article'])(
    'rewrites a complete shell for %s despite public validators and ranges',
    async (pathname) => {
      const rss = `<rss><channel><item><title>Conditional article</title><link>https://musixquare.com/blog/conditional-article</link><content:encoded><![CDATA[<p>Complete article body</p>]]></content:encoded></item></channel></rss>`;
      const shell =
        '<html><head><meta property="og:title" content="MUSIXQUARE"></head><body>Complete shell<div id="soro-blog"></div></body></html>';
      const fetchAsset = vi.fn(async (request: Request) => {
        if (request.headers.has('If-None-Match')) {
          return new Response(null, { status: 304, headers: { 'Content-Type': 'text/html' } });
        }
        if (request.headers.has('Range')) {
          return new Response('<htm', {
            status: 206,
            headers: { 'Content-Type': 'text/html', 'Content-Range': 'bytes 0-3/999' },
          });
        }
        return new Response(request.method === 'HEAD' ? null : shell, {
          headers: {
            'Content-Type': 'text/html',
            ETag: '"static-shell"',
            'Last-Modified': 'Mon, 01 Jun 2026 00:00:00 GMT',
            'Accept-Ranges': 'bytes',
          },
        });
      });
      const env = {
        ASSETS: { fetch: fetchAsset },
        MUSIXQUARE_ADMIN_DB: createSoroVisibilityDatabase(),
        SORO_RSS_BACKUP: {
          get: async (key: string) => (key === 'soro-rss-latest-good.xml' ? rss : null),
        },
      };
      const conditionalHeaders: Record<string, string>[] = [
        { 'If-None-Match': '"static-shell"', 'If-Modified-Since': 'Mon, 01 Jun 2026 00:00:00 GMT' },
        { Range: 'bytes=0-3', 'If-Range': '"static-shell"' },
      ];
      for (const headers of conditionalHeaders) {
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com${pathname}`, { headers }),
          env,
        );
        expect(response.status).toBe(200);
        expect(response.headers.get('ETag')).not.toBe('"static-shell"');
        expect(response.headers.get('Last-Modified')).toBeNull();
        expect(response.headers.get('Content-Range')).toBeNull();
        expect(response.headers.get('Accept-Ranges')).toBeNull();
        const html = await response.text();
        expect(html).toContain(pathname === '/123456' ? 'Complete shell' : 'Conditional article');
        if (pathname.endsWith('conditional-article'))
          expect(html).toContain('Complete article body');
      }
      for (const [request] of fetchAsset.mock.calls) {
        for (const name of ['If-None-Match', 'If-Modified-Since', 'If-Range', 'Range']) {
          expect(request.headers.has(name)).toBe(false);
        }
      }
    },
  );

  function createAssetEnv() {
    return {
      ASSETS: {
        fetch: vi.fn(async (request: Request) => {
          const url = new URL(request.url);
          const localizedPage = LOCALIZED_PAGE_ASSET_RE.exec(url.pathname);
          if (url.pathname === '/about.html' || localizedPage?.[2] === 'about') {
            return new Response(
              `<html data-mxqr-rooms-opened=""><body>${url.pathname}</body></html>`,
              {
                status: 200,
                headers: {
                  'Content-Type': 'text/html',
                  'Cache-Control': 'public, max-age=999',
                },
              },
            );
          }
          if (localizedPage?.[2] === 'index') {
            return new Response(`<!doctype html><title>${localizedPage[1]} app</title>`, {
              status: 200,
              headers: {
                'Content-Type': 'text/html',
                'Cache-Control': 'public, max-age=999',
              },
            });
          }
          if (url.pathname === '/developers.html') {
            return new Response('<!doctype html><title>Developer API · MUSIXQUARE</title>', {
              status: 200,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            });
          }
          if (url.pathname === '/translate.html') {
            return new Response(
              request.method === 'HEAD'
                ? null
                : '<!doctype html><html lang="en"><head><link rel="canonical" href="https://musixquare.com/translate"></head><body>Translation workspace</body></html>',
              {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              },
            );
          }
          if (url.pathname === '/sitemap.html') {
            return new Response(
              request.method === 'HEAD'
                ? null
                : '<!doctype html><title>Sitemap · MUSIXQUARE</title>',
              {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              },
            );
          }
          if (url.pathname === '/status.html') {
            return new Response(
              request.method === 'HEAD'
                ? null
                : '<!doctype html><title>Status · MUSIXQUARE</title>',
              {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              },
            );
          }
          if (url.pathname === '/sitemap.xml') {
            return new Response(request.method === 'HEAD' ? null : '<urlset></urlset>', {
              status: 200,
              headers: { 'Content-Type': 'application/xml; charset=utf-8' },
            });
          }
          if (
            url.pathname === '/translation-catalogs.json' ||
            url.pathname === '/assets/translation-catalog-pt-br-aBcD1234.json'
          ) {
            return new Response(request.method === 'HEAD' ? null : '{"version":1}', {
              status: 200,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            });
          }
          if (url.pathname === '/404.html') {
            return new Response(request.method === 'HEAD' ? null : CUSTOM_404_HTML, {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            });
          }
          if (url.pathname !== '/index.html') {
            return new Response('not found', {
              status: 404,
              headers: { 'Content-Type': 'text/plain' },
            });
          }
          return new Response(
            [
              '<html><head>',
              '<link rel="canonical" href="https://musixquare.com/" />',
              '<meta property="og:url" content="https://musixquare.com/" />',
              '<meta property="og:title" content="MUSIXQUARE" />',
              '<meta property="og:description" content="Default description" />',
              '<meta property="og:image" content="https://musixquare.com/og-image.png" />',
              '<meta property="og:image:alt" content="MUSIXQUARE" />',
              '<meta name="twitter:title" content="MUSIXQUARE" />',
              '<meta name="twitter:description" content="Default description" />',
              '<meta name="twitter:image" content="https://musixquare.com/og-image.png" />',
              '</head><body><script type="module" src="/assets/main-test.js"></script></body></html>',
            ].join(''),
            {
              status: 200,
              headers: {
                'Content-Type': 'text/html',
                'Cache-Control': 'public, max-age=999',
              },
            },
          );
        }),
      },
    };
  }

  it('redirects HTTP invite URLs to HTTPS before serving the app shell', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('http://musixquare.com/123456'), env);

    expect(response.status).toBe(308);
    expect(response.headers.get('Location')).toBe('https://musixquare.com/123456');
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('canonicalizes every www route to the apex so host-only auth cookies and tabs share one origin', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(
      new Request('https://www.musixquare.com/000001?panel=connect#account'),
      env,
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('Location')).toBe(
      'https://musixquare.com/000001?panel=connect#account',
    );
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('combines HTTP upgrade and www canonicalization into one redirect', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('http://www.musixquare.com/123456'), env);

    expect(response.status).toBe(308);
    expect(response.headers.get('Location')).toBe('https://musixquare.com/123456');
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('combines protocol, host, and invite-path canonicalization into one redirect', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(
      new Request('http://www.musixquare.com/123456/?panel=connect'),
      env,
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('Location')).toBe('https://musixquare.com/123456?panel=connect');
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('keeps localhost HTTP available for worker development', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('http://localhost:8787/123456'), env);

    expect(response.status).toBe(200);
    expect(response.headers.get('X-Invite-Rewrite')).toBe('123456');
    expect(env.ASSETS.fetch).toHaveBeenCalled();
  });

  it('adds UTF-8 charset to the root app shell HTML response', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/'), env);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Pragma')).toBe('no-cache');
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  });

  it("allows the page file's boot preflight, and only it, on every app document", async () => {
    const page = await readFile(new URL('../../../index.html', import.meta.url), 'utf8');
    const preflight = page.match(/<script data-boot-preflight>([\s\S]*?)<\/script>/u)?.[1];
    expect(preflight, 'index.html has no <script data-boot-preflight>').toBeTruthy();
    const source = `'sha256-${createHash('sha256')
      .update(preflight ?? '', 'utf8')
      .digest('base64')}'`;
    const scriptSrc = (response: Response) =>
      (response.headers.get('Content-Security-Policy') || '')
        .split(';')
        .map((value) => value.trim().split(/\s+/u))
        .find(([name]) => name === 'script-src') ?? [];
    const env = createAssetEnv();
    for (const pathname of ['/', '/index.html', '/ko/', '/123456']) {
      const response = await appWorker.fetch(new Request(`https://musixquare.com${pathname}`), env);
      expect(response.status, pathname).toBe(200);
      expect(scriptSrc(response), pathname).toContain(source);
      expect(scriptSrc(response), pathname).not.toContain("'unsafe-inline'");
    }
    // Every other response keeps the shared policy, which equals the static assets' _headers.
    const shared = await appWorker.fetch(
      new Request('https://musixquare.com/api/security-config'),
      {},
    );
    expect(scriptSrc(shared)).not.toContain(source);
  });

  it('keeps the direct service-worker app shell request out of browser and CDN caches', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/index.html'), env);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Pragma')).toBe('no-cache');
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  });

  it('serves every supported non-English locale from its generated app and About assets', async () => {
    for (const locale of NON_ENGLISH_LOCALE_CODES) {
      const appEnv = createAssetEnv();
      const appResponse = await appWorker.fetch(
        new Request(`https://musixquare.com/${locale}/`),
        appEnv,
      );
      expect(appResponse.status).toBe(200);
      expect(appResponse.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
      expect(await appResponse.text()).toContain(`<title>${locale} app</title>`);
      const appAssetRequest = appEnv.ASSETS.fetch.mock.calls[0]?.[0] as Request;
      expect(new URL(appAssetRequest.url).pathname).toBe(`/${locale}/index.html`);

      const aboutEnv = createAssetEnv();
      const aboutResponse = await appWorker.fetch(
        new Request(`https://musixquare.com/${locale}/about`),
        aboutEnv,
      );
      expect(aboutResponse.status).toBe(200);
      expect(aboutResponse.headers.get('Cache-Control')).toBe(
        'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
      );
      expect(await aboutResponse.text()).toContain(`/${locale}/about.html`);
      const aboutAssetRequest = aboutEnv.ASSETS.fetch.mock.calls[0]?.[0] as Request;
      expect(new URL(aboutAssetRequest.url).pathname).toBe(`/${locale}/about.html`);
    }
  });

  it('serves the explicit English app alias from the root shell without changing its SEO canonical', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/en/'), env);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
    expect(await response.text()).toContain('content="https://musixquare.com/"');
    const assetRequest = env.ASSETS.fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(assetRequest.url).pathname).toBe('/index.html');
  });

  it('serves localized app and About pages for HEAD with the same cache boundaries', async () => {
    for (const path of ['/en/', '/ko/']) {
      const appEnv = createAssetEnv();
      const appResponse = await appWorker.fetch(
        new Request(`https://musixquare.com${path}`, { method: 'HEAD' }),
        appEnv,
      );
      expect(appResponse.status).toBe(200);
      expect(appResponse.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
      expect(await appResponse.text()).toBe('');
    }

    const aboutEnv = createAssetEnv();
    const aboutResponse = await appWorker.fetch(
      new Request('https://musixquare.com/ko/about', { method: 'HEAD' }),
      aboutEnv,
    );
    expect(aboutResponse.status).toBe(200);
    expect(aboutResponse.headers.get('Cache-Control')).toBe(
      'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
    );
    expect(await aboutResponse.text()).toBe('');
  });

  it.each(['GET', 'HEAD'] as const)(
    'serves the explicit English About entry without redirecting away its language on %s',
    async (method) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/en/about?campaign=launch#story', {
          method,
          headers: { 'Accept-Language': 'ko-KR' },
        }),
        env,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('Location')).toBeNull();
      expect(response.headers.get('Cache-Control')).toBe(
        'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
      );
      const assetRequest = env.ASSETS.fetch.mock.calls[0]?.[0] as Request;
      expect(new URL(assetRequest.url).pathname).toBe('/about.html');
      if (method === 'HEAD') expect(await response.text()).toBe('');
      else expect(await response.text()).toContain('/about.html');
    },
  );

  it.each([
    ['/en', '/en/'],
    ['/EN/', '/en/'],
    ['/en///', '/en/'],
    ['/EN/INDEX.HTML', '/en/'],
    ['/EN/About/', '/en/about'],
    ['/en/about/', '/en/about'],
    ['/en/about///', '/en/about'],
    ['/en/about.html', '/en/about'],
    ['/KO', '/ko/'],
    ['/KO/', '/ko/'],
    ['/KO///', '/ko/'],
    ['/ko/index.html', '/ko/'],
    ['/ko/index.html/', '/ko/'],
    ['/ko/index.html///', '/ko/'],
    ['/PT-BR/About', '/pt-br/about'],
    ['/pt-br/about/', '/pt-br/about'],
    ['/pt-br/about///', '/pt-br/about'],
    ['/pt-br/about.html', '/pt-br/about'],
    ['/pt-br/about.html///', '/pt-br/about'],
    ['/about/', '/about'],
    ['/about///', '/about'],
    ['/ABOUT', '/about'],
    ['/about.html', '/about'],
    ['/about.html///', '/about'],
    ['/blog/', '/blog'],
    ['/history/', '/history'],
    ['/privacy/', '/privacy'],
    ['/terms/', '/terms'],
    ['/faq/', '/faq'],
    ['/developers/', '/developers'],
    ['/status/', '/status'],
    ['/designsystem/', '/designsystem'],
    ['/blog/index.html', '/blog'],
    ['/history/index.html', '/history'],
    ['/designsystem/index.html', '/designsystem'],
    ['/designsystem/loading.html', '/designsystem/loading'],
    ['/privacy.html', '/privacy'],
    ['/terms.html', '/terms'],
    ['/FAQ.html/', '/faq'],
    ['/developers.html', '/developers'],
    ['/in/', '/id/'],
    ['/iw/', '/he/'],
    ['/no/', '/nb/'],
    ['/tl/', '/fil/'],
    ['/in/about', '/id/about'],
    ['/iw/about/', '/he/about'],
    ['/no/about.html', '/nb/about'],
    ['/tl/about.html/', '/fil/about'],
  ])('redirects locale alias %s to canonical path %s', async (sourcePath, canonicalPath) => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request(`https://musixquare.com${sourcePath}`), env);

    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(`https://musixquare.com${canonicalPath}`);
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['/KO//', '/ko/'],
    ['/EN//', '/en/'],
    ['/EN/About/', '/en/about'],
    ['/TL//', '/fil/'],
    ['/HISTORY/', '/history'],
    ['/faq.html', '/faq'],
    ['/landing', '/about'],
    ['/changelog/', '/history'],
    ['/roadmap', '/history'],
    ['/blog/visible-article/', '/blog/visible-article'],
  ])(
    'preserves query and fragment state while canonicalizing locale alias %s',
    async (sourcePath, canonicalPath) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com${sourcePath}?campaign=launch&panel=connect#settings`),
        env,
      );

      expect(response.status).toBe(301);
      expect(response.headers.get('Location')).toBe(
        `https://musixquare.com${canonicalPath}?campaign=launch&panel=connect#settings`,
      );
      expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    },
  );

  it('redirects legacy About lang queries to canonical locale paths and preserves other queries', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/about?campaign=launch&lang=pt_BR&source=legacy#pricing'),
      env,
    );

    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(
      'https://musixquare.com/pt-br/about?campaign=launch&source=legacy#pricing',
    );
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('leaves unsupported legacy About lang queries on the ordinary About route', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/about?lang=sw'),
      env,
    );

    expect(response.status).toBe(200);
    expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    const assetRequest = env.ASSETS.fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(assetRequest.url).pathname).toBe('/about.html');
  });

  it.each(['/about', '/about.html', '/landing'])(
    'keeps explicit English intent when redirecting the legacy %s language query',
    async (path) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com${path}?lang=en&campaign=launch#story`),
        env,
      );

      expect(response.status).toBe(301);
      expect(response.headers.get('Location')).toBe(
        'https://musixquare.com/en/about?campaign=launch#story',
      );
      expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    },
  );

  it('does not reinterpret unsupported locale-shaped paths as generated locale pages', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/xx/about//'), env);

    expect(response.status).toBe(404);
    expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    const assetRequest = env.ASSETS.fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(assetRequest.url).pathname).toBe('/xx/about//');
  });

  it.each([
    { method: 'GET', forwardedByServiceWorker: false },
    { method: 'HEAD', forwardedByServiceWorker: false },
    { method: 'GET', forwardedByServiceWorker: true },
    { method: 'HEAD', forwardedByServiceWorker: true },
  ] as const)(
    'serves the branded page with a true 404 status on $method (service-worker forwarding: $forwardedByServiceWorker)',
    async ({ method, forwardedByServiceWorker }) => {
      for (const pathname of [
        '/not-a-real-page.html',
        '/nested/not-found',
        '/xx/about',
        '/missing-audit.js',
      ]) {
        const env = createAssetEnv();
        const response = await appWorker.fetch(
          new Request(`https://musixquare.com${pathname}`, {
            method,
            headers: {
              ...(forwardedByServiceWorker
                ? { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'same-origin' }
                : {}),
              Accept: 'text/html,application/xhtml+xml',
              'If-None-Match': '"missing-route"',
              'If-Modified-Since': 'Wed, 02 Sep 2026 00:00:00 GMT',
              'If-Range': '"missing-route"',
              Range: 'bytes=0-99',
            },
          }),
          env,
        );

        expect(response.status, pathname).toBe(404);
        expect(response.headers.get('Content-Type'), pathname).toBe('text/html; charset=utf-8');
        expect(response.headers.get('Cache-Control'), pathname).toBe(
          'no-store, max-age=0, must-revalidate',
        );
        expect(response.headers.get('CDN-Cache-Control'), pathname).toBe('no-store');
        expect(response.headers.get('Cloudflare-CDN-Cache-Control'), pathname).toBe('no-store');
        expect(response.headers.get('Pragma'), pathname).toBe('no-cache');
        expect(response.headers.get('X-Robots-Tag'), pathname).toBe('noindex, nofollow');
        expect(response.headers.get('Content-Security-Policy'), pathname).toContain(
          "default-src 'self'",
        );
        const body = await response.text();
        if (method === 'GET') {
          expect(body, pathname).toContain('data-notice="not-found"');
          expect(body, pathname).toContain('Page not found');
          expect(body, pathname).toContain(
            '<meta property="og:image" content="https://musixquare.com/og-404.png"',
          );
          expect(body, pathname).toContain(
            '<meta name="twitter:image" content="https://musixquare.com/og-404.png"',
          );
        } else {
          expect(body, pathname).toBe('');
        }
        expect(env.ASSETS.fetch, pathname).toHaveBeenCalledTimes(2);
        const [missingAssetRequest, custom404AssetRequest] = env.ASSETS.fetch.mock.calls.map(
          ([assetRequest]) => assetRequest as Request,
        );
        expect(new URL(missingAssetRequest.url).pathname).toBe(pathname);
        expect(new URL(custom404AssetRequest.url).pathname).toBe('/404.html');
        expect(custom404AssetRequest.headers.get('If-None-Match')).toBeNull();
        expect(custom404AssetRequest.headers.get('If-Modified-Since')).toBeNull();
        expect(custom404AssetRequest.headers.get('If-Range')).toBeNull();
        expect(custom404AssetRequest.headers.get('Range')).toBeNull();
      }
    },
  );

  it.each(['GET', 'HEAD'] as const)(
    'keeps the error document itself on a 404 status for %s',
    async (method) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/404.html', { method }),
        env,
      );

      expect(response.status).toBe(404);
      expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
      expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      expect(await response.text()).toBe(method === 'GET' ? CUSTOM_404_HTML : '');
      expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    },
  );

  it('falls back to the original asset 404 when the branded document is unavailable', async () => {
    const env = createAssetEnv();
    env.ASSETS.fetch.mockImplementation(
      async () =>
        new Response('not found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain' },
        }),
    );
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/nested/missing', {
        headers: { Accept: 'text/html' },
      }),
      env,
    );

    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toBe('text/plain');
    expect(await response.text()).toBe('not found');
    expect(env.ASSETS.fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    { accept: 'application/javascript,*/*;q=0.1', destination: '' },
    { accept: 'application/json', destination: 'empty' },
    { accept: 'text/html', destination: 'script' },
    { accept: 'text/html', destination: 'style' },
    { accept: 'text/html', destination: 'image' },
    { accept: 'text/html', destination: 'font' },
  ])(
    'preserves the original asset 404 for non-document requests %#',
    async ({ accept, destination }) => {
      const env = createAssetEnv();
      const headers = new Headers({ Accept: accept });
      if (destination) headers.set('Sec-Fetch-Dest', destination);
      if (destination === 'empty') headers.set('Sec-Fetch-Mode', 'same-origin');
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/missing-audit.js', { headers }),
        env,
      );

      expect(response.status).toBe(404);
      expect(response.headers.get('Content-Type')).toContain('text/plain');
      expect(await response.text()).toBe('not found');
      expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
      const assetRequest = env.ASSETS.fetch.mock.calls[0]?.[0] as Request;
      expect(new URL(assetRequest.url).pathname).toBe('/missing-audit.js');
    },
  );

  it.each([
    '/assets/translation-catalog-ko-aBcD1234.json',
    '/assets/playlist-order-aBcD1234.svg',
    '/landing/missing.webp',
    '/og-missing.png',
  ])('does not let a browser keep the 404 of %s like the file', async (pathname) => {
    // While a deploy spreads, a server still on the other release answers 404
    // for a file that is there a moment later.
    const response = await appWorker.fetch(new Request(`https://musixquare.com${pathname}`), {
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response('not found', {
              status: 404,
              headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
            }),
        ),
      },
    });

    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('serves the canonical Developer API document with static-page cache policy', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/developers'), env);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
    );
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect(await response.text()).toContain('Developer API · MUSIXQUARE');
    expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    const assetRequest = env.ASSETS.fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(assetRequest.url).pathname).toBe('/developers.html');
  });

  it('redirects mixed-case Developer API document URLs to the canonical path', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/Developers'), env);

    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('https://musixquare.com/developers');
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it.each(['GET', 'HEAD'])(
    'serves the English translation workspace for %s with document security and cache headers',
    async (method) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/translate', { method }),
        env,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('X-Robots-Tag')).toBeNull();
      expect(response.headers.get('Content-Security-Policy')).toContain("connect-src 'self'");
      expect(response.headers.get('Content-Security-Policy')).toContain("form-action 'self'");
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Cache-Control')).toBe(
        'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
      );
      expect(await response.text()).toBe(
        method === 'HEAD'
          ? ''
          : '<!doctype html><html lang="en"><head><link rel="canonical" href="https://musixquare.com/translate"></head><body>Translation workspace</body></html>',
      );
      expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
      expect(new URL((env.ASSETS.fetch.mock.calls[0]![0] as Request).url).pathname).toBe(
        '/translate.html',
      );
    },
  );

  it('gives the translation workspace the FAQ document CSP, which admits the analytics loader', async () => {
    const env = {
      ASSETS: {
        fetch: vi.fn(
          async () =>
            new Response('<!doctype html><title>Page</title>', {
              status: 200,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }),
        ),
      },
    };
    const [translate, faq] = await Promise.all(
      ['/translate', '/faq'].map((path) =>
        appWorker.fetch(new Request(`https://musixquare.com${path}`), env),
      ),
    );
    const csp = translate.headers.get('Content-Security-Policy');
    expect(translate.status).toBe(200);
    expect(faq.status).toBe(200);
    expect(csp).toBe(faq.headers.get('Content-Security-Policy'));
    const directive = (name: string) =>
      csp
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name} `))
        ?.split(/\s+/u);
    expect(directive('script-src')).toEqual(
      expect.arrayContaining(["'self'", 'https://static.cloudflareinsights.com']),
    );
    expect(directive('connect-src')).toEqual(
      expect.arrayContaining(["'self'", 'https://cloudflareinsights.com']),
    );
  });

  it.each(['/translate/', '/Translate', '/TRANSLATE.HTML', '/translate.html/'])(
    'canonicalizes translation workspace %s and preserves query/fragment state',
    async (pathname) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com${pathname}?locale=pt-br#workspace`),
        env,
      );
      expect(response.status).toBe(301);
      expect(response.headers.get('Location')).toBe(
        'https://musixquare.com/translate?locale=pt-br#workspace',
      );
      expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    },
  );

  it.each(['GET', 'HEAD'])(
    'serves the sitemap directory for %s as a public secure document without article lookup',
    async (method) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/sitemap', { method }),
        env,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
      expect(response.headers.get('X-Robots-Tag')).toBeNull();
      expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Cache-Control')).toBe(
        'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
      );
      expect(await response.text()).toBe(
        method === 'HEAD' ? '' : '<!doctype html><title>Sitemap · MUSIXQUARE</title>',
      );
      expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
      expect(new URL((env.ASSETS.fetch.mock.calls[0]![0] as Request).url).pathname).toBe(
        '/sitemap.html',
      );
    },
  );

  it.each(['/sitemap/', '/Sitemap', '/SITEMAP.HTML', '/sitemap.html/'])(
    'canonicalizes sitemap directory %s without discarding query or fragment',
    async (pathname) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com${pathname}?from=footer#languages`),
        env,
      );
      expect(response.status).toBe(301);
      expect(response.headers.get('Location')).toBe(
        'https://musixquare.com/sitemap?from=footer#languages',
      );
      expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    },
  );

  it.each(['GET', 'HEAD'])(
    'serves the status page for %s as a public secure document without article lookup',
    async (method) => {
      const env = createAssetEnv();
      // A Soro lookup would read the feed over the network.
      const network = vi.fn(async () => new Response('unexpected', { status: 500 }));
      vi.stubGlobal('fetch', network);
      const [response, sitemap] = await Promise.all(
        ['/status', '/sitemap'].map((path) =>
          appWorker.fetch(new Request(`https://musixquare.com${path}`, { method }), env),
        ),
      );
      expect(response!.status).toBe(200);
      expect(response!.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
      expect(response!.headers.get('X-Robots-Tag')).toBeNull();
      // The same document policy as the other public pages.
      expect(response!.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
      expect(response!.headers.get('Content-Security-Policy')).toBe(
        sitemap!.headers.get('Content-Security-Policy'),
      );
      expect(response!.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response!.headers.get('Cache-Control')).toBe(
        'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
      );
      expect(await response!.text()).toBe(
        method === 'HEAD' ? '' : '<!doctype html><title>Status · MUSIXQUARE</title>',
      );
      const assetPaths = env.ASSETS.fetch.mock.calls.map(
        ([request]) => new URL((request as Request).url).pathname,
      );
      expect(assetPaths.sort()).toEqual(['/sitemap.html', '/status.html']);
      expect(network).not.toHaveBeenCalled();
    },
  );

  it.each(['/status/', '/Status', '/STATUS.HTML', '/status.html', '/status.html/', '/status//'])(
    'canonicalizes status page %s without discarding query or fragment',
    async (pathname) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com${pathname}?fixture=ok#rooms`),
        env,
      );
      expect(response.status).toBe(301);
      expect(response.headers.get('Location')).toBe(
        'https://musixquare.com/status?fixture=ok#rooms',
      );
      expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    },
  );

  it('keeps the XML sitemap independent from the HTML directory route', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/sitemap.xml'), env);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/xml; charset=utf-8');
    expect(response.headers.get('Location')).toBeNull();
    expect(await response.text()).toBe('<urlset></urlset>');
    expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    expect(new URL((env.ASSETS.fetch.mock.calls[0]![0] as Request).url).pathname).toBe(
      '/sitemap.xml',
    );
  });

  it.each([
    ['/translation-catalogs.json', 'no-store'],
    ['/assets/translation-catalog-pt-br-aBcD1234.json', 'public, max-age=31536000, immutable'],
  ])(
    'serves translation catalog %s with %s and existing security headers',
    async (pathname, cacheControl) => {
      const env = createAssetEnv();
      const response = await appWorker.fetch(new Request(`https://musixquare.com${pathname}`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
      expect(response.headers.get('Cache-Control')).toBe(cacheControl);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
      expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
      expect(await response.json()).toEqual({ version: 1 });
      expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    },
  );

  it('serves invite pages for GET with fresh app-shell cache semantics', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(new Request('https://musixquare.com/123456'), env);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('X-Invite-Rewrite')).toBe('123456');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Pragma')).toBe('no-cache');
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(html).toContain('Room 123456 · MUSIXQUARE');
    expect(html).toContain('Join a MUSIXQUARE room with code 123456.');
    // Phone browsers share and bookmark the canonical link, not the address.
    expect(html).toContain('<link rel="canonical" href="https://musixquare.com/123456" />');
    expect(html).toContain('<meta property="og:url" content="https://musixquare.com/123456" />');
    expect(html).not.toContain('href="https://musixquare.com/"');
    expect(html).toContain('/assets/main-test.js');
  });

  it('redirects trailing-slash invite URLs to the canonical room address', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/123456/?panel=connect'),
      env,
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('Location')).toBe('https://musixquare.com/123456?panel=connect');
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('serves invite pages for HEAD instead of falling through to static 404', async () => {
    const env = createAssetEnv();
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/123456', { method: 'HEAD' }),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('X-Invite-Rewrite')).toBe('123456');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0, must-revalidate');
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Pragma')).toBe('no-cache');
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('');
  });
});
