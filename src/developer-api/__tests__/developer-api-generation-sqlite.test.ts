import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import developerApiWorker, {
  cleanupDeveloperApiAudit,
} from '../../../cloudflare/developer-api-worker.ts';
import { runDeveloperApiKeyCli } from '../../../scripts/developer-api-key.mts';

const DEVELOPER_SCHEMA = readFileSync(
  new URL('../../../cloudflare/developer-api.schema.sql', import.meta.url),
  'utf8',
);

const sqlite = (() => {
  try {
    return createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
  } catch {
    return null;
  }
})();

function openDatabase(): DatabaseSync {
  if (!sqlite) throw new Error('node:sqlite is unavailable');
  return new sqlite.DatabaseSync(':memory:');
}

function insertKey(db: DatabaseSync): void {
  db.prepare(
    `INSERT INTO mxqr_developer_api_keys
       (
         key_id,
         room_code,
         room_generation,
         label,
         secret_digest,
         scope_mask,
         status,
         created_at,
         updated_at,
         expires_at
       )
     VALUES (?, '000010', 2, 'immutable key', ?, 1, 'active', 100, 100, 1000)`,
  ).run('ImmutableKey0001', 'a'.repeat(43));
}

(sqlite ? describe : describe.skip)(
  'Developer API incarnation fences against tracked SQLite/D1 schema',
  () => {
    it('keeps generation tombstones permanent while allowing an earlier same-request repair', () => {
      const db = openDatabase();
      try {
        db.exec(DEVELOPER_SCHEMA);
        db.exec(
          `INSERT INTO mxqr_developer_api_room_generation_tombstones
             (room_code, room_generation, request_id, decommissioned_at)
           VALUES ('000010', 2, 'request-a', 200);`,
        );

        db.exec(
          `UPDATE mxqr_developer_api_room_generation_tombstones
           SET decommissioned_at = 150
           WHERE room_code = '000010' AND room_generation = 2;`,
        );

        expect(() =>
          db.exec(
            `UPDATE mxqr_developer_api_room_generation_tombstones
             SET request_id = 'request-b'
             WHERE room_code = '000010' AND room_generation = 2`,
          ),
        ).toThrow(/tombstone_immutable/i);
        expect(() =>
          db.exec(
            `UPDATE mxqr_developer_api_room_generation_tombstones
             SET decommissioned_at = 151
             WHERE room_code = '000010' AND room_generation = 2`,
          ),
        ).toThrow(/tombstone_immutable/i);
        expect(() =>
          db.exec(
            `UPDATE mxqr_developer_api_room_generation_tombstones
             SET room_generation = 3
             WHERE room_code = '000010' AND room_generation = 2`,
          ),
        ).toThrow(/tombstone_immutable/i);
        expect(() =>
          db.exec(
            `DELETE FROM mxqr_developer_api_room_generation_tombstones
             WHERE room_code = '000010' AND room_generation = 2`,
          ),
        ).toThrow(/tombstone_immutable/i);
      } finally {
        db.close();
      }
    });

    it('prevents rebinding a Developer API key to another room incarnation', () => {
      const db = openDatabase();
      try {
        db.exec(DEVELOPER_SCHEMA);
        insertKey(db);

        expect(() =>
          db.exec(
            `UPDATE mxqr_developer_api_keys
             SET room_code = '000011'
             WHERE key_id = 'ImmutableKey0001'`,
          ),
        ).toThrow(/key_incarnation_immutable/i);
        expect(() =>
          db.exec(
            `UPDATE mxqr_developer_api_keys
             SET room_generation = 3
             WHERE key_id = 'ImmutableKey0001'`,
          ),
        ).toThrow(/key_incarnation_immutable/i);

        db.exec(
          `UPDATE mxqr_developer_api_keys
           SET status = 'revoked', revoked_at = 300, updated_at = 300
           WHERE key_id = 'ImmutableKey0001'`,
        );
        expect(
          db
            .prepare(
              `SELECT room_code, room_generation, status
               FROM mxqr_developer_api_keys
               WHERE key_id = 'ImmutableKey0001'`,
            )
            .get(),
        ).toEqual({ room_code: '000010', room_generation: 2, status: 'revoked' });
      } finally {
        db.close();
      }
    });

    it('records a natural-expiry audit when the cleanup preserves the trigger timestamp', () => {
      const db = openDatabase();
      try {
        db.exec(DEVELOPER_SCHEMA);
        insertKey(db);

        db.exec(
          `UPDATE mxqr_developer_api_keys
           SET status = 'revoked',
               revoked_at = expires_at,
               updated_at = CASE
                 WHEN updated_at > expires_at THEN updated_at
                 ELSE expires_at
               END
           WHERE room_code = '000010'
             AND room_generation = 2
             AND status = 'active'
             AND expires_at <= 2000`,
        );

        expect(
          db
            .prepare(
              `SELECT actor_id, action, result, key_id, room_code, room_generation, created_at
               FROM mxqr_developer_api_admin_audit
               WHERE key_id = 'ImmutableKey0001'`,
            )
            .get(),
        ).toEqual({
          actor_id: 'system:expiry',
          action: 'key.expire',
          result: 'expired',
          key_id: 'ImmutableKey0001',
          room_code: '000010',
          room_generation: 2,
          created_at: 1000,
        });
      } finally {
        db.close();
      }
    });
  },
);

const DAY_MS = 24 * 60 * 60 * 1_000;
const NOW_MS = Date.parse('2026-12-26T00:00:00.000Z');

/** A D1 binding over node:sqlite that also reports the changed rows as D1 does. */
function d1(db: DatabaseSync) {
  const statement = (sql: string, values: readonly (string | number | null)[]) => ({
    bind: (...next: (string | number | null)[]) => statement(sql, next),
    first: async () => db.prepare(sql).get(...values) ?? null,
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
  });
  return { prepare: vi.fn((sql: string) => statement(sql, [])) };
}

function insertCommandRecords(db: DatabaseSync, count: number, createdAt: number): void {
  db.prepare(
    `WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < ?)
     INSERT INTO mxqr_developer_api_audit
       (request_id, key_id, room_code, room_generation, action, result, status_code, created_at)
     SELECT 'request-' || n, 'ImmutableKey0001', '000010', 2, 'queue.add', 'applied', 201, ?
       FROM numbers`,
  ).run(count, createdAt);
}

function insertKeyRecord(db: DatabaseSync, action: string, createdAt: number): void {
  db.prepare(
    `INSERT INTO mxqr_developer_api_admin_audit
       (actor_id, action, result, key_id, room_code, room_generation, created_at)
     VALUES ('admin_test', ?, 'done', 'ImmutableKey0001', '000010', 2, ?)`,
  ).run(action, createdAt);
}

const commandRecordTimes = (db: DatabaseSync) =>
  db
    .prepare('SELECT DISTINCT created_at FROM mxqr_developer_api_audit ORDER BY created_at')
    .all()
    .map((row) => row.created_at);
const keyRecords = (db: DatabaseSync) =>
  db.prepare('SELECT action, created_at FROM mxqr_developer_api_admin_audit ORDER BY id').all();

(sqlite ? describe : describe.skip)('Developer API audit retention', () => {
  afterEach(() => vi.restoreAllMocks());

  it('deletes command records after 90 days and key records after 365 days on the schedule', async () => {
    const db = openDatabase();
    try {
      db.exec(DEVELOPER_SCHEMA);
      const commandCutoff = NOW_MS - 90 * DAY_MS;
      const keyCutoff = NOW_MS - 365 * DAY_MS;
      insertCommandRecords(db, 2_500, commandCutoff - 1);
      insertCommandRecords(db, 1, commandCutoff);
      insertCommandRecords(db, 1, NOW_MS);
      insertKeyRecord(db, 'key.issue', keyCutoff - 1);
      insertKeyRecord(db, 'key.revoke', keyCutoff);
      insertKeyRecord(db, 'key.issue', commandCutoff - 1);

      const waits: Promise<unknown>[] = [];
      developerApiWorker.scheduled(
        { scheduledTime: NOW_MS },
        { DEVELOPER_API_DB: d1(db) },
        { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
      );
      await Promise.all(waits);

      expect(commandRecordTimes(db)).toEqual([commandCutoff, NOW_MS]);
      expect(keyRecords(db)).toEqual([
        { action: 'key.revoke', created_at: keyCutoff },
        { action: 'key.issue', created_at: commandCutoff - 1 },
      ]);
    } finally {
      db.close();
    }
  });

  it('does not write the deleted record of an expired key again', async () => {
    const db = openDatabase();
    try {
      db.exec(DEVELOPER_SCHEMA);
      insertKey(db);
      const env = { DEVELOPER_API_DB: d1(db) };
      for (const at of [2_000, NOW_MS, NOW_MS + DAY_MS]) {
        const waits: Promise<unknown>[] = [];
        developerApiWorker.scheduled({ scheduledTime: at }, env, {
          waitUntil: (promise: Promise<unknown>) => waits.push(promise),
        });
        await Promise.all(waits);
        expect(keyRecords(db)).toEqual(
          at === 2_000 ? [{ action: 'key.expire', created_at: 1_000 }] : [],
        );
      }
      expect(db.prepare('SELECT status FROM mxqr_developer_api_keys').get()).toEqual({
        status: 'revoked',
      });
    } finally {
      db.close();
    }
  });

  it('stops after a bounded number of small deletes and leaves the rest to the next run', async () => {
    const run = vi.fn(async () => ({ meta: { changes: 1_000 } }));
    const bind = vi.fn((..._values: unknown[]) => ({ run }));
    await cleanupDeveloperApiAudit({ DEVELOPER_API_DB: { prepare: () => ({ bind }) } }, NOW_MS);
    expect(run).toHaveBeenCalledTimes(100);
    expect(bind).toHaveBeenCalledWith(NOW_MS - 90 * DAY_MS, 1_000);
    expect(bind).toHaveBeenCalledWith(NOW_MS - 365 * DAY_MS, 1_000);
  });

  it('cleans the key records although the command records or the expiry fail', async () => {
    const db = openDatabase();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      db.exec(DEVELOPER_SCHEMA);
      insertKeyRecord(db, 'key.issue', 1_000);
      const database = d1(db);
      const prepare = database.prepare.getMockImplementation()!;
      database.prepare.mockImplementation((sql: string) => {
        if (!sql.includes('mxqr_developer_api_admin_audit')) throw new Error('D1 busy');
        return prepare(sql);
      });
      const waits: Promise<unknown>[] = [];
      developerApiWorker.scheduled(
        { scheduledTime: NOW_MS },
        { DEVELOPER_API_DB: database },
        { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
      );
      await expect(Promise.all(waits)).rejects.toThrow('D1 busy');
      expect(keyRecords(db)).toEqual([]);
      // Each failed step has its own line, which names a class and never the error text.
      expect(warn.mock.calls).toEqual([
        ['[Developer API] Key expiry failed', { errorClass: 'Error' }],
        [
          '[Developer API] Audit cleanup failed',
          { table: 'mxqr_developer_api_audit', errorClass: 'Error' },
        ],
      ]);
    } finally {
      db.close();
    }
  });
});

(sqlite ? describe : describe.skip)('Developer API key revocation from the command line', () => {
  it('leaves one key.revoke record and none for a key that is already revoked', async () => {
    const db = openDatabase();
    try {
      db.exec(DEVELOPER_SCHEMA);
      insertKey(db);
      const revoke = (at: number) =>
        runDeveloperApiKeyCli({
          argv: ['revoke', '--id', 'ImmutableKey0001'],
          env: {},
          now: () => at,
          stdout: { write: () => true },
          // Like D1: each statement runs in order, and only its own rows come back.
          execute: (sql: string) =>
            sql
              .split(';')
              .filter((statement) => statement.trim())
              .flatMap((statement) => db.prepare(statement).all()),
        });
      await expect(revoke(300)).resolves.toEqual({ revoked: true, keyId: 'ImmutableKey0001' });
      await expect(revoke(400)).rejects.toThrow('missing or already revoked');
      expect(db.prepare('SELECT * FROM mxqr_developer_api_admin_audit').all()).toEqual([
        {
          id: 1,
          actor_id: 'operator:cli',
          action: 'key.revoke',
          result: 'revoked',
          key_id: 'ImmutableKey0001',
          room_code: '000010',
          room_generation: 2,
          created_at: 300,
        },
      ]);
    } finally {
      db.close();
    }
  });
});
