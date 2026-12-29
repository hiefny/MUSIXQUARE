import { createDecipheriv, createHash, createHmac } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import appWorker from '../../../cloudflare/app-worker.ts';
import {
  cleanupPendingAccountDeletions,
  cleanupExpiredAccountSessions,
  handleAccountAuthRequest,
  recordAccountProRoomLink,
  retireAccountProRoomLinks,
  resetAccountAuthCachesForTests,
  resolveAccountSession,
} from '../../../cloudflare/account-auth.ts';
import {
  ACCOUNT_ASSERTION_AUDIENCE_PRO_ROOM,
  ACCOUNT_ASSERTION_HEADER,
  verifyAccountAssertion,
} from '../../../cloudflare/account-assertion.ts';
import {
  verifyStandardRoomAccountAssertion,
  verifyStandardRoomAccountDeletionAssertion,
} from '../../../cloudflare/standard-room-account-assertion.ts';
import { accountSessionCookie } from './helpers/account-session-cookie.ts';

function createAppExecutionContextFixture() {
  return {
    waitUntil(promise: Promise<unknown>): void {
      promise.catch((error) => {
        console.error('[TestExecutionContext] waitUntil task rejected', error);
      });
    },
  };
}

interface AccountRow {
  account_id: string;
  google_subject_hash: string;
  nickname: string | null;
  nickname_key: string | null;
  profile_complete: number;
  status: 'active' | 'disabled';
  created_at: number;
  updated_at: number;
}

interface SessionRow {
  session_hash: string;
  account_id: string;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
}

interface AccountStatsRow {
  account_id: string;
  session_count: number;
  listening_seconds: number;
  track_count: number;
}

interface DeletedSessionRow {
  session_hash: string;
  account_id: string;
  deleted_at: number;
  expires_at: number;
}

interface FlowRow {
  state_hash: string;
  created_at: number;
  expires_at: number;
}

interface ProRoomLinkRow {
  account_id: string;
  room_code: string;
  room_generation?: number;
  first_linked_at: number;
  last_seen_at: number;
}

class FakeStatement {
  constructor(
    private readonly db: FakeAuthDb,
    readonly sql: string,
    readonly values: unknown[] = [],
  ) {}

  bind(...values: unknown[]): FakeStatement {
    return new FakeStatement(this.db, this.sql, values);
  }

  async first(): Promise<Record<string, unknown> | null> {
    return this.db.first(this.sql, this.values);
  }

  async all(): Promise<{ results: Record<string, unknown>[] }> {
    return { results: await this.db.all(this.sql, this.values) };
  }

  async run(): Promise<{ success: true; meta: { changes: number } }> {
    return this.db.run(this.sql, this.values);
  }
}

/** A sign-in step a browser opened as a page answers with one: fixed text, a way back, no code. */
async function expectSignInProblemPage(
  response: Response | null | undefined,
  problem: 'expired' | 'error',
): Promise<void> {
  expect(response?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  expect(response?.headers.get('Cache-Control')).toContain('no-store');
  const html = await response!.text();
  expect(html).toContain(`data-account-problem="${problem}"`);
  expect(html).toContain('id="account-complete-close"');
  expect(html).not.toMatch(/AUTH_|authorization-code|state=/u);
}

class FakeAuthDb {
  readonly accounts = new Map<string, AccountRow>();
  readonly accountBySubject = new Map<string, string>();
  readonly sessions = new Map<string, SessionRow>();
  readonly accountStats = new Map<string, AccountStatsRow>();
  readonly deletedSessions = new Map<string, DeletedSessionRow>();
  readonly flows = new Map<string, FlowRow>();
  readonly proRoomLinks = new Map<string, ProRoomLinkRow>();
  readonly accountDeletions = new Map<string, number>();
  readonly boundValues: unknown[][] = [];
  fail = false;
  nicknameWriteError: Error | null = null;
  sessionTouchError: Error | null = null;
  sessionTouchGate: Promise<void> | null = null;
  sessionTouchChanges = 0;

  prepare(sql: string): FakeStatement {
    return new FakeStatement(this, sql);
  }

  async batch(statements: FakeStatement[]): Promise<unknown[]> {
    const accountSnapshot = new Map(this.accounts);
    const subjectSnapshot = new Map(this.accountBySubject);
    const sessionSnapshot = new Map(this.sessions);
    const accountStatsSnapshot = new Map(this.accountStats);
    const deletedSessionSnapshot = new Map(this.deletedSessions);
    const flowSnapshot = new Map(this.flows);
    const proRoomLinkSnapshot = new Map(this.proRoomLinks);
    const accountDeletionSnapshot = new Map(this.accountDeletions);
    try {
      const output = [];
      for (const statement of statements) output.push(await statement.run());
      return output;
    } catch (error) {
      this.accounts.clear();
      this.accountBySubject.clear();
      this.sessions.clear();
      this.accountStats.clear();
      this.deletedSessions.clear();
      this.flows.clear();
      this.proRoomLinks.clear();
      this.accountDeletions.clear();
      for (const entry of accountSnapshot) this.accounts.set(...entry);
      for (const entry of subjectSnapshot) this.accountBySubject.set(...entry);
      for (const entry of sessionSnapshot) this.sessions.set(...entry);
      for (const entry of accountStatsSnapshot) this.accountStats.set(...entry);
      for (const entry of deletedSessionSnapshot) this.deletedSessions.set(...entry);
      for (const entry of flowSnapshot) this.flows.set(...entry);
      for (const entry of proRoomLinkSnapshot) this.proRoomLinks.set(...entry);
      for (const entry of accountDeletionSnapshot) this.accountDeletions.set(...entry);
      throw error;
    }
  }

  async all(sql: string, values: unknown[]): Promise<Record<string, unknown>[]> {
    this.assertAvailable();
    this.boundValues.push([...values]);
    const normalized = normalizeSql(sql);
    if (normalized.includes('from mxqr_account_pro_room_generations')) {
      const accountId = String(values[0]);
      return [...this.proRoomLinks.values()]
        .filter((row) => row.account_id === accountId)
        .sort(
          (left, right) =>
            left.room_code.localeCompare(right.room_code) ||
            (left.room_generation ?? 0) - (right.room_generation ?? 0),
        )
        .slice(0, Number(values[1]) || 1001)
        .map((row) => ({
          room_code: row.room_code,
          room_generation: row.room_generation ?? 0,
        }));
    }
    if (normalized.includes('from mxqr_account_pro_rooms')) {
      const accountId = String(values[0]);
      return [...this.proRoomLinks.values()]
        .filter((row) => row.account_id === accountId)
        .sort((left, right) => left.room_code.localeCompare(right.room_code))
        .slice(0, Number(values[1]) || 1001)
        .map((row) => ({ room_code: row.room_code }));
    }
    if (normalized.includes('from mxqr_account_deletions')) {
      const requestedAccountId = normalized.includes('where account_id = ?1')
        ? String(values[0])
        : null;
      const startedAtCutoff =
        requestedAccountId === null && normalized.includes('where started_at <= ?1')
          ? Number(values[0])
          : Number.POSITIVE_INFINITY;
      const limit = requestedAccountId ? 1 : Number(values[1] ?? values[0]) || 4;
      return [...this.accountDeletions.entries()]
        .filter(
          ([accountId, startedAt]) =>
            (requestedAccountId === null || accountId === requestedAccountId) &&
            startedAt <= startedAtCutoff,
        )
        .sort(
          ([leftAccountId, leftStartedAt], [rightAccountId, rightStartedAt]) =>
            leftStartedAt - rightStartedAt || leftAccountId.localeCompare(rightAccountId),
        )
        .slice(0, limit)
        .map(([account_id, started_at]) => ({ account_id, started_at }));
    }
    // No account of this double has a key from before the current comparison.
    if (normalized.includes('nickname_key glob ?1')) return [];
    const row = await this.first(sql, values);
    return row ? [row] : [];
  }

  async first(sql: string, values: unknown[]): Promise<Record<string, unknown> | null> {
    this.assertAvailable();
    this.boundValues.push([...values]);
    const normalized = normalizeSql(sql);
    if (normalized.includes('from mxqr_accounts') && normalized.includes('nickname_key = ?1')) {
      const nicknameKey = String(values[0]);
      const account = [...this.accounts.values()].find((row) => row.nickname_key === nicknameKey);
      return account ? { account_id: account.account_id } : null;
    }
    if (normalized.includes('from mxqr_accounts') && normalized.includes('google_subject_hash')) {
      const accountId = this.accountBySubject.get(String(values[0]));
      const account = accountId ? this.accounts.get(accountId) : null;
      return account ? { ...account } : null;
    }
    if (normalized.startsWith('select status from mxqr_accounts where account_id = ?1')) {
      const account = this.accounts.get(String(values[0]));
      return account ? { status: account.status } : null;
    }
    if (normalized.includes('from mxqr_account_sessions s')) {
      const session = this.sessions.get(String(values[0]));
      const account = session ? this.accounts.get(session.account_id) : null;
      return session && account
        ? {
            ...session,
            nickname: account.nickname,
            profile_complete: account.profile_complete,
            status: account.status,
          }
        : null;
    }
    if (normalized.includes('from mxqr_account_stats')) {
      const stats = this.accountStats.get(String(values[0]));
      return stats ? { ...stats } : null;
    }
    if (normalized.includes('from mxqr_account_deleted_sessions')) {
      const deletedSession = this.deletedSessions.get(String(values[0]));
      return deletedSession ? { ...deletedSession } : null;
    }
    throw new Error(`Unexpected D1 first: ${normalized}`);
  }

  async run(sql: string, values: unknown[]): Promise<{ success: true; meta: { changes: number } }> {
    this.assertAvailable();
    this.boundValues.push([...values]);
    const normalized = normalizeSql(sql);

    if (
      normalized.startsWith('insert into mxqr_oauth_flows') ||
      normalized.startsWith('insert or ignore into mxqr_oauth_flows')
    ) {
      const [stateHash, createdAt, expiresAt] = values as [string, number, number];
      if (this.flows.has(stateHash)) return changed(0);
      this.flows.set(stateHash, {
        state_hash: stateHash,
        created_at: createdAt,
        expires_at: expiresAt,
      });
      return changed(1);
    }
    if (
      normalized.startsWith('delete from mxqr_oauth_flows') &&
      normalized.includes('state_hash = ?1')
    ) {
      const [stateHash, now] = values as [string, number];
      const flow = this.flows.get(stateHash);
      if (!flow || flow.expires_at <= now) return changed(0);
      this.flows.delete(stateHash);
      return changed(1);
    }
    if (
      normalized.startsWith('delete from mxqr_oauth_flows') &&
      normalized.includes('expires_at <= ?1')
    ) {
      const now = Number(values[0]);
      let count = 0;
      for (const [key, flow] of this.flows) {
        if (flow.expires_at <= now) {
          this.flows.delete(key);
          count += 1;
        }
      }
      return changed(count);
    }
    if (normalized.startsWith('insert into mxqr_accounts')) {
      const [proposedId, subjectHash, now] = values as [string, string, number];
      const currentId = this.accountBySubject.get(subjectHash);
      if (currentId) {
        const current = this.accounts.get(currentId)!;
        current.updated_at = now;
        return changed(1);
      }
      const account: AccountRow = {
        account_id: proposedId,
        google_subject_hash: subjectHash,
        nickname: null,
        nickname_key: null,
        profile_complete: 0,
        status: 'active',
        created_at: now,
        updated_at: now,
      };
      this.accounts.set(proposedId, account);
      this.accountBySubject.set(subjectHash, proposedId);
      return changed(1);
    }
    if (normalized.startsWith('insert into mxqr_account_sessions')) {
      const [sessionHash, accountId, now, expiresAt] = values as [string, string, number, number];
      this.sessions.set(sessionHash, {
        session_hash: sessionHash,
        account_id: accountId,
        created_at: now,
        last_seen_at: now,
        expires_at: expiresAt,
      });
      return changed(1);
    }
    if (normalized.startsWith('insert into mxqr_account_stats')) {
      const [accountId, sessionDelta, listeningDelta, trackDelta, totalMax] = values as [
        string,
        number,
        number,
        number,
        number,
      ];
      const account = this.accounts.get(accountId);
      if (!account || account.status !== 'active' || this.accountDeletions.has(accountId)) {
        return changed(0);
      }
      const current = this.accountStats.get(accountId) ?? {
        account_id: accountId,
        session_count: 0,
        listening_seconds: 0,
        track_count: 0,
      };
      if (
        current.session_count > totalMax - sessionDelta ||
        current.listening_seconds > totalMax - listeningDelta ||
        current.track_count > totalMax - trackDelta
      ) {
        return changed(0);
      }
      this.accountStats.set(accountId, {
        account_id: accountId,
        session_count: current.session_count + sessionDelta,
        listening_seconds: current.listening_seconds + listeningDelta,
        track_count: current.track_count + trackDelta,
      });
      return changed(1);
    }
    if (normalized.startsWith('insert or replace into mxqr_account_deleted_sessions')) {
      const [accountId, deletedAt, expiresAt] = values as [string, number, number];
      let count = 0;
      for (const session of this.sessions.values()) {
        if (session.account_id !== accountId) continue;
        this.deletedSessions.set(session.session_hash, {
          session_hash: session.session_hash,
          account_id: accountId,
          deleted_at: deletedAt,
          expires_at: expiresAt,
        });
        count += 1;
      }
      return changed(count);
    }
    if (normalized.startsWith('insert into mxqr_account_pro_room_generations')) {
      const [accountId, roomCode, roomGeneration, now, maxLinks] = values as [
        string,
        string,
        number,
        number,
        number,
      ];
      const account = this.accounts.get(accountId);
      const deletionStartedAt = this.accountDeletions.get(accountId);
      if (!account || account.status !== 'active' || deletionStartedAt !== undefined) {
        return changed(0);
      }
      const key =
        roomGeneration === 0
          ? `${accountId}:${roomCode}`
          : `${accountId}:${roomCode}:${roomGeneration}`;
      const existing = this.proRoomLinks.get(key);
      const accountLinkCount = [...this.proRoomLinks.values()].filter(
        (row) => row.account_id === accountId,
      ).length;
      if (!existing && accountLinkCount >= maxLinks) return changed(0);
      this.proRoomLinks.set(key, {
        account_id: accountId,
        room_code: roomCode,
        room_generation: roomGeneration,
        first_linked_at: existing?.first_linked_at ?? now,
        last_seen_at: now,
      });
      return changed(1);
    }
    if (normalized.startsWith('delete from mxqr_account_pro_room_generations')) {
      if (normalized.includes('where (room_code = ?1 and room_generation = ?2)')) {
        let count = 0;
        for (const [key, row] of this.proRoomLinks) {
          if (row.room_code === values[0] && (row.room_generation ?? 0) === values[1]) {
            this.proRoomLinks.delete(key);
            count += 1;
          }
        }
        return changed(count);
      }
      const accountId = String(values[0]);
      const exactRoomCode = normalized.includes('room_code = ?2') ? String(values[1]) : null;
      const exactGeneration = normalized.includes('room_generation = ?3')
        ? Number(values[2])
        : null;
      let count = 0;
      for (const [key, row] of this.proRoomLinks) {
        if (
          row.account_id !== accountId ||
          (exactRoomCode !== null && row.room_code !== exactRoomCode) ||
          (exactGeneration !== null && (row.room_generation ?? 0) !== exactGeneration)
        ) {
          continue;
        }
        this.proRoomLinks.delete(key);
        count += 1;
      }
      return changed(count);
    }
    if (normalized.startsWith('insert into mxqr_account_deletions')) {
      const [accountId, startedAt, staleBefore] = values as [string, number, number];
      const existing = this.accountDeletions.get(accountId);
      if (!this.accounts.has(accountId) || (existing !== undefined && existing > staleBefore)) {
        return changed(0);
      }
      this.accountDeletions.set(accountId, startedAt);
      return changed(1);
    }
    if (normalized.startsWith('update mxqr_account_deletions set started_at = ?3')) {
      const [accountId, originalStartedAt, nextStartedAt] = values as [string, number, number];
      if (this.accountDeletions.get(accountId) !== originalStartedAt) return changed(0);
      this.accountDeletions.set(accountId, nextStartedAt);
      return changed(1);
    }
    if (normalized.startsWith('update mxqr_account_sessions set last_seen_at')) {
      if (this.sessionTouchGate) await this.sessionTouchGate;
      if (this.sessionTouchError) throw this.sessionTouchError;
      const [lastSeenAt, sessionHash, staleBefore] = values as [number, string, number];
      const session = this.sessions.get(sessionHash);
      if (!session) return changed(0);
      if (session.last_seen_at > staleBefore || session.last_seen_at >= lastSeenAt) {
        return changed(0);
      }
      session.last_seen_at = lastSeenAt;
      this.sessionTouchChanges += 1;
      return changed(1);
    }
    if (normalized.startsWith('update mxqr_accounts set updated_at = max(updated_at, ?1)')) {
      const [updatedAt, sessionHash] = values as [number, string];
      const session = this.sessions.get(sessionHash);
      if (!session || session.last_seen_at !== updatedAt) return changed(0);
      const account = this.accounts.get(session.account_id);
      if (!account || account.status !== 'active' || account.updated_at >= updatedAt) {
        return changed(0);
      }
      account.updated_at = updatedAt;
      return changed(1);
    }
    if (normalized.startsWith("update mxqr_accounts set status = 'disabled'")) {
      const [accountId, updatedAt] = values as [string, number];
      const account = this.accounts.get(accountId);
      if (!account || account.status !== 'active') return changed(0);
      account.status = 'disabled';
      account.updated_at = updatedAt;
      return changed(1);
    }
    if (
      normalized.startsWith('delete from mxqr_account_sessions') &&
      normalized.includes('session_hash = ?1')
    ) {
      return changed(this.sessions.delete(String(values[0])) ? 1 : 0);
    }
    if (
      normalized.startsWith('delete from mxqr_account_sessions') &&
      normalized.includes('session_hash <> ?2')
    ) {
      const [accountId, retainedHash] = values as [string, string];
      const retainedOthers = [...this.sessions.values()]
        .filter(
          (session) => session.account_id === accountId && session.session_hash !== retainedHash,
        )
        .sort(
          (left, right) =>
            right.last_seen_at - left.last_seen_at ||
            right.created_at - left.created_at ||
            right.session_hash.localeCompare(left.session_hash),
        )
        .slice(0, 127);
      const retained = new Set(retainedOthers.map((session) => session.session_hash));
      let count = 0;
      for (const [key, session] of this.sessions) {
        if (
          session.account_id === accountId &&
          key !== retainedHash &&
          !retained.has(session.session_hash)
        ) {
          this.sessions.delete(key);
          count += 1;
        }
      }
      return changed(count);
    }
    if (normalized.startsWith('delete from mxqr_account_deleted_sessions')) {
      if (normalized.includes('session_hash = ?1')) {
        return changed(this.deletedSessions.delete(String(values[0])) ? 1 : 0);
      }
      if (normalized.includes('expires_at <= ?1')) {
        const now = Number(values[0]);
        let count = 0;
        for (const [key, session] of this.deletedSessions) {
          if (session.expires_at <= now) {
            this.deletedSessions.delete(key);
            count += 1;
          }
        }
        return changed(count);
      }
    }
    if (
      normalized.startsWith('delete from mxqr_account_sessions') &&
      normalized.includes('account_id = ?1')
    ) {
      const accountId = String(values[0]);
      let count = 0;
      for (const [key, session] of this.sessions) {
        if (session.account_id === accountId) {
          this.sessions.delete(key);
          count += 1;
        }
      }
      return changed(count);
    }
    if (normalized.startsWith('delete from mxqr_account_pro_rooms')) {
      const accountId = String(values[0]);
      const exactRoomCode = normalized.includes('room_code = ?2') ? String(values[1]) : null;
      let count = 0;
      for (const [key, row] of this.proRoomLinks) {
        if (
          row.account_id !== accountId ||
          (exactRoomCode !== null && row.room_code !== exactRoomCode)
        ) {
          continue;
        }
        this.proRoomLinks.delete(key);
        count += 1;
      }
      return changed(count);
    }
    if (normalized.startsWith('delete from mxqr_account_deletions')) {
      if (normalized.includes('started_at = ?2')) {
        const [accountId, startedAt] = values as [string, number];
        if (this.accountDeletions.get(accountId) !== startedAt) return changed(0);
        if (
          normalized.includes("status = 'active'") &&
          this.accounts.get(accountId)?.status !== 'active'
        ) {
          return changed(0);
        }
        this.accountDeletions.delete(accountId);
        return changed(1);
      }
      return changed(this.accountDeletions.delete(String(values[0])) ? 1 : 0);
    }
    if (
      normalized.startsWith('delete from mxqr_account_sessions') &&
      normalized.includes('expires_at <= ?1')
    ) {
      const now = Number(values[0]);
      let count = 0;
      for (const [key, session] of this.sessions) {
        if (session.expires_at <= now) {
          this.sessions.delete(key);
          count += 1;
        }
      }
      return changed(count);
    }
    if (normalized.startsWith('update mxqr_accounts set nickname')) {
      if (this.nicknameWriteError) throw this.nicknameWriteError;
      const [nickname, nicknameKey, updatedAt, accountId] = values as [
        string,
        string,
        number,
        string,
      ];
      const account = this.accounts.get(accountId);
      if (!account || account.status !== 'active') return changed(0);
      const collision = [...this.accounts.values()].some(
        (candidate) => candidate.account_id !== accountId && candidate.nickname_key === nicknameKey,
      );
      if (collision) {
        throw new Error('UNIQUE constraint failed: mxqr_accounts.nickname_key');
      }
      account.nickname = nickname;
      account.nickname_key = nicknameKey;
      account.profile_complete = 1;
      account.updated_at = updatedAt;
      return changed(1);
    }
    if (normalized.startsWith('delete from mxqr_accounts')) {
      const accountId = String(values[0]);
      const account = this.accounts.get(accountId);
      if (!account) return changed(0);
      this.accounts.delete(accountId);
      this.accountBySubject.delete(account.google_subject_hash);
      this.accountStats.delete(accountId);
      return changed(1);
    }
    throw new Error(`Unexpected D1 run: ${normalized}`);
  }

  private assertAvailable(): void {
    if (this.fail) throw new Error('D1 unavailable');
  }
}

function createProRoomRegistryDb(registeredRoomCodes: readonly string[] = ['000001']) {
  const registered = new Set(registeredRoomCodes);
  return {
    prepare: vi.fn((sql: string) => ({
      bind: (roomCode: string) => ({
        first: vi.fn(async () => {
          if (!normalizeSql(sql).includes('from mxqr_pro_room_registry')) {
            throw new Error(`Unexpected registry query: ${normalizeSql(sql)}`);
          }
          return registered.has(roomCode) ? { status: 'registered', room_generation: 0 } : null;
        }),
      }),
    })),
  };
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim().toLowerCase();
}

function changed(changes: number): { success: true; meta: { changes: number } } {
  return { success: true, meta: { changes } };
}

const CLIENT_ID = 'mxqr-test.apps.googleusercontent.com';
const GOOGLE_SUBJECT = 'google-subject-123';
const GOOGLE_EMAIL = 'person@example.com';
const GOOGLE_CALLBACK_ISSUER_QUERY = 'iss=https%3A%2F%2Faccounts.google.com';
const SESSION_PEPPER = 'session-pepper-for-tests-at-least-32-bytes';
const SUBJECT_PEPPER = 'subject-pepper-for-tests-at-least-32-bytes';
const STATE_SECRET = 'oauth-state-secret-for-tests-at-least-32-bytes';
const STANDARD_ROOM_ASSERTION_SECRET = 'standard-room-assertion-secret-for-tests-at-least-32-bytes';
const KEY_ID = 'mxqr-test-key';

let signingKeys: CryptoKeyPair;
let publicJwk: JsonWebKey;

beforeAll(async () => {
  signingKeys = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  publicJwk = await crypto.subtle.exportKey('jwk', signingKeys.publicKey);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetAccountAuthCachesForTests();
  expectedMutationScopes.clear();
});

function authEnv(
  db = new FakeAuthDb(),
): Record<string, unknown> & { MUSIXQUARE_AUTH_DB: FakeAuthDb } {
  return {
    MUSIXQUARE_AUTH_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
    MXQR_AUTH_SESSION_PEPPER: SESSION_PEPPER,
    MXQR_AUTH_SUBJECT_PEPPER: SUBJECT_PEPPER,
    MXQR_OAUTH_STATE_SECRET: STATE_SECRET,
    MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET: STANDARD_ROOM_ASSERTION_SECRET,
  };
}

function setCookieValues(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const combined = response.headers.get('Set-Cookie');
  return combined ? combined.split(/,(?=\s*__Host-mxqr_)/) : [];
}

function cookiePair(response: Response, name: string): string {
  const value = setCookieValues(response).find((cookie) => cookie.trim().startsWith(`${name}=`));
  if (!value) throw new Error(`Missing cookie ${name}`);
  return value.trim().split(';')[0];
}

function optionalAccountCookiePair(response: Response): string | null {
  const value = setCookieValues(response).find((cookie) =>
    /^__Host-mxqr_account_[a-z0-9]+_[A-Za-z0-9_-]{43}=[A-Za-z0-9_-]{43}(?:;|$)/.test(cookie.trim()),
  );
  return value ? value.trim().split(';')[0] : null;
}

function oauthFlowCookieName(state: string): string {
  return `__Host-mxqr_oauth_flow_${state.slice(0, 16)}`;
}

function base64Url(value: Uint8Array | string): string {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function idToken(
  nonce: string,
  overrides: Record<string, unknown> = {},
  tamperSignature = false,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', kid: KEY_ID, typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      sub: GOOGLE_SUBJECT,
      email: GOOGLE_EMAIL,
      email_verified: true,
      nonce,
      iat: now,
      exp: now + 600,
      ...overrides,
    }),
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      signingKeys.privateKey,
      new TextEncoder().encode(`${header}.${payload}`),
    ),
  );
  let encodedSignature = base64Url(signature);
  if (tamperSignature) {
    const replacement = encodedSignature[20] === 'A' ? 'B' : 'A';
    encodedSignature = `${encodedSignature.slice(0, 20)}${replacement}${encodedSignature.slice(21)}`;
  }
  return `${header}.${payload}.${encodedSignature}`;
}

interface GoogleFetchOptions {
  claimOverrides?: Record<string, unknown>;
  nonceOverride?: string;
  tamperSignature?: boolean;
  tokenStatus?: number;
}

function stubGoogle(nonce: string, options: GoogleFetchOptions = {}) {
  const requests: Request[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    requests.push(request.clone());
    if (request.url === 'https://oauth2.googleapis.com/token') {
      if (options.tokenStatus && options.tokenStatus !== 200) {
        return new Response(JSON.stringify({ error: 'temporarily_unavailable' }), {
          status: options.tokenStatus,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          id_token: await idToken(
            options.nonceOverride ?? nonce,
            options.claimOverrides,
            options.tamperSignature,
          ),
          access_token: 'must-never-be-stored',
        }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (request.url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return new Response(
        JSON.stringify({
          keys: [{ ...publicJwk, kid: KEY_ID, alg: 'RS256', use: 'sig' }],
        }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=3600',
          },
        },
      );
    }
    throw new Error(`Unexpected fetch ${request.method} ${request.url}`);
  });
  vi.stubGlobal('fetch', mock);
  return { mock, requests };
}

function stubGoogleByAuthorizationCode(nonces: Readonly<Record<string, string>>) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.url === 'https://oauth2.googleapis.com/token') {
      const body = new URLSearchParams(await request.text());
      const nonce = nonces[body.get('code') || ''];
      if (!nonce) return new Response('{}', { status: 400 });
      return new Response(JSON.stringify({ id_token: await idToken(nonce) }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (request.url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return new Response(
        JSON.stringify({ keys: [{ ...publicJwk, kid: KEY_ID, alg: 'RS256', use: 'sig' }] }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=3600',
          },
        },
      );
    }
    throw new Error(`Unexpected fetch ${request.method} ${request.url}`);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

function applyResponseCookies(jar: Map<string, string>, response: Response): void {
  for (const cookie of setCookieValues(response)) {
    const pair = cookie.trim().split(';')[0] || '';
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (!value || /(?:^|;)\s*Max-Age=0(?:;|$)/i.test(cookie)) jar.delete(name);
    else jar.set(name, `${name}=${value}`);
  }
}

function cookieHeader(jar: ReadonlyMap<string, string>): string {
  return [...jar.values()].join('; ');
}

async function startLogin(
  env: Record<string, unknown>,
  returnTo = '/000001?panel=connect#account',
  cookie = '',
) {
  const request = new Request(
    `https://musixquare.com/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`,
    cookie ? { headers: { Cookie: cookie } } : undefined,
  );
  const response = await handleAccountAuthRequest(request, env);
  const location = new URL(response!.headers.get('Location')!);
  const state = location.searchParams.get('state')!;
  const flowCookieName = oauthFlowCookieName(state);
  return {
    response: response!,
    location,
    flowCookieName,
    flowCookie: cookiePair(response!, flowCookieName),
  };
}

const expectedMutationScopes = new Map<string, string>();

async function completeLogin(
  env: Record<string, unknown>,
  returnTo = '/000001?panel=connect#account',
  options: GoogleFetchOptions = {},
) {
  const started = await startLogin(env, returnTo);
  const google = stubGoogle(started.location.searchParams.get('nonce')!, options);
  const callback = await handleAccountAuthRequest(
    new Request(
      `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${encodeURIComponent(started.location.searchParams.get('state')!)}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
      { headers: { Cookie: started.flowCookie } },
    ),
    env,
  );
  const sessionCookie = optionalAccountCookiePair(callback!);
  if (sessionCookie)
    expectedMutationScopes.set(sessionCookie, await statsScopeFor(env, sessionCookie));
  return {
    ...started,
    google,
    callback: callback!,
    sessionCookie,
  };
}

function mutationHeaders(cookie: string): Record<string, string> {
  return {
    Cookie: cookie,
    Origin: 'https://musixquare.com',
    'Content-Type': 'application/json',
    'X-MXQR-Account-CSRF': '1',
    ...(expectedMutationScopes.has(cookie)
      ? {
          'X-MXQR-Account-Expected-Scope': expectedMutationScopes.get(cookie)!,
        }
      : {}),
  };
}

async function statsScopeFor(env: Record<string, unknown>, cookie: string): Promise<string> {
  const response = await handleAccountAuthRequest(
    new Request('https://musixquare.com/api/auth/session', {
      headers: { Cookie: cookie },
    }),
    env,
  );
  expect(response?.status).toBe(200);
  const payload = (await response?.json()) as { statsScope?: unknown };
  expect(payload.statsScope).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return payload.statsScope as string;
}

function statsMutationHeaders(cookie: string, statsScope: string): Record<string, string> {
  return {
    ...mutationHeaders(cookie),
    'X-MXQR-Account-Stats-Scope': statsScope,
  };
}

describe('optional account authentication configuration', () => {
  it('fails closed as unconfigured without affecting the App Worker route', async () => {
    const direct = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/session'),
      {},
    );
    expect(direct?.status).toBe(200);
    await expect(direct?.json()).resolves.toEqual({
      configured: false,
      authenticated: false,
      account: null,
      statsScope: null,
    });

    const appResponse = await appWorker.fetch(
      new Request('https://musixquare.com/api/auth/session'),
      {},
      createAppExecutionContextFixture(),
    );
    expect(appResponse.status).toBe(200);
    expect(appResponse.headers.get('X-Content-Type-Options')).toBe('nosniff');
    await expect(appResponse.json()).resolves.toEqual({
      configured: false,
      authenticated: false,
      account: null,
      statsScope: null,
    });

    const start = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/google/start'),
      {},
    );
    expect(start?.status).toBe(503);
    await expectSignInProblemPage(start, 'error');
  });

  it('never forwards the account cookie through the PRO room cookie facade', async () => {
    let forwarded: Request | null = null;
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/session', {
        headers: {
          Origin: 'https://musixquare.com',
          Cookie:
            '__Host-mxqr_account=account-secret; __Secure-mxqr_pro_session_000001=room-secret',
          [ACCOUNT_ASSERTION_HEADER]: 'browser-spoof',
        },
      }),
      {
        PRO_ROOM_PUBLIC_API: {
          fetch: vi.fn(async (request: Request) => {
            forwarded = request;
            return new Response('{}', {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }),
        },
      },
      createAppExecutionContextFixture(),
    );

    expect(response.status).toBe(200);
    expect(forwarded).not.toBeNull();
    expect(forwarded!.headers.get('Cookie')).toBe('__Host-mxqr_pro_session_000001=room-secret');
    expect(forwarded!.headers.get('Cookie')).not.toContain('account-secret');
    expect(forwarded!.headers.get(ACCOUNT_ASSERTION_HEADER)).toBeNull();
  });
});

describe('Google Authorization Code + PKCE account flow', () => {
  it('canonicalizes www to the apex before issuing the host-only flow cookie', async () => {
    const response = await handleAccountAuthRequest(
      new Request(
        'https://www.musixquare.com/api/auth/google/start?returnTo=%2F000001%3Fpanel%3Dconnect',
      ),
      authEnv(),
    );
    expect(response?.status).toBe(307);
    expect(response?.headers.get('Location')).toBe(
      'https://musixquare.com/api/auth/google/start?returnTo=%2F000001%3Fpanel%3Dconnect',
    );
    expect(response && setCookieValues(response)).toEqual([]);

    const canonical = await handleAccountAuthRequest(
      new Request(response!.headers.get('Location')!),
      authEnv(),
    );
    expect(canonical?.status).toBe(302);
    const canonicalLocation = new URL(canonical!.headers.get('Location')!);
    const flowName = oauthFlowCookieName(canonicalLocation.searchParams.get('state')!);
    expect(canonical && cookiePair(canonical, flowName)).toMatch(
      /^__Host-mxqr_oauth_flow_[A-Za-z0-9_-]{16}=v1\./,
    );
  });

  it('uses encrypted one-time state, verifies Google, and stores only pseudonymous credentials', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const result = await completeLogin(env);

    expect(result.response.status).toBe(302);
    expect(result.location.origin).toBe('https://accounts.google.com');
    expect(result.location.searchParams.get('response_type')).toBe('code');
    expect(result.location.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(result.location.searchParams.get('scope')).toBe('openid email');
    expect(result.location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(result.location.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.location.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.location.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const flowSetCookie = setCookieValues(result.response).join('\n');
    expect(flowSetCookie).toContain('HttpOnly');
    expect(flowSetCookie).toContain('Secure');
    expect(flowSetCookie).toContain('SameSite=Lax');
    expect(flowSetCookie).toContain('Path=/');
    expect(flowSetCookie).not.toContain('Domain=');
    expect(flowSetCookie).not.toContain(result.location.searchParams.get('state'));
    expect(db.flows.size).toBe(1);
    // A browser can start on one build and finish on another. Read this
    // synthetic flow using the deployed format independently of the Worker.
    const state = result.location.searchParams.get('state')!;
    const [marker, iv, sealed] = result.flowCookie.split('=')[1].split('.');
    expect(marker).toBe('v1');
    const data = Buffer.from(sealed, 'base64url');
    const key = createHash('sha256').update(`mxqr-oauth-flow-key:v1\u0000${STATE_SECRET}`).digest();
    const reader = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    reader.setAAD(Buffer.from('mxqr-oauth-flow:v1'));
    reader.setAuthTag(data.subarray(-16));
    const flow = Buffer.concat([reader.update(data.subarray(0, -16)), reader.final()]);
    expect(JSON.parse(flow.toString('utf8'))).toMatchObject({ state });
    expect(
      db.flows.has(
        createHmac('sha256', STATE_SECRET)
          .update(`oauth-state:v1\u0000${state}`)
          .digest('base64url'),
      ),
    ).toBe(true);

    expect(result.callback.status).toBe(303);
    expect(result.callback.headers.get('Location')).toBe(
      'https://musixquare.com/000001?panel=connect&accountAuth=success#account',
    );
    expect(result.sessionCookie).toMatch(
      /^__Host-mxqr_account_[a-z0-9]+_[A-Za-z0-9_-]{43}=[A-Za-z0-9_-]{43}$/,
    );
    const callbackCookies = setCookieValues(result.callback).join('\n');
    expect(callbackCookies).toContain(`${result.flowCookieName}=;`);
    expect(callbackCookies).toContain('HttpOnly');
    expect(callbackCookies).toContain('Secure');
    expect(callbackCookies).toContain('SameSite=Lax');
    expect(callbackCookies).not.toContain('Domain=');

    expect(db.accounts.size).toBe(1);
    expect(db.sessions.size).toBe(1);
    const storedAccount = [...db.accounts.values()][0];
    const storedSession = [...db.sessions.values()][0];
    expect(result.sessionCookie).toMatch(
      new RegExp(`^__Host-mxqr_account_${storedSession.created_at.toString(36)}_`),
    );
    expect(storedSession.expires_at - storedSession.created_at).toBe(30 * 24 * 60 * 60 * 1000);
    const sessionSetCookie = setCookieValues(result.callback).find((cookie) =>
      cookie.startsWith(`${result.sessionCookie!};`),
    );
    expect(sessionSetCookie).toContain(
      `Expires=${new Date(storedSession.expires_at).toUTCString()}`,
    );
    expect(sessionSetCookie).not.toContain('Max-Age=');
    const rawSessionToken = result.sessionCookie!.split('=')[1];
    expect(storedAccount.account_id).toMatch(/^acct_[A-Za-z0-9_-]{22}$/);
    expect(storedAccount.google_subject_hash).not.toBe(GOOGLE_SUBJECT);
    expect(storedSession.session_hash).not.toBe(rawSessionToken);
    expect(storedAccount.google_subject_hash).toBe(
      createHmac('sha256', SUBJECT_PEPPER)
        .update(`google-subject:v1\u0000${GOOGLE_SUBJECT}`)
        .digest('base64url'),
    );
    expect(storedSession.session_hash).toBe(
      createHmac('sha256', SESSION_PEPPER)
        .update(`account-session:v1\u0000${rawSessionToken}`)
        .digest('base64url'),
    );
    expect(JSON.stringify([...db.boundValues])).not.toContain(GOOGLE_SUBJECT);
    expect(JSON.stringify([...db.boundValues])).not.toContain(GOOGLE_EMAIL);
    expect(JSON.stringify([...db.boundValues])).not.toContain('must-never-be-stored');
    expect(JSON.stringify([...db.boundValues])).not.toContain(rawSessionToken);

    const tokenRequest = result.google.requests.find(
      (request) => request.url === 'https://oauth2.googleapis.com/token',
    );
    const tokenBody = new URLSearchParams(await tokenRequest!.text());
    expect(tokenBody.get('grant_type')).toBe('authorization_code');
    expect(tokenBody.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,128}$/);

    const session = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/session', {
        headers: { Cookie: result.sessionCookie! },
      }),
      env,
    );
    expect(session?.status).toBe(200);
    const sessionPayload = (await session?.json()) as {
      configured: boolean;
      authenticated: boolean;
      account: { nickname: string; profileComplete: boolean };
      statsScope: string;
    };
    expect(sessionPayload).toMatchObject({
      configured: true,
      authenticated: true,
      account: {
        nickname: '',
        profileComplete: false,
      },
    });
    expect(sessionPayload.statsScope).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessionPayload.statsScope).not.toBe(storedAccount.account_id);
    expect(sessionPayload.statsScope).not.toBe(rawSessionToken);
    expect(sessionPayload.statsScope).not.toBe(storedSession.session_hash);
    await expect(
      resolveAccountSession(
        new Request('https://musixquare.com/', {
          headers: { Cookie: result.sessionCookie! },
        }),
        env,
      ),
    ).resolves.toEqual({
      accountId: storedAccount.account_id,
      nickname: '',
      profileComplete: false,
    });
  });

  it.each([
    {
      delivery: 'simultaneous request snapshots',
      carriesFirstSession: false,
      remainingSessions: 2,
    },
    {
      delivery: 'a later request carrying the first session',
      carriesFirstSession: true,
      remainingSessions: 1,
    },
  ])(
    'completes both tab flows with $delivery',
    async ({ carriesFirstSession, remainingSessions }) => {
      const db = new FakeAuthDb();
      const env = authEnv(db);
      const jar = new Map<string, string>();
      const first = await startLogin(env, '/first');
      applyResponseCookies(jar, first.response);
      const second = await startLogin(env, '/second', cookieHeader(jar));
      applyResponseCookies(jar, second.response);
      // Both outstanding requests can carry the same pre-callback browser state.
      // A callback sent after the first response instead replaces that browser session.
      const simultaneousCookieSnapshot = cookieHeader(jar);

      expect(first.flowCookieName).not.toBe(second.flowCookieName);
      expect([...jar.keys()].filter((name) => name.startsWith('__Host-mxqr_oauth_flow_'))).toEqual(
        expect.arrayContaining([first.flowCookieName, second.flowCookieName]),
      );

      const firstCode = 'authorization-code-first';
      const secondCode = 'authorization-code-second';
      stubGoogleByAuthorizationCode({
        [firstCode]: first.location.searchParams.get('nonce')!,
        [secondCode]: second.location.searchParams.get('nonce')!,
      });
      const firstCallback = await handleAccountAuthRequest(
        new Request(
          `https://musixquare.com/api/auth/google/callback?code=${firstCode}&state=${first.location.searchParams.get('state')}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
          { headers: { Cookie: simultaneousCookieSnapshot } },
        ),
        env,
      );
      expect(firstCallback?.status).toBe(303);
      expect(firstCallback?.headers.get('Location')).toBe(
        'https://musixquare.com/first?accountAuth=success',
      );
      const firstCallbackCookies = setCookieValues(firstCallback!).join('\n');
      expect(firstCallbackCookies).toContain(`${first.flowCookieName}=;`);
      expect(firstCallbackCookies).not.toContain(`${second.flowCookieName}=;`);
      applyResponseCookies(jar, firstCallback!);
      expect(jar.has(first.flowCookieName)).toBe(false);
      expect(jar.has(second.flowCookieName)).toBe(true);

      const secondCallback = await handleAccountAuthRequest(
        new Request(
          `https://musixquare.com/api/auth/google/callback?code=${secondCode}&state=${second.location.searchParams.get('state')}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
          {
            headers: {
              Cookie: carriesFirstSession ? cookieHeader(jar) : simultaneousCookieSnapshot,
            },
          },
        ),
        env,
      );
      expect(secondCallback?.status).toBe(303);
      expect(secondCallback?.headers.get('Location')).toBe(
        'https://musixquare.com/second?accountAuth=success',
      );
      expect(setCookieValues(secondCallback!).join('\n')).toContain(`${second.flowCookieName}=;`);
      expect(db.accounts.size).toBe(1);
      expect(db.sessions.size).toBe(remainingSessions);
      expect(db.flows.size).toBe(2);
      const firstSessionCookie = optionalAccountCookiePair(firstCallback!)!;
      const secondSessionCookie = optionalAccountCookiePair(secondCallback!)!;
      expect(firstSessionCookie).not.toBe(secondSessionCookie);
      const firstSession = await resolveAccountSession(
        new Request('https://musixquare.com/', { headers: { Cookie: firstSessionCookie } }),
        env,
      );
      expect(firstSession?.accountId ?? null).toBe(
        carriesFirstSession ? null : [...db.accounts.keys()][0],
      );
      await expect(
        resolveAccountSession(
          new Request('https://musixquare.com/', { headers: { Cookie: secondSessionCookie } }),
          env,
        ),
      ).resolves.toMatchObject({ accountId: [...db.accounts.keys()][0] });
    },
  );

  it('keeps the stats scope stable within one session and rotates it for a new session', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const first = await completeLogin(env);
    const second = await completeLogin(env);
    vi.unstubAllGlobals();

    const firstScope = await statsScopeFor(env, first.sessionCookie!);
    expect(await statsScopeFor(env, first.sessionCookie!)).toBe(firstScope);
    expect(await statsScopeFor(env, second.sessionCookie!)).not.toBe(firstScope);
    const integrationRequest = new Request('https://musixquare.com/', {
      headers: { Cookie: first.sessionCookie! },
    });
    const defaultIntegration = await resolveAccountSession(integrationRequest, env);
    expect(defaultIntegration).not.toHaveProperty('statsScope');
    const scopedIntegration = await resolveAccountSession(integrationRequest, env, {
      includeStatsScope: true,
    });
    expect(scopedIntegration).toEqual({ ...defaultIntegration, statsScope: firstScope });
    expect(
      (await resolveAccountSession(integrationRequest, env, { includeStatsScope: true }))
        ?.statsScope,
    ).toBe(firstScope);
    expect(db.accounts.size).toBe(1);
    expect(db.sessions.size).toBe(2);
  });

  it('restores the completed profile for the same Google subject after logout and starts fresh only after deletion', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const first = await completeLogin(env);
    vi.unstubAllGlobals();

    const completed = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(first.sessionCookie!),
        body: JSON.stringify({ nickname: 'ReturnUser' }),
      }),
      env,
    );
    expect(completed?.status).toBe(200);
    await expect(completed?.json()).resolves.toMatchObject({
      authenticated: true,
      account: { nickname: 'ReturnUser', profileComplete: true },
    });

    const originalAccountId = [...db.accounts.keys()][0]!;
    const originalSubjectHash = db.accounts.get(originalAccountId)?.google_subject_hash;
    expect(originalAccountId).toMatch(/^acct_[A-Za-z0-9_-]{22}$/);
    expect(originalSubjectHash).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const logout = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/logout', {
        method: 'POST',
        headers: mutationHeaders(first.sessionCookie!),
        body: '{}',
      }),
      env,
    );
    expect(logout?.status).toBe(200);
    expect(db.accounts.size).toBe(1);
    expect(db.sessions.size).toBe(0);

    resetAccountAuthCachesForTests();
    const returning = await completeLogin(env);
    vi.unstubAllGlobals();
    expect(db.accounts.size).toBe(1);
    expect(db.accounts.get(originalAccountId)).toMatchObject({
      account_id: originalAccountId,
      google_subject_hash: originalSubjectHash,
      nickname: 'ReturnUser',
      profile_complete: 1,
      status: 'active',
    });
    await expect(
      resolveAccountSession(
        new Request('https://musixquare.com/', {
          headers: { Cookie: returning.sessionCookie! },
        }),
        env,
      ),
    ).resolves.toEqual({
      accountId: originalAccountId,
      nickname: 'ReturnUser',
      profileComplete: true,
    });

    const deleted = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(returning.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
      undefined,
      { orphanAccountProGrants: vi.fn(async () => true) },
    );
    expect(deleted?.status).toBe(200);
    expect(db.accounts.size).toBe(0);
    expect(db.sessions.size).toBe(0);

    resetAccountAuthCachesForTests();
    const replacement = await completeLogin(env);
    vi.unstubAllGlobals();
    expect(db.accounts.size).toBe(1);
    const replacementAccount = [...db.accounts.values()][0]!;
    expect(replacementAccount).toMatchObject({
      google_subject_hash: originalSubjectHash,
      nickname: null,
      profile_complete: 0,
      status: 'active',
    });
    expect(replacementAccount.account_id).not.toBe(originalAccountId);
    await expect(
      resolveAccountSession(
        new Request('https://musixquare.com/', {
          headers: { Cookie: replacement.sessionCookie! },
        }),
        env,
      ),
    ).resolves.toEqual({
      accountId: replacementAccount.account_id,
      nickname: '',
      profileComplete: false,
    });
  });

  it('bounds active OAuth cookies to three and removes expired flow cookies on the next start', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T00:00:00.000Z'));
    const env = authEnv();
    const jar = new Map<string, string>();
    const started = [];

    for (let index = 0; index < 4; index += 1) {
      const flow = await startLogin(env, `/flow-${index}`, cookieHeader(jar));
      started.push(flow);
      applyResponseCookies(jar, flow.response);
      vi.setSystemTime(Date.now() + 1000);
    }

    const activeNames = [...jar.keys()].filter((name) =>
      name.startsWith('__Host-mxqr_oauth_flow_'),
    );
    expect(activeNames).toHaveLength(3);
    expect(activeNames).not.toContain(started[0]!.flowCookieName);
    expect(activeNames).toEqual(
      expect.arrayContaining(started.slice(1).map((flow) => flow.flowCookieName)),
    );

    const oldestActive = started[1]!;
    vi.setSystemTime(Date.now() + 10 * 60 * 1000 + 1);
    const fresh = await startLogin(env, '/after-expiry', cookieHeader(jar));
    const freshCookies = setCookieValues(fresh.response).join('\n');
    expect(freshCookies).toContain(`${oldestActive.flowCookieName}=;`);
    applyResponseCookies(jar, fresh.response);
    expect([...jar.keys()].filter((name) => name.startsWith('__Host-mxqr_oauth_flow_'))).toEqual([
      fresh.flowCookieName,
    ]);
  });

  it.each([
    ['/rooms/../000001?panel=connect#account', '/000001?panel=connect&accountAuth=success#account'],
    [
      '/account-complete.html?accountClient=qa3-normal',
      '/account-complete.html?accountClient=qa3-normal&accountAuth=success',
    ],
  ])('preserves the same-origin OAuth destination for %s', async (returnTo, expected) => {
    const result = await completeLogin(authEnv(), returnTo);
    expect(result.callback.status).toBe(303);
    expect(result.callback.headers.get('Location')).toBe(`https://musixquare.com${expected}`);
  });

  it('sanitizes an external return path instead of creating an open redirect', async () => {
    const result = await completeLogin(authEnv(), 'https://evil.example/steal');
    expect(result.callback.status).toBe(303);
    expect(result.callback.headers.get('Location')).toBe(
      'https://musixquare.com/?accountAuth=success',
    );
  });

  it.each([
    ['long ASCII', `/${'a'.repeat(1400)}`],
    ['long multibyte', `/${'🎵'.repeat(300)}`],
  ])('bounds %s return paths before sealing the OAuth cookie', async (_label, returnTo) => {
    const env = authEnv();
    const result = await completeLogin(env, returnTo);

    expect(result.callback.status).toBe(303);
    expect(result.callback.headers.get('Location')).toBe(
      'https://musixquare.com/?accountAuth=success',
    );
    const flowCookie = cookiePair(result.response, result.flowCookieName);
    expect(flowCookie?.length).toBeLessThan(3072);
  });

  it('rejects state mismatch before calling Google and consumes state only once', async () => {
    const env = authEnv();
    const started = await startLogin(env);
    const google = stubGoogle(started.location.searchParams.get('nonce')!);
    const mismatch = await handleAccountAuthRequest(
      new Request(
        'https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=wrong-state',
        { headers: { Cookie: started.flowCookie } },
      ),
      env,
    );
    expect(mismatch?.status).toBe(400);
    expect(google.mock).not.toHaveBeenCalled();

    const validUrl = `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${started.location.searchParams.get('state')}&${GOOGLE_CALLBACK_ISSUER_QUERY}`;
    const first = await handleAccountAuthRequest(
      new Request(validUrl, { headers: { Cookie: started.flowCookie } }),
      env,
    );
    expect(first?.status).toBe(303);
    const callsAfterFirst = google.mock.mock.calls.length;
    const replay = await handleAccountAuthRequest(
      new Request(validUrl, { headers: { Cookie: started.flowCookie } }),
      env,
    );
    expect(replay?.status).toBe(400);
    await expectSignInProblemPage(replay, 'expired');
    expect(google.mock).toHaveBeenCalledTimes(callsAfterFirst);
  });

  it('fails closed on duplicate state, a colliding prefix, and duplicate flow cookies without deleting the valid flow', async () => {
    const env = authEnv();
    const started = await startLogin(env);
    const state = started.location.searchParams.get('state')!;
    const google = stubGoogle(started.location.searchParams.get('nonce')!);
    const forgedState = `${state.slice(0, 16)}${state[16] === 'A' ? 'B' : 'A'}${state.slice(17)}`;
    const attempts = [
      new Request(
        `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${state}&state=${state}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      new Request(
        `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${forgedState}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      new Request(
        `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${state}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
        { headers: { Cookie: `${started.flowCookie}; ${started.flowCookie}` } },
      ),
    ];

    for (const request of attempts) {
      const rejected = await handleAccountAuthRequest(request, env);
      expect(rejected?.status).toBe(400);
      await expectSignInProblemPage(rejected, 'expired');
      expect(rejected && setCookieValues(rejected)).toEqual([]);
    }
    expect(google.mock).not.toHaveBeenCalled();

    const valid = await handleAccountAuthRequest(
      new Request(
        `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${state}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      env,
    );
    expect(valid?.status).toBe(303);
    expect(google.mock).toHaveBeenCalled();
  });

  it('validates state on provider errors without letting a forged error cancel the flow', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const started = await startLogin(env);

    for (const query of ['error=access_denied', 'error=access_denied&state=wrong-state']) {
      const forged = await handleAccountAuthRequest(
        new Request(`https://musixquare.com/api/auth/google/callback?${query}`, {
          headers: { Cookie: started.flowCookie },
        }),
        env,
      );
      expect(forged?.status).toBe(400);
      await expectSignInProblemPage(forged, 'expired');
      expect(forged && setCookieValues(forged)).toEqual([]);
      expect(db.flows.size).toBe(0);
    }

    const google = stubGoogle(started.location.searchParams.get('nonce')!);
    const valid = await handleAccountAuthRequest(
      new Request(
        `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${started.location.searchParams.get('state')}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      env,
    );
    expect(valid?.status).toBe(303);
    expect(google.mock).toHaveBeenCalled();
  });

  it('consumes a provider denial only when its state matches exactly', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const started = await startLogin(env);
    const state = started.location.searchParams.get('state')!;
    const denied = await handleAccountAuthRequest(
      new Request(
        `https://musixquare.com/api/auth/google/callback?error=access_denied&error_description=cancelled&state=${state}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      env,
    );

    expect(denied?.status).toBe(303);
    expect(denied?.headers.get('Location')).toBe(
      'https://musixquare.com/000001?panel=connect&accountAuth=cancelled#account',
    );
    expect(setCookieValues(denied!).join('\n')).toContain(`${started.flowCookieName}=;`);
    expect(db.flows.size).toBe(1);

    const replay = await handleAccountAuthRequest(
      new Request(
        `https://musixquare.com/api/auth/google/callback?error=access_denied&state=${state}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      env,
    );
    expect(replay?.status).toBe(400);
    await expectSignInProblemPage(replay, 'expired');
  });

  it('requires exactly the Google authorization issuer on successful callbacks', async () => {
    const issuerCases = [
      ['missing', []],
      ['wrong', ['https://evil.example']],
      ['duplicate', ['https://accounts.google.com', 'https://accounts.google.com']],
    ] as const;

    for (const [, issuers] of issuerCases) {
      const db = new FakeAuthDb();
      const env = authEnv(db);
      const started = await startLogin(env);
      const google = stubGoogle(started.location.searchParams.get('nonce')!);
      const query = new URLSearchParams({
        code: 'authorization-code-123',
        state: started.location.searchParams.get('state')!,
      });
      for (const issuer of issuers) query.append('iss', issuer);

      const callback = await handleAccountAuthRequest(
        new Request(`https://musixquare.com/api/auth/google/callback?${query}`, {
          headers: { Cookie: started.flowCookie },
        }),
        env,
      );

      expect(callback?.status).toBe(303);
      expect(callback?.headers.get('Location')).toBe(
        'https://musixquare.com/000001?panel=connect&accountAuth=error#account',
      );
      expect(google.mock).not.toHaveBeenCalled();
      expect(db.flows.size).toBe(1);
    }
  });

  it('requires exactly the Google authorization issuer on denied callbacks', async () => {
    const issuerCases = [
      ['missing', []],
      ['wrong', ['https://evil.example']],
      ['duplicate', ['https://accounts.google.com', 'https://accounts.google.com']],
    ] as const;

    for (const [, issuers] of issuerCases) {
      const db = new FakeAuthDb();
      const env = authEnv(db);
      const started = await startLogin(env);
      const google = stubGoogle(started.location.searchParams.get('nonce')!);
      const query = new URLSearchParams({
        error: 'access_denied',
        state: started.location.searchParams.get('state')!,
      });
      for (const issuer of issuers) query.append('iss', issuer);

      const callback = await handleAccountAuthRequest(
        new Request(`https://musixquare.com/api/auth/google/callback?${query}`, {
          headers: { Cookie: started.flowCookie },
        }),
        env,
      );

      expect(callback?.status).toBe(303);
      expect(callback?.headers.get('Location')).toBe(
        'https://musixquare.com/000001?panel=connect&accountAuth=error#account',
      );
      expect(google.mock).not.toHaveBeenCalled();
      expect(db.flows.size).toBe(1);
    }
  });

  async function sendCallback(
    env: Record<string, unknown>,
    parameters: ReadonlyArray<readonly [string, string]>,
  ) {
    const started = await startLogin(env);
    const google = stubGoogle(started.location.searchParams.get('nonce')!);
    const query = new URLSearchParams([
      ['state', started.location.searchParams.get('state')!],
      ...parameters.map(([key, value]) => [key, value]),
    ]);
    const callback = await handleAccountAuthRequest(
      new Request(`https://musixquare.com/api/auth/google/callback?${query}`, {
        headers: { Cookie: started.flowCookie },
      }),
      env,
    );
    return { started, google, callback: callback! };
  }

  it.each([
    ['a personal account', []],
    ['a Workspace account', [['hd', 'example.edu']]],
    ['a parameter Google may add later', [['session_state', 'abc..123']]],
  ] as const)('signs in with the callback Google sends for %s', async (_label, extra) => {
    const { callback } = await sendCallback(authEnv(), [
      ['iss', 'https://accounts.google.com'],
      ['code', 'authorization-code-123'],
      ['scope', 'email openid https://www.googleapis.com/auth/userinfo.email'],
      ['authuser', '0'],
      ...extra,
      ['prompt', 'none'],
    ]);

    expect(callback.status).toBe(303);
    expect(callback.headers.get('Location')).toBe(
      'https://musixquare.com/000001?panel=connect&accountAuth=success#account',
    );
    expect(optionalAccountCookiePair(callback)).not.toBeNull();
  });

  it('reports a denial as cancelled when Google adds a parameter the app does not read', async () => {
    const { callback, google } = await sendCallback(authEnv(), [
      ['iss', 'https://accounts.google.com'],
      ['error', 'access_denied'],
      ['authuser', '0'],
      ['hd', 'example.edu'],
    ]);

    expect(callback.status).toBe(303);
    expect(callback.headers.get('Location')).toBe(
      'https://musixquare.com/000001?panel=connect&accountAuth=cancelled#account',
    );
    expect(google.mock).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a repeated code',
      [
        ['code', 'authorization-code-123'],
        ['code', 'authorization-code-456'],
      ],
    ],
    [
      'a repeated error',
      [
        ['error', 'access_denied'],
        ['error', 'server_error'],
      ],
    ],
    [
      'a code together with an error',
      [
        ['code', 'authorization-code-123'],
        ['error', 'access_denied'],
      ],
    ],
    ['neither a code nor an error', [['hd', 'example.edu']]],
  ] as const)(
    'refuses %s and logs only a fixed reason, never the request values',
    async (_label, parameters) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { callback, google, started } = await sendCallback(authEnv(), [
        ['iss', 'https://accounts.google.com'],
        ...parameters,
      ]);
      const logged = [...warn.mock.calls];
      warn.mockRestore();

      expect(callback.status).toBe(303);
      expect(callback.headers.get('Location')).toBe(
        'https://musixquare.com/000001?panel=connect&accountAuth=error#account',
      );
      expect(setCookieValues(callback).join('\n')).toContain(`${started.flowCookieName}=;`);
      expect(optionalAccountCookiePair(callback)).toBeNull();
      expect(google.mock).not.toHaveBeenCalled();
      expect(logged).toEqual([
        ['[AccountAuth] sign-in answer check failed', 'ANSWER_CODE_INVALID'],
      ]);
    },
  );

  it.each([
    ['nonce', { nonceOverride: 'wrong-nonce' }, 'ID_TOKEN_NONCE_INVALID'],
    ['issuer', { claimOverrides: { iss: 'https://evil.example' } }, 'ID_TOKEN_ISSUER_INVALID'],
    ['audience', { claimOverrides: { aud: 'another-client' } }, 'ID_TOKEN_AUDIENCE_INVALID'],
    [
      'authorized party',
      { claimOverrides: { azp: 'another-client' } },
      'ID_TOKEN_AUDIENCE_INVALID',
    ],
    ['expiry', { claimOverrides: { exp: 1 } }, 'ID_TOKEN_TIME_INVALID'],
    ['verified email', { claimOverrides: { email_verified: false } }, 'ID_TOKEN_EMAIL_INVALID'],
    ['signature', { tamperSignature: true }, 'ID_TOKEN_SIGNATURE_INVALID'],
  ])('rejects and names an invalid Google %s assertion', async (_label, options, reason) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    const result = await completeLogin(authEnv(), '/', options as GoogleFetchOptions);
    expect(result.callback.status).toBe(303);
    expect(result.callback.headers.get('Location')).toBe(
      'https://musixquare.com/?accountAuth=error',
    );
    expect(result.sessionCookie).toBeNull();
    // The fixed name alone: no code, token, nonce or account.
    expect(warn.mock.calls).toEqual([['[AccountAuth] sign-in token check failed', reason]]);
  });

  it('returns safely to the app when the provider or D1 is unavailable', async () => {
    const provider = await completeLogin(authEnv(), '/', { tokenStatus: 503 });
    expect(provider.callback.status).toBe(303);
    expect(provider.callback.headers.get('Location')).toBe(
      'https://musixquare.com/?accountAuth=error',
    );
    expect(provider.sessionCookie).toBeNull();

    vi.unstubAllGlobals();
    resetAccountAuthCachesForTests();
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const started = await startLogin(env);
    stubGoogle(started.location.searchParams.get('nonce')!);
    db.fail = true;
    const callback = await handleAccountAuthRequest(
      new Request(
        `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${started.location.searchParams.get('state')}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      env,
    );
    expect(callback?.status).toBe(303);
    expect(callback?.headers.get('Location')).toBe(
      'https://musixquare.com/000001?panel=connect&accountAuth=error#account',
    );
    expect(optionalAccountCookiePair(callback!)).toBeNull();
  });

  it('bounds a Google token response body that stalls after its headers', async () => {
    vi.useFakeTimers();
    const env = authEnv();
    const started = await startLogin(env);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"id_token":"unfinished'));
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

    const pending = handleAccountAuthRequest(
      new Request(
        `https://musixquare.com/api/auth/google/callback?code=authorization-code-123&state=${started.location.searchParams.get('state')}&${GOOGLE_CALLBACK_ISSUER_QUERY}`,
        { headers: { Cookie: started.flowCookie } },
      ),
      env,
    );
    await responseStarted;
    await vi.advanceTimersByTimeAsync(10_001);
    const callback = await pending;

    expect(callback?.status).toBe(303);
    expect(callback?.headers.get('Location')).toBe(
      'https://musixquare.com/000001?panel=connect&accountAuth=error#account',
    );
    expect(optionalAccountCookiePair(callback!)).toBeNull();
  });
});

describe('account session read reliability', () => {
  it('retains recent account activity after the touched session is cleaned up', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const account = [...db.accounts.values()][0]!;
    const storedSession = [...db.sessions.values()][0]!;
    account.updated_at = 1;
    storedSession.last_seen_at = 1;

    const response = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/session', {
        headers: { Cookie: login.sessionCookie! },
      }),
      env,
    );

    expect(response?.status).toBe(200);
    const durableLastActiveAt = storedSession.last_seen_at;
    expect(durableLastActiveAt).toBeGreaterThan(1);
    expect(account.updated_at).toBe(durableLastActiveAt);

    storedSession.expires_at = durableLastActiveAt;
    await expect(
      cleanupExpiredAccountSessions({ MUSIXQUARE_AUTH_DB: db }, durableLastActiveAt),
    ).resolves.toEqual({ configured: true, deleted: true });
    expect(db.sessions.size).toBe(0);
    expect(account.updated_at).toBe(durableLastActiveAt);
  });

  it('returns an authenticated session when the best-effort last-seen touch fails', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const storedSession = [...db.sessions.values()][0]!;
    storedSession.last_seen_at = 1;
    db.sessionTouchError = new Error('D1 touch unavailable');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const response = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/session', {
        headers: { Cookie: login.sessionCookie! },
      }),
      env,
    );

    expect(response?.status).toBe(200);
    await expect(response?.json()).resolves.toMatchObject({
      configured: true,
      authenticated: true,
    });
    expect(warn).toHaveBeenCalledWith(
      '[AccountAuth] Session last-seen touch failed',
      'storage-unavailable',
    );
  });

  it('keeps the authoritative session lookup fail-closed', async () => {
    const db = new FakeAuthDb();
    db.fail = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const response = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/session', {
        headers: { Cookie: accountSessionCookie('a'.repeat(43), 1, SESSION_PEPPER) },
      }),
      authEnv(db),
    );

    expect(response?.status).toBe(503);
    await expect(response?.json()).resolves.toEqual({
      error: 'AUTH_TEMPORARILY_UNAVAILABLE',
    });
    expect(warn).toHaveBeenCalledWith('[AccountAuth] session read failed', 'STORAGE_UNAVAILABLE');
  });

  it('returns the App Worker response before its conditional last-seen touch settles', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const storedSession = [...db.sessions.values()][0]!;
    storedSession.last_seen_at = 1;
    let releaseTouch!: () => void;
    db.sessionTouchGate = new Promise<void>((resolve) => {
      releaseTouch = resolve;
    });
    const deferred: Promise<unknown>[] = [];
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const response = await Promise.race([
        appWorker.fetch(
          new Request('https://musixquare.com/api/auth/session', {
            headers: { Cookie: login.sessionCookie! },
          }),
          env,
          {
            waitUntil: (task: Promise<unknown>) => deferred.push(task),
          },
        ),
        new Promise<never>((_resolve, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('App Worker awaited the best-effort session touch')),
            5_000,
          );
        }),
      ]);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ authenticated: true });
      expect(deferred).toHaveLength(1);
      expect(db.sessionTouchChanges).toBe(0);

      const newerLastSeenAt = Date.now() + 60_000;
      storedSession.last_seen_at = newerLastSeenAt;
      releaseTouch();
      await Promise.all(deferred);

      expect(storedSession.last_seen_at).toBe(newerLastSeenAt);
      expect(db.sessionTouchChanges).toBe(0);
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      releaseTouch();
      db.sessionTouchGate = null;
    }
  });
});

describe('account session mutations', () => {
  it('bounds one account to 128 browser sessions while retaining the newly issued session', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    const now = Date.now();
    for (let index = 0; index < 130; index += 1) {
      const sessionHash = `synthetic-session-${String(index).padStart(3, '0')}`;
      db.sessions.set(sessionHash, {
        session_hash: sessionHash,
        account_id: accountId,
        created_at: now + index,
        last_seen_at: now + index,
        expires_at: now + 86_400_000,
      });
    }

    vi.unstubAllGlobals();
    const latest = await completeLogin(env);
    expect(latest.callback.status).toBe(303);
    expect(db.sessions.size).toBe(128);
    expect([...db.sessions.values()].every((row) => row.account_id === accountId)).toBe(true);
    await expect(
      resolveAccountSession(
        new Request('https://musixquare.com/', {
          headers: { Cookie: latest.sessionCookie! },
        }),
        env,
      ),
    ).resolves.toMatchObject({ accountId });
  });

  it.each([
    { path: 'profile', method: 'PATCH', body: { nickname: 'Changed' } },
    { path: 'account', method: 'DELETE', body: { confirm: true } },
  ])(
    'binds $method $path to the confirmed session before any D1 writes',
    async ({ path, method, body }) => {
      const db = new FakeAuthDb();
      const env = authEnv(db);
      const first = await completeLogin(env);
      const firstScope = await statsScopeFor(env, first.sessionCookie!);
      const second = await completeLogin(env, '/', {
        claimOverrides: { sub: 'different-confirmation-account' },
      });
      vi.unstubAllGlobals();
      for (const session of db.sessions.values()) session.last_seen_at = 0;
      const before = structuredClone([...db.accounts.entries()]);
      const writes = vi.spyOn(db, 'run');
      for (const expectedScope of [undefined, 'malformed', firstScope]) {
        const headers = mutationHeaders(second.sessionCookie!);
        delete headers['X-MXQR-Account-Expected-Scope'];
        if (expectedScope !== undefined) headers['X-MXQR-Account-Expected-Scope'] = expectedScope;
        const response = await handleAccountAuthRequest(
          new Request(`https://musixquare.com/api/auth/${path}`, {
            method,
            headers,
            body: JSON.stringify(body),
          }),
          env,
        );
        expect(response?.status).toBe(409);
        await expect(response?.json()).resolves.toEqual({ error: 'ACCOUNT_SESSION_CHANGED' });
      }
      expect(writes).not.toHaveBeenCalled();
      expect([...db.accounts.entries()]).toEqual(before);
      expect(db.accountDeletions.size).toBe(0);
      expect(db.deletedSessions.size).toBe(0);
      expect(db.sessions.size).toBe(2);
      writes.mockRestore();
    },
  );

  it('normalizes profile nicknames and enforces same-origin CSRF', async () => {
    const env = authEnv();
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const sessionStatsScope = await statsScopeFor(env, login.sessionCookie!);
    const blocked = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: {
          Cookie: login.sessionCookie!,
          'Content-Type': 'application/json',
          'X-MXQR-Account-CSRF': '1',
        },
        body: JSON.stringify({ nickname: 'Minsu' }),
      }),
      env,
    );
    expect(blocked?.status).toBe(403);

    const updated = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ nickname: 'e\u0301' }),
      }),
      env,
    );
    expect(updated?.status).toBe(200);
    const payload = (await updated?.json()) as {
      account: { nickname: string; profileComplete: boolean };
      statsScope: string;
    };
    expect(payload.account.nickname).toBe('\u00e9');
    expect(payload.account.profileComplete).toBe(true);
    expect(payload.statsScope).toBe(sessionStatsScope);

    for (const nickname of [
      'Peer 3',
      'ADMIN',
      '#1',
      'name\u202E',
      'name\u0085',
      'Min su',
      '\u00a0Minsu',
      '남춘천\u3164닭갈비',
      'Min\u200Bsu',
      '\u0301',
      'fuck',
      'x'.repeat(13),
    ]) {
      const response = await handleAccountAuthRequest(
        new Request('https://musixquare.com/api/auth/profile', {
          method: 'PATCH',
          headers: mutationHeaders(login.sessionCookie!),
          body: JSON.stringify({ nickname }),
        }),
        env,
      );
      expect(response?.status, nickname).toBe(400);
      await expect(response?.json()).resolves.toEqual({ error: 'NICKNAME_INVALID' });
    }
  });

  it('stores and reads aggregate-only account stats with strict delta bounds', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const statsScope = await statsScopeFor(env, login.sessionCookie!);

    const initial = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/stats', {
        headers: { Cookie: login.sessionCookie!, 'X-MXQR-Account-Stats-Scope': statsScope },
      }),
      env,
    );
    expect(initial?.status).toBe(200);
    await expect(initial?.json()).resolves.toEqual({
      stats: { sessionCount: 0, listeningSeconds: 0, trackCount: 0 },
    });
    expect(db.accountStats.size).toBe(0);

    const blocked = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/stats', {
        method: 'PATCH',
        headers: {
          Cookie: login.sessionCookie!,
          'Content-Type': 'application/json',
          'X-MXQR-Account-CSRF': '1',
        },
        body: JSON.stringify({
          sessionCountDelta: 1,
          listeningSecondsDelta: 60,
          trackCountDelta: 2,
        }),
      }),
      env,
    );
    expect(blocked?.status).toBe(403);
    expect(db.accountStats.size).toBe(0);

    const missingScope = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/stats', {
        method: 'PATCH',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({
          sessionCountDelta: 1,
          listeningSecondsDelta: 60,
          trackCountDelta: 2,
        }),
      }),
      env,
    );
    expect(missingScope?.status).toBe(400);
    await expect(missingScope?.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    expect(db.accountStats.size).toBe(0);

    const patch = (body: unknown) =>
      handleAccountAuthRequest(
        new Request('https://musixquare.com/api/auth/stats', {
          method: 'PATCH',
          headers: statsMutationHeaders(login.sessionCookie!, statsScope),
          body: JSON.stringify(body),
        }),
        env,
      );
    const first = await patch({
      sessionCountDelta: 1,
      listeningSecondsDelta: 60,
      trackCountDelta: 2,
    });
    expect(first?.status).toBe(200);
    await expect(first?.json()).resolves.toEqual({
      stats: { sessionCount: 1, listeningSeconds: 60, trackCount: 2 },
    });

    const second = await patch({
      sessionCountDelta: 2,
      listeningSecondsDelta: 180,
      trackCountDelta: 3,
    });
    expect(second?.status).toBe(200);
    await expect(second?.json()).resolves.toEqual({
      stats: { sessionCount: 3, listeningSeconds: 240, trackCount: 5 },
    });
    expect([...db.accountStats.values()]).toEqual([
      expect.objectContaining({
        session_count: 3,
        listening_seconds: 240,
        track_count: 5,
      }),
    ]);

    for (const invalid of [
      { sessionCountDelta: 0, listeningSecondsDelta: 0, trackCountDelta: 0 },
      { sessionCountDelta: -1, listeningSecondsDelta: 0, trackCountDelta: 0 },
      { sessionCountDelta: 101, listeningSecondsDelta: 0, trackCountDelta: 0 },
      { sessionCountDelta: 0, listeningSecondsDelta: 3601, trackCountDelta: 0 },
      { sessionCountDelta: 0, listeningSecondsDelta: 0, trackCountDelta: 1001 },
      { sessionCountDelta: 1.5, listeningSecondsDelta: 0, trackCountDelta: 0 },
      {
        sessionCountDelta: 1,
        listeningSecondsDelta: 0,
        trackCountDelta: 0,
        roomCode: '123456',
      },
    ]) {
      const response = await patch(invalid);
      expect(response?.status).toBe(400);
      await expect(response?.json()).resolves.toEqual({ error: 'INVALID_REQUEST' });
    }
    expect([...db.accountStats.values()][0]).toMatchObject({
      session_count: 3,
      listening_seconds: 240,
      track_count: 5,
    });
  });

  it('rejects a stale stats scope after an authenticated account switch without writing', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const first = await completeLogin(env);
    const second = await completeLogin(env, undefined, {
      claimOverrides: { sub: 'second-stats-account' },
    });
    vi.unstubAllGlobals();

    const firstScope = await statsScopeFor(env, first.sessionCookie!);
    const secondScope = await statsScopeFor(env, second.sessionCookie!);
    expect(secondScope).not.toBe(firstScope);

    const stale = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/stats', {
        method: 'PATCH',
        headers: statsMutationHeaders(second.sessionCookie!, firstScope),
        body: JSON.stringify({
          sessionCountDelta: 1,
          listeningSecondsDelta: 60,
          trackCountDelta: 2,
        }),
      }),
      env,
    );
    expect(stale?.status).toBe(409);
    await expect(stale?.json()).resolves.toEqual({ error: 'ACCOUNT_STATS_SCOPE_MISMATCH' });
    expect(db.accountStats.size).toBe(0);

    const accepted = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/stats', {
        method: 'PATCH',
        headers: statsMutationHeaders(second.sessionCookie!, secondScope),
        body: JSON.stringify({
          sessionCountDelta: 1,
          listeningSecondsDelta: 60,
          trackCountDelta: 2,
        }),
      }),
      env,
    );
    expect(accepted?.status).toBe(200);
    const secondSession = await resolveAccountSession(
      new Request('https://musixquare.com/', {
        headers: { Cookie: second.sessionCookie! },
      }),
      env,
    );
    expect([...db.accountStats.values()]).toEqual([
      expect.objectContaining({
        account_id: secondSession?.accountId,
        session_count: 1,
        listening_seconds: 60,
        track_count: 2,
      }),
    ]);
  });

  it('rejects aggregate overflow and new writes behind an account-deletion fence', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const statsScope = await statsScopeFor(env, login.sessionCookie!);
    const accountId = [...db.accounts.keys()][0]!;
    const patch = () =>
      handleAccountAuthRequest(
        new Request('https://musixquare.com/api/auth/stats', {
          method: 'PATCH',
          headers: statsMutationHeaders(login.sessionCookie!, statsScope),
          body: JSON.stringify({
            sessionCountDelta: 1,
            listeningSecondsDelta: 0,
            trackCountDelta: 0,
          }),
        }),
        env,
      );

    db.accountStats.set(accountId, {
      account_id: accountId,
      session_count: Number.MAX_SAFE_INTEGER,
      listening_seconds: 0,
      track_count: 0,
    });
    const overflow = await patch();
    expect(overflow?.status).toBe(409);
    await expect(overflow?.json()).resolves.toEqual({ error: 'ACCOUNT_STATS_LIMIT_REACHED' });

    db.accountStats.set(accountId, {
      account_id: accountId,
      session_count: 0,
      listening_seconds: 0,
      track_count: 0,
    });
    db.accountDeletions.set(accountId, Date.now());
    const fenced = await patch();
    expect(fenced?.status).toBe(409);
    await expect(fenced?.json()).resolves.toEqual({ error: 'ACCOUNT_STATS_UPDATE_REJECTED' });
    expect(db.accountStats.get(accountId)?.session_count).toBe(0);
  });

  it('reserves nickname compatibility keys globally and reports only real collisions', async () => {
    const db = new FakeAuthDb();
    const first = await completeLogin(authEnv(db));
    const second = await completeLogin(authEnv(db), undefined, {
      claimOverrides: { sub: 'second-google-account' },
    });
    vi.unstubAllGlobals();

    const firstWrite = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(first.sessionCookie!),
        body: JSON.stringify({ nickname: 'MUSIXQUARE' }),
      }),
      authEnv(db),
    );
    expect(firstWrite?.status).toBe(200);

    for (const nickname of ['musixquare', 'ＭＵＳＩＸＱＵＡＲＥ']) {
      const collision = await handleAccountAuthRequest(
        new Request('https://musixquare.com/api/auth/profile', {
          method: 'PATCH',
          headers: mutationHeaders(second.sessionCookie!),
          body: JSON.stringify({ nickname }),
        }),
        authEnv(db),
      );
      expect(collision?.status, nickname).toBe(409);
      await expect(collision?.json()).resolves.toEqual({ error: 'NICKNAME_TAKEN' });
    }

    const casingChange = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(first.sessionCookie!),
        body: JSON.stringify({ nickname: 'musixquare' }),
      }),
      authEnv(db),
    );
    expect(casingChange?.status).toBe(200);
  });

  it('does not misreport an unrelated nickname write failure as a collision', async () => {
    const db = new FakeAuthDb();
    const login = await completeLogin(authEnv(db));
    vi.unstubAllGlobals();
    db.nicknameWriteError = new Error('D1 disk I/O error');

    const response = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ nickname: 'FreshName' }),
      }),
      authEnv(db),
    );

    expect(response?.status).toBe(503);
    await expect(response?.json()).resolves.toEqual({
      error: 'AUTH_TEMPORARILY_UNAVAILABLE',
    });
  });

  it('replaces a browser spoof with a verified short-lived PRO account assertion', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const profile = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ nickname: 'Minsu' }),
      }),
      env,
    );
    expect(profile?.status).toBe(200);

    const assertionSecret = 'facade-assertion-secret-'.padEnd(48, 'a');
    let forwarded: Request | null = null;
    const response = await appWorker.fetch(
      new Request('https://musixquare.com/api/pro-room/v1/rooms/000001/sessions', {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          Cookie: login.sessionCookie!,
          [ACCOUNT_ASSERTION_HEADER]: 'browser-spoof',
        },
        body: JSON.stringify({ pin: '12345678', displayName: 'Peer' }),
      }),
      {
        ...env,
        MUSIXQUARE_ADMIN_DB: createProRoomRegistryDb(),
        MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: assertionSecret,
        PRO_ROOM_PUBLIC_API: {
          fetch: vi.fn(async (request: Request) => {
            forwarded = request;
            return Response.json({ ok: true }, { headers: { 'x-mxqr-account-linked': '1' } });
          }),
        },
      },
      createAppExecutionContextFixture(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('x-mxqr-account-linked')).toBeNull();
    expect([...db.proRoomLinks.values()]).toEqual([
      expect.objectContaining({ room_code: '000001' }),
    ]);
    expect(forwarded).not.toBeNull();
    expect(forwarded!.headers.get('Cookie')).toBeNull();
    const assertion = forwarded!.headers.get(ACCOUNT_ASSERTION_HEADER);
    expect(assertion).not.toBe('browser-spoof');
    await expect(
      verifyAccountAssertion(assertion, assertionSecret, {
        audience: ACCOUNT_ASSERTION_AUDIENCE_PRO_ROOM,
        roomCode: '000001',
      }),
    ).resolves.toMatchObject({ nickname: 'Minsu', roomCode: '000001' });
  });

  it('renews an existing PRO account lease without rewriting the cleanup reverse index', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const profile = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ nickname: 'Minsu' }),
      }),
      env,
    );
    expect(profile?.status).toBe(200);

    const assertionSecret = 'facade-assertion-secret-'.padEnd(48, 'a');
    let forwarded: Request | null = null;
    const response = await appWorker.fetch(
      new Request(
        'https://musixquare.com/api/pro-room/v1/rooms/000001/sessions/current/account/lease',
        {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            Cookie: `${login.sessionCookie}; __Secure-mxqr_pro_session_000001=room-session`,
            [ACCOUNT_ASSERTION_HEADER]: 'browser-spoof',
          },
        },
      ),
      {
        ...env,
        // Lease renewal cannot establish a new account-room relationship and
        // therefore skips the reverse-index write, but still resolves the
        // current immutable generation before an assertion is minted.
        MUSIXQUARE_ADMIN_DB: createProRoomRegistryDb(),
        MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: assertionSecret,
        PRO_ROOM_PUBLIC_API: {
          fetch: vi.fn(async (request: Request) => {
            forwarded = request;
            return Response.json({ ok: true, leaseExpiresAtMs: Date.now() + 120_000 });
          }),
        },
      },
      createAppExecutionContextFixture(),
    );
    expect(response.status).toBe(200);
    expect(db.proRoomLinks.size).toBe(0);
    expect(forwarded).not.toBeNull();
    expect(forwarded!.headers.get('Cookie')).toBe('__Host-mxqr_pro_session_000001=room-session');
    const assertion = forwarded!.headers.get(ACCOUNT_ASSERTION_HEADER);
    expect(assertion).not.toBe('browser-spoof');
    await expect(
      verifyAccountAssertion(assertion, assertionSecret, {
        audience: ACCOUNT_ASSERTION_AUDIENCE_PRO_ROOM,
        roomCode: '000001',
      }),
    ).resolves.toMatchObject({ nickname: 'Minsu', roomCode: '000001' });
  });

  it('answers a lease renewal whose account read failed as temporary, not as a sign-out', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    db.fail = true;
    const upstream = vi.fn(async () =>
      Response.json({ error: 'ACCOUNT_REQUIRED' }, { status: 401 }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const renew = (cookie: string) =>
      appWorker.fetch(
        new Request(
          'https://musixquare.com/api/pro-room/v1/rooms/000001/sessions/current/account/lease',
          {
            method: 'POST',
            headers: {
              Origin: 'https://musixquare.com',
              Cookie: `${cookie}__Secure-mxqr_pro_session_000001=room-session`,
            },
          },
        ),
        {
          ...env,
          MUSIXQUARE_ADMIN_DB: createProRoomRegistryDb(),
          MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'facade-assertion-secret-'.padEnd(48, 'a'),
          PRO_ROOM_PUBLIC_API: { fetch: upstream },
        },
        createAppExecutionContextFixture(),
      );

    const failed = await renew(`${login.sessionCookie}; `);
    expect(failed.status).toBe(503);
    await expect(failed.json()).resolves.toEqual({
      error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE',
    });
    expect(upstream).not.toHaveBeenCalled();

    // Without an account cookie it is a sign-out, which the room answers.
    expect((await renew('')).status).toBe(401);
    expect(upstream).toHaveBeenCalledOnce();
  });

  it('does not grow account cleanup edges for unregistered rooms with invalid PINs', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    const profile = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ nickname: 'Minsu' }),
      }),
      env,
    );
    expect(profile?.status).toBe(200);

    const upstreamFetch = vi.fn(async (request: Request) => {
      expect(request.headers.get(ACCOUNT_ASSERTION_HEADER)).toBeNull();
      return Response.json({ error: 'PIN_INVALID' }, { status: 401 });
    });
    const facadeEnv = {
      ...env,
      MUSIXQUARE_ADMIN_DB: createProRoomRegistryDb(),
      MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'facade-assertion-secret-'.padEnd(48, 'a'),
      PRO_ROOM_PUBLIC_API: { fetch: upstreamFetch },
    };
    const attemptInvalidPin = async (roomCode: string): Promise<void> => {
      const response = await appWorker.fetch(
        new Request(`https://musixquare.com/api/pro-room/v1/rooms/${roomCode}/sessions`, {
          method: 'POST',
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            Cookie: login.sessionCookie!,
          },
          body: JSON.stringify({ pin: '99999999', displayName: 'Peer' }),
        }),
        facadeEnv,
        createAppExecutionContextFixture(),
      );
      expect(response.status).toBe(401);
    };

    // First preserve the direct invariant from the original regression: an
    // invalid attempt against an empty reverse index must not create even one
    // cleanup edge.
    const emptyIndexRoomCode = '001000';
    await attemptInvalidPin(emptyIndexRoomCode);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
    expect(db.proRoomLinks.size).toBe(0);
    expect(db.proRoomLinks.has(`${accountId}:${emptyIndexRoomCode}`)).toBe(false);

    // Then exercise the same path at the actual production limit without
    // paying for 1,001 complete Worker requests. An unregistered room must not
    // be rejected locally as though it had consumed a cleanup edge.
    for (let index = 0; index < 1_000; index += 1) {
      const roomCode = String(index).padStart(6, '0');
      db.proRoomLinks.set(`${accountId}:${roomCode}`, {
        account_id: accountId,
        room_code: roomCode,
        first_linked_at: 1,
        last_seen_at: 1,
      });
    }
    const atLimitRoomCodes = ['001001', '001002', '001003'];
    for (const roomCode of atLimitRoomCodes) await attemptInvalidPin(roomCode);

    expect(upstreamFetch).toHaveBeenCalledTimes(1 + atLimitRoomCodes.length);
    expect(db.proRoomLinks.size).toBe(1_000);
    expect(
      [emptyIndexRoomCode, ...atLimitRoomCodes].filter((roomCode) =>
        db.proRoomLinks.has(`${accountId}:${roomCode}`),
      ),
    ).toEqual([]);
  });

  it.each(['suspended', 'decommissioning', 'missing', 'read-failure', 'reused', 'decommissioned'])(
    'preserves account cleanup edges during a %s registry race unless completion is proven',
    async (race) => {
      const db = new FakeAuthDb();
      const env = authEnv(db);
      const login = await completeLogin(env);
      const accountId = [...db.accounts.keys()][0]!;
      const account = db.accounts.get(accountId)!;
      account.nickname = 'Minsu';
      account.profile_complete = 1;
      const otherAccountId = `acct_${'B'.repeat(22)}`;
      for (const [id, generation] of [
        [accountId, 7],
        [otherAccountId, 7],
        [otherAccountId, 8],
      ] as const) {
        db.proRoomLinks.set(`${id}:000123:${generation}`, {
          account_id: id,
          room_code: '000123',
          room_generation: generation,
          first_linked_at: 1,
          last_seen_at: 1,
        });
      }
      let preflightReads = 0;
      const registry = {
        prepare: (sql: string) => ({
          bind: (...values: unknown[]) => ({
            first: async () => {
              if (sql.includes('mxqr_pro_room_generation_history')) {
                expect(values).toEqual(['000123', 7]);
                if (race === 'read-failure') throw new Error('registry unavailable');
                return race === 'decommissioned'
                  ? { room_code: '000123', room_generation: 7 }
                  : null;
              }
              preflightReads += 1;
              if (preflightReads === 1) return { status: 'registered', room_generation: 7 };
              if (race === 'read-failure') throw new Error('registry unavailable');
              if (race === 'missing') return null;
              return {
                status: race === 'reused' ? 'registered' : race,
                room_generation: race === 'reused' ? 8 : 7,
              };
            },
          }),
        }),
      };
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/pro-room/v1/rooms/000123/sessions', {
          method: 'POST',
          headers: mutationHeaders(login.sessionCookie!),
          body: JSON.stringify({ pin: '12345678', requestId: 'account-edge-race-request' }),
        }),
        {
          ...env,
          MUSIXQUARE_ADMIN_DB: registry,
          MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET: 'edge-race-secret-'.padEnd(48, 'x'),
          PRO_ROOM_PUBLIC_API: {
            fetch: async (request: Request) => {
              expect(request.headers.get(ACCOUNT_ASSERTION_HEADER)).toBeNull();
              return Response.json({ error: 'PRO_ROOM_SUSPENDED' }, { status: 409 });
            },
          },
        },
      );
      expect(response.status).toBe(409);
      // Once before the edge is written and once after it.
      expect(preflightReads).toBe(2);
      expect(db.proRoomLinks.has(`${otherAccountId}:000123:8`)).toBe(true);
      expect(db.proRoomLinks.has(`${otherAccountId}:000123:7`)).toBe(race !== 'decommissioned');
      expect(db.proRoomLinks.has(`${accountId}:000123:7`)).toBe(race !== 'decommissioned');
    },
  );

  it('logs out one session, all sessions, and permanently deletes the account', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const first = await completeLogin(env);
    vi.unstubAllGlobals();
    resetAccountAuthCachesForTests();
    const second = await completeLogin(env);
    vi.unstubAllGlobals();
    expect(db.accounts.size).toBe(1);
    expect(db.sessions.size).toBe(2);

    const logout = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/logout', {
        method: 'POST',
        headers: mutationHeaders(first.sessionCookie!),
        body: '{}',
      }),
      env,
    );
    expect(logout?.status).toBe(200);
    expect(db.sessions.size).toBe(1);
    expect(db.deletedSessions.size).toBe(0);
    expect(cookiePair(logout!, first.sessionCookie!.split('=')[0])).toBe(
      `${first.sessionCookie!.split('=')[0]}=`,
    );

    const logoutAll = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/logout-all', {
        method: 'POST',
        headers: mutationHeaders(second.sessionCookie!),
        body: '{}',
      }),
      env,
    );
    expect(logoutAll?.status).toBe(200);
    expect(db.sessions.size).toBe(0);
    expect(db.deletedSessions.size).toBe(0);

    resetAccountAuthCachesForTests();
    const third = await completeLogin(env);
    vi.unstubAllGlobals();
    const accountId = [...db.accounts.keys()][0]!;
    db.accountStats.set(accountId, {
      account_id: accountId,
      session_count: 4,
      listening_seconds: 900,
      track_count: 12,
    });
    const missingConfirmation = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(third.sessionCookie!),
        body: JSON.stringify({ confirm: false }),
      }),
      env,
    );
    expect(missingConfirmation?.status).toBe(400);

    const orphanAccountProGrants = vi.fn(async () => true);
    const deleted = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(third.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
      undefined,
      { orphanAccountProGrants },
    );
    expect(deleted?.status).toBe(200);
    expect(db.accounts.size).toBe(0);
    expect(db.accountStats.size).toBe(0);
    expect(db.sessions.size).toBe(0);
    expect(db.deletedSessions.size).toBe(1);
    expect(orphanAccountProGrants).toHaveBeenCalledTimes(2);
    expect(orphanAccountProGrants).toHaveBeenCalledWith(accountId);
    const tombstone = [...db.deletedSessions.values()][0];
    expect(tombstone.expires_at - tombstone.deleted_at).toBe(10 * 60 * 1000);
    expect(cookiePair(deleted!, third.sessionCookie!.split('=')[0])).toBe(third.sessionCookie);
    const deletionSetCookie = setCookieValues(deleted!).find((cookie) =>
      cookie.startsWith(`${third.sessionCookie!};`),
    );
    expect(deletionSetCookie).toContain(`Expires=${new Date(tombstone.expires_at).toUTCString()}`);
    expect(deletionSetCookie).not.toContain('Max-Age=');
  });

  it('logs every device of the account out at once, and nobody else', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const phone = await completeLogin(env);
    const laptop = await completeLogin(env);
    const other = await completeLogin(env, '/', { claimOverrides: { sub: 'another-account' } });
    vi.unstubAllGlobals();
    expect(db.accounts.size).toBe(2);
    expect(db.sessions.size).toBe(3);

    const logoutAll = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/logout-all', {
        method: 'POST',
        headers: mutationHeaders(phone.sessionCookie!),
        body: '{}',
      }),
      env,
    );
    expect(logoutAll?.status).toBe(200);
    for (const [login, authenticated] of [
      [phone, false],
      [laptop, false],
      [other, true],
    ] as const) {
      const session = await handleAccountAuthRequest(
        new Request('https://musixquare.com/api/auth/session', {
          headers: { Cookie: login.sessionCookie! },
        }),
        env,
      );
      await expect(session?.json()).resolves.toMatchObject({ authenticated });
    }
    expect(db.sessions.size).toBe(1);
  });

  it.each([
    { path: 'profile', method: 'PATCH', body: { nickname: 'Changed' } },
    {
      path: 'stats',
      method: 'PATCH',
      body: { sessionCountDelta: 1, listeningSecondsDelta: 60, trackCountDelta: 1 },
    },
    { path: 'logout', method: 'POST', body: {} },
    { path: 'logout-all', method: 'POST', body: {} },
    { path: 'account', method: 'DELETE', body: { confirm: true } },
    {
      path: 'room-assertion',
      method: 'POST',
      body: { roomCode: '123456', peerId: 'guest-1', role: 'guest' },
    },
  ])('refuses $method $path from another site', async ({ path, method, body }) => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const statsScope = await statsScopeFor(env, login.sessionCookie!);
    vi.unstubAllGlobals();
    const accounts = structuredClone([...db.accounts.entries()]);
    const send = async (changes: Record<string, string | null>) => {
      const headers = new Headers(statsMutationHeaders(login.sessionCookie!, statsScope));
      for (const [name, value] of Object.entries(changes)) {
        if (value === null) headers.delete(name);
        else headers.set(name, value);
      }
      const response = await handleAccountAuthRequest(
        new Request(`https://musixquare.com/api/auth/${path}`, {
          method,
          headers,
          body: JSON.stringify(body),
        }),
        env,
      );
      return { status: response?.status, body: await response?.json() };
    };

    const writes = vi.spyOn(db, 'run');
    const foreignRequests: Record<string, string | null>[] = [
      { 'X-MXQR-Account-CSRF': null },
      { Origin: null },
      { Origin: 'https://attacker.example' },
      { Origin: 'https://www.musixquare.com' },
      { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Site': 'same-site' },
    ];
    for (const changes of foreignRequests) {
      expect(await send(changes), JSON.stringify(changes)).toEqual({
        status: 403,
        body: { error: 'CSRF_FAILED' },
      });
    }
    expect(writes).not.toHaveBeenCalled();
    expect([...db.accounts.entries()]).toEqual(accounts);
    expect(db.sessions.size).toBe(1);
    // The same request from the app itself is taken.
    expect((await send({ 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
  });

  it.each([
    { path: 'profile', method: 'PATCH', body: { nickname: 'Changed' } },
    { path: 'stats', method: 'GET', body: undefined },
    { path: 'logout-all', method: 'POST', body: {} },
    { path: 'account', method: 'DELETE', body: { confirm: true } },
  ])('refuses $method $path with a login whose time is over', async ({ path, method, body }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const headers = statsMutationHeaders(
      login.sessionCookie!,
      await statsScopeFor(env, login.sessionCookie!),
    );
    const [session] = db.sessions.values();
    vi.setSystemTime(session.expires_at - 1);
    await expect(
      resolveAccountSession(
        new Request('https://musixquare.com/', { headers: { Cookie: login.sessionCookie! } }),
        env,
      ),
    ).resolves.toMatchObject({ profileComplete: false });

    vi.setSystemTime(session.expires_at);
    const response = await handleAccountAuthRequest(
      new Request(`https://musixquare.com/api/auth/${path}`, {
        method,
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    );
    expect(response?.status).toBe(401);
    await expect(response?.json()).resolves.toEqual({ error: 'AUTH_REQUIRED' });
    expect(optionalAccountCookiePair(response!)).toBeNull();
    expect(db.sessions.size).toBe(0);
    expect([...db.accounts.values()]).toMatchObject([{ status: 'active', nickname: null }]);
  });

  it('gives a login whose time is over no account, neither in the app nor in a room', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const [accountId] = db.accounts.keys();
    Object.assign(db.accounts.get(accountId)!, { nickname: 'Minsu', profile_complete: 1 });
    const [stored] = [...db.sessions.values()];
    const cookie = { Cookie: login.sessionCookie! };
    const ask = async (path: string, init: RequestInit) =>
      (await handleAccountAuthRequest(
        new Request(`https://musixquare.com/api/auth/${path}`, init),
        env,
      ))!.json();
    const roomAssertion = {
      method: 'POST',
      headers: mutationHeaders(login.sessionCookie!),
      body: JSON.stringify({ roomCode: '123456', peerId: 'guest-1', role: 'guest' }),
    };
    await expect(ask('room-assertion', roomAssertion)).resolves.toMatchObject({
      assertion: expect.any(String),
    });

    vi.setSystemTime(stored.expires_at);
    for (const check of [
      async () =>
        expect(await ask('session', { headers: cookie })).toMatchObject({ authenticated: false }),
      async () =>
        expect(await ask('room-assertion', roomAssertion)).toEqual({
          assertion: null,
          deletionAssertion: null,
        }),
      async () =>
        expect(
          await resolveAccountSession(
            new Request('https://musixquare.com/', { headers: cookie }),
            env,
          ),
        ).toBeNull(),
    ]) {
      db.sessions.set(stored.session_hash, { ...stored });
      await check();
      expect(db.sessions.size).toBe(0);
    }
  });

  it('keeps ordinary logout independent from account-deletion jobs and PRO authority', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    db.proRoomLinks.set(`${accountId}:000001`, {
      account_id: accountId,
      room_code: '000001',
      room_generation: 4,
      first_linked_at: 1,
      last_seen_at: 1,
    });
    vi.unstubAllGlobals();

    const logout = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/logout', {
        method: 'POST',
        headers: mutationHeaders(login.sessionCookie!),
        body: '{}',
      }),
      env,
    );

    expect(logout?.status).toBe(200);
    expect(db.accounts.get(accountId)?.status).toBe('active');
    expect(db.proRoomLinks.size).toBe(1);
    expect(db.accountDeletions.size).toBe(0);
    expect(db.deletedSessions.size).toBe(0);
  });

  it('turns every deleted-account browser cookie into deletion-only Standard-room proof', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const first = await completeLogin(env);
    vi.unstubAllGlobals();
    resetAccountAuthCachesForTests();
    const second = await completeLogin(env);
    vi.unstubAllGlobals();
    const deletedAccountId = [...db.accounts.keys()][0]!;

    const deleted = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(first.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
    );
    expect(deleted?.status).toBe(200);
    expect(db.deletedSessions.size).toBe(2);
    expect(db.accounts.has(deletedAccountId)).toBe(false);

    for (const [index, cookie] of [first.sessionCookie!, second.sessionCookie!].entries()) {
      const peerId = `deleted-device-${index + 1}`;
      const response = await handleAccountAuthRequest(
        new Request('https://musixquare.com/api/auth/room-assertion', {
          method: 'POST',
          headers: mutationHeaders(cookie),
          body: JSON.stringify({ roomCode: '123456', peerId, role: 'guest' }),
        }),
        env,
      );
      expect(response?.status).toBe(200);
      const payload = (await response!.json()) as {
        assertion: unknown;
        deletionAssertion: string | null;
      };
      expect(payload.assertion).toBeNull();
      expect(payload.deletionAssertion).toEqual(expect.any(String));
      await expect(
        verifyStandardRoomAccountDeletionAssertion(
          payload.deletionAssertion,
          STANDARD_ROOM_ASSERTION_SECRET,
          { roomCode: '123456', peerId, role: 'guest' },
        ),
      ).resolves.toMatchObject({
        roomCode: '123456',
        peerId,
        role: 'guest',
      });
      await expect(
        verifyStandardRoomAccountAssertion(
          payload.deletionAssertion,
          STANDARD_ROOM_ASSERTION_SECRET,
          {
            roomCode: '123456',
            peerId,
            role: 'guest',
          },
        ),
      ).resolves.toBeNull();
    }

    const tombstone = db.deletedSessions.values().next().value as DeletedSessionRow;
    tombstone.expires_at = Date.now() - 1;
    const expired = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/room-assertion', {
        method: 'POST',
        headers: mutationHeaders(first.sessionCookie!),
        body: JSON.stringify({
          roomCode: '123456',
          peerId: 'deleted-device-1',
          role: 'guest',
        }),
      }),
      env,
    );
    expect(expired?.status).toBe(200);
    await expect(expired!.json()).resolves.toEqual({
      assertion: null,
      deletionAssertion: null,
    });
    expect(cookiePair(expired!, first.sessionCookie!.split('=')[0])).toBe(
      `${first.sessionCookie!.split('=')[0]}=`,
    );
  });

  it('purges every linked PRO authority before deleting the account', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    for (const roomCode of ['000001', '000007']) {
      db.proRoomLinks.set(`${accountId}:${roomCode}`, {
        account_id: accountId,
        room_code: roomCode,
        first_linked_at: 1,
        last_seen_at: 1,
      });
    }
    vi.unstubAllGlobals();

    const request = () =>
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      });
    const missingCleanup = await handleAccountAuthRequest(request(), env);
    expect(missingCleanup?.status).toBe(503);
    expect(db.accounts.has(accountId)).toBe(true);
    expect(db.proRoomLinks.size).toBe(2);

    const purged: string[] = [];
    const deleted = await handleAccountAuthRequest(request(), env, undefined, {
      purgeProRoomAccountAuthority: async (input: { accountId: string; roomCode: string }) => {
        expect(input.accountId).toBe(accountId);
        if (purged.length === 0) {
          await expect(
            recordAccountProRoomLink(env, accountId, '000009', Date.now(), 0),
          ).resolves.toBe(false);
        }
        purged.push(input.roomCode);
        return true;
      },
    });
    expect(deleted?.status).toBe(200);
    expect(purged).toEqual(['000001', '000007']);
    expect(db.accounts.size).toBe(0);
    expect(db.sessions.size).toBe(0);
    expect(db.proRoomLinks.size).toBe(0);
  });

  it('keeps deletion committed and resumable when D1 fails after an irreversible PRO purge', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    db.proRoomLinks.set(`${accountId}:000001`, {
      account_id: accountId,
      room_code: '000001',
      room_generation: 7,
      first_linked_at: 1,
      last_seen_at: 1,
    });
    vi.unstubAllGlobals();

    const originalBatch = db.batch.bind(db);
    let failExactEdgeDelete = true;
    db.batch = async (statements: FakeStatement[]) => {
      if (
        failExactEdgeDelete &&
        statements.some(
          (statement) =>
            normalizeSql(statement.sql).startsWith(
              'delete from mxqr_account_pro_room_generations',
            ) && statement.values.length === 3,
        )
      ) {
        throw new Error('D1 failed after the remote authority purge');
      }
      return originalBatch(statements);
    };

    let purgeCalls = 0;
    const purge = async () => {
      purgeCalls += 1;
      expect(db.accounts.get(accountId)?.status).toBe('disabled');
      expect(db.sessions.size).toBe(0);
      expect(db.accountDeletions.has(accountId)).toBe(true);
      return true;
    };
    const accepted = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
      undefined,
      { purgeProRoomAccountAuthority: purge },
    );

    expect(accepted?.status).toBe(202);
    await expect(accepted!.json()).resolves.toEqual({ ok: true, pending: true });
    expect(purgeCalls).toBe(1);
    expect(db.accounts.get(accountId)?.status).toBe('disabled');
    expect(db.proRoomLinks.size).toBe(1);
    expect(db.accountDeletions.has(accountId)).toBe(true);

    failExactEdgeDelete = false;
    await expect(
      cleanupPendingAccountDeletions(env, { purgeProRoomAccountAuthority: purge }, { accountId }),
    ).resolves.toMatchObject({
      purgedEdges: 1,
      failedEdges: 0,
      completedAccounts: 1,
      pendingAccounts: 0,
    });
    expect(purgeCalls).toBe(2);
    expect(db.accounts.has(accountId)).toBe(false);
    expect(db.accountDeletions.has(accountId)).toBe(false);
  });

  it('fails account deletion closed when the generation reverse index is transiently unavailable', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    vi.unstubAllGlobals();
    const originalAll = db.all.bind(db);
    db.all = async (sql: string, values: unknown[]) => {
      if (normalizeSql(sql).includes('from mxqr_account_pro_room_generations')) {
        throw new Error('transient D1 timeout');
      }
      return originalAll(sql, values);
    };

    const response = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
      undefined,
      {
        purgeProRoomAccountAuthority: async () => true,
      },
    );

    expect(response?.status).toBe(503);
    expect(db.accounts.has(accountId)).toBe(true);
    expect(db.sessions.size).toBe(1);
    expect(db.accountDeletions.has(accountId)).toBe(false);
  });

  it('keeps the minute sweep off a fresh foreground fence and withdraws an old one of an active account', async () => {
    vi.useFakeTimers();
    const now = 1_900_000_000_000;
    vi.setSystemTime(now);
    const db = new FakeAuthDb();
    const env = authEnv(db);
    await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    db.proRoomLinks.set(`${accountId}:000001:7`, {
      account_id: accountId,
      room_code: '000001',
      room_generation: 7,
      first_linked_at: 1,
      last_seen_at: 1,
    });
    db.accountDeletions.set(accountId, now);
    vi.unstubAllGlobals();

    let purgeCalls = 0;
    const integrations = {
      purgeProRoomAccountAuthority: async () => {
        purgeCalls += 1;
        return true;
      },
    };
    await expect(cleanupPendingAccountDeletions(env, integrations)).resolves.toMatchObject({
      processedAccounts: 0,
      completedAccounts: 0,
      pendingAccounts: 0,
    });
    expect(purgeCalls).toBe(0);
    expect(db.accounts.get(accountId)?.status).toBe('active');
    expect(db.sessions.size).toBe(1);
    expect(db.accountDeletions.has(accountId)).toBe(true);

    db.accountDeletions.set(accountId, now - 10 * 60 * 1000);
    await expect(cleanupPendingAccountDeletions(env, integrations)).resolves.toMatchObject({
      processedAccounts: 1,
      purgedEdges: 0,
      failedEdges: 0,
      completedAccounts: 0,
      pendingAccounts: 0,
    });
    expect(purgeCalls).toBe(0);
    expect(db.accounts.get(accountId)?.status).toBe('active');
    expect(db.sessions.size).toBe(1);
    expect(db.proRoomLinks.size).toBe(1);
    expect(db.accountDeletions.has(accountId)).toBe(false);
  });

  it('rotates two failed deletion jobs so a later recoverable account runs next', async () => {
    vi.useFakeTimers();
    const now = 1_900_000_000_000;
    vi.setSystemTime(now);
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const jobs = ['A', 'B', 'C'].map((letter, index) => {
      const accountId = `acct_${letter.repeat(22)}`;
      const subjectHash = letter.repeat(43);
      const roomCode = `00010${index}`;
      const roomGeneration = index + 1;
      db.accounts.set(accountId, {
        account_id: accountId,
        google_subject_hash: subjectHash,
        nickname: `Owner ${letter}`,
        nickname_key: `owner ${letter.toLowerCase()}`,
        profile_complete: 1,
        status: 'disabled',
        created_at: 1,
        updated_at: 1,
      });
      db.accountBySubject.set(subjectHash, accountId);
      db.accountDeletions.set(accountId, index + 1);
      db.proRoomLinks.set(`${accountId}:${roomCode}:${roomGeneration}`, {
        account_id: accountId,
        room_code: roomCode,
        room_generation: roomGeneration,
        first_linked_at: 1,
        last_seen_at: 1,
      });
      return { accountId, roomCode, roomGeneration };
    });
    const allowed = new Set([jobs[2]!.accountId]);
    const purge = vi.fn(
      async ({ accountId }: { accountId: string; roomCode: string; roomGeneration: number }) =>
        allowed.has(accountId),
    );

    await expect(
      cleanupPendingAccountDeletions(env, { purgeProRoomAccountAuthority: purge }),
    ).resolves.toMatchObject({
      processedAccounts: 2,
      purgedEdges: 0,
      failedEdges: 2,
      completedAccounts: 0,
      pendingAccounts: 2,
    });
    expect(purge.mock.calls.map(([input]) => input)).toEqual([jobs[0], jobs[1]]);
    expect(db.accountDeletions.get(jobs[0]!.accountId)).toBe(now);
    expect(db.accountDeletions.get(jobs[1]!.accountId)).toBe(now);
    expect(db.accountDeletions.get(jobs[2]!.accountId)).toBe(3);

    purge.mockClear();
    await expect(
      cleanupPendingAccountDeletions(env, { purgeProRoomAccountAuthority: purge }),
    ).resolves.toMatchObject({
      processedAccounts: 1,
      purgedEdges: 1,
      failedEdges: 0,
      completedAccounts: 1,
      pendingAccounts: 0,
    });
    expect(purge).toHaveBeenCalledWith(jobs[2]);
    expect(db.accounts.has(jobs[2]!.accountId)).toBe(false);
    expect(db.accountDeletions.has(jobs[2]!.accountId)).toBe(false);

    purge.mockClear();
    await expect(
      cleanupPendingAccountDeletions(env, { purgeProRoomAccountAuthority: purge }),
    ).resolves.toMatchObject({ processedAccounts: 0, completedAccounts: 0 });
    expect(purge).not.toHaveBeenCalled();

    allowed.add(jobs[0]!.accountId);
    allowed.add(jobs[1]!.accountId);
    vi.setSystemTime(now + 10 * 60 * 1000);
    await expect(
      cleanupPendingAccountDeletions(env, { purgeProRoomAccountAuthority: purge }),
    ).resolves.toMatchObject({
      processedAccounts: 2,
      purgedEdges: 2,
      failedEdges: 0,
      completedAccounts: 2,
      pendingAccounts: 0,
    });
    expect(db.accountDeletions.size).toBe(0);
  });

  it('preserves a concurrently replaced deletion fence and rotates a malformed legacy job', async () => {
    vi.useFakeTimers();
    const now = 1_900_000_000_000;
    vi.setSystemTime(now);
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const accountId = `acct_${'D'.repeat(22)}`;
    db.accounts.set(accountId, {
      account_id: accountId,
      google_subject_hash: 'D'.repeat(43),
      nickname: 'Owner D',
      nickname_key: 'owner d',
      profile_complete: 1,
      status: 'disabled',
      created_at: 1,
      updated_at: 1,
    });
    db.accountDeletions.set(accountId, now);
    db.proRoomLinks.set(`${accountId}:000104:4`, {
      account_id: accountId,
      room_code: '000104',
      room_generation: 4,
      first_linked_at: 1,
      last_seen_at: 1,
    });
    const concurrentFenceAt = now + 1;
    const purge = vi.fn(async () => {
      db.accountDeletions.set(accountId, concurrentFenceAt);
      return false;
    });

    await expect(
      cleanupPendingAccountDeletions(env, { purgeProRoomAccountAuthority: purge }, { accountId }),
    ).resolves.toMatchObject({ processedAccounts: 1, failedEdges: 1, pendingAccounts: 1 });
    expect(db.accountDeletions.get(accountId)).toBe(concurrentFenceAt);

    const malformedAccountId = `acct_${'!'.repeat(22)}`;
    db.accounts.set(malformedAccountId, {
      account_id: malformedAccountId,
      google_subject_hash: '!'.repeat(43),
      nickname: 'Legacy owner',
      nickname_key: 'legacy owner',
      profile_complete: 1,
      status: 'disabled',
      created_at: 1,
      updated_at: 1,
    });
    db.accountDeletions.set(malformedAccountId, 2);
    purge.mockClear();
    await expect(
      cleanupPendingAccountDeletions(env, { purgeProRoomAccountAuthority: purge }),
    ).resolves.toMatchObject({ processedAccounts: 0, completedAccounts: 0, pendingAccounts: 1 });
    expect(purge).not.toHaveBeenCalled();
    expect(db.accountDeletions.get(malformedAccountId)).toBe(now);
    expect(db.accountDeletions.get(accountId)).toBe(concurrentFenceAt);
  });

  it('blocks new PRO authority edges for the full lifetime of a deletion fence', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;

    // A stale fence may be taken over by a later deletion attempt, but it must
    // never let an ordinary room-link request reopen the deletion boundary.
    db.accountDeletions.set(accountId, 1);
    await expect(recordAccountProRoomLink(env, accountId, '000001', Date.now(), 0)).resolves.toBe(
      false,
    );
    expect(db.proRoomLinks.size).toBe(0);
  });

  it('records a reusable PRO room incarnation as a generation-scoped reverse edge', async () => {
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => {
            statements.push({ sql: normalizeSql(sql), values });
            return { success: true, meta: { changes: 1 } };
          },
        }),
      }),
    };
    const accountId = 'acct_0123456789abcdefghijkl';

    await expect(
      recordAccountProRoomLink(
        { MUSIXQUARE_AUTH_DB: db },
        accountId,
        '000001',
        1_784_524_800_000,
        7,
      ),
    ).resolves.toBe(true);

    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toContain('insert into mxqr_account_pro_room_generations');
    expect(statements[0]?.sql).toContain('on conflict(account_id, room_code, room_generation)');
    expect(statements[0]?.values).toEqual([accountId, '000001', 7, 1_784_524_800_000, 1_000]);
  });

  it('retires only the fully decommissioned PRO room generation', async () => {
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => {
            statements.push({ sql: normalizeSql(sql), values });
            return { success: true, meta: { changes: 3 } };
          },
        }),
      }),
    };

    await expect(
      retireAccountProRoomLinks({ MUSIXQUARE_AUTH_DB: db }, '000123', 7),
    ).resolves.toEqual({ configured: true, retired: true });

    expect(statements).toEqual([
      {
        sql: expect.stringContaining(
          'delete from mxqr_account_pro_room_generations where (room_code = ?1 and room_generation = ?2)',
        ),
        values: ['000123', 7],
      },
    ]);
  });

  it('keeps a large deletion disabled and resumes a failed exact edge idempotently', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    const roomCodes = Array.from({ length: 33 }, (_, index) => String(index).padStart(6, '0'));
    for (const roomCode of roomCodes) {
      db.proRoomLinks.set(`${accountId}:${roomCode}`, {
        account_id: accountId,
        room_code: roomCode,
        first_linked_at: 1,
        last_seen_at: 1,
      });
    }
    vi.unstubAllGlobals();

    const failedRoom = roomCodes[7]!;
    const attemptedRooms: string[] = [];
    const accepted = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
      undefined,
      {
        purgeProRoomAccountAuthority: async ({ roomCode }: { roomCode: string }) => {
          attemptedRooms.push(roomCode);
          return roomCode !== failedRoom;
        },
      },
    );
    expect(accepted?.status).toBe(202);
    await expect(accepted!.json()).resolves.toEqual({ ok: true, pending: true });
    expect(attemptedRooms).toEqual(roomCodes);
    expect(db.accounts.get(accountId)?.status).toBe('disabled');
    expect([...db.proRoomLinks.values()].map((row) => row.room_code)).toEqual([failedRoom]);

    await expect(
      cleanupPendingAccountDeletions(
        env,
        {
          purgeProRoomAccountAuthority: async () => true,
        },
        { accountId },
      ),
    ).resolves.toMatchObject({
      purgedEdges: 1,
      failedEdges: 0,
      completedAccounts: 1,
      pendingAccounts: 0,
    });
    expect(db.accounts.has(accountId)).toBe(false);
  });

  it('bounds PRO reverse edges at 1000 while allowing existing touches and deletion cleanup', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    const roomCodes = Array.from({ length: 1_000 }, (_, index) => String(index).padStart(6, '0'));
    for (const roomCode of roomCodes) {
      db.proRoomLinks.set(`${accountId}:${roomCode}`, {
        account_id: accountId,
        room_code: roomCode,
        first_linked_at: 1,
        last_seen_at: 1,
      });
    }

    await expect(recordAccountProRoomLink(env, accountId, '001000', 10, 0)).resolves.toBe(false);
    expect(db.proRoomLinks.size).toBe(1_000);

    await expect(recordAccountProRoomLink(env, accountId, '000123', 20, 0)).resolves.toBe(true);
    expect(db.proRoomLinks.get(`${accountId}:000123`)).toMatchObject({
      first_linked_at: 1,
      last_seen_at: 20,
    });
    expect(db.proRoomLinks.size).toBe(1_000);

    vi.unstubAllGlobals();
    const purged: string[] = [];
    const deletionAccepted = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
      undefined,
      {
        purgeProRoomAccountAuthority: async ({ roomCode }: { roomCode: string }) => {
          purged.push(roomCode);
          return true;
        },
      },
    );

    expect(deletionAccepted?.status).toBe(200);
    await expect(deletionAccepted!.json()).resolves.toEqual({ ok: true });
    expect(purged).toEqual(roomCodes);
    expect(db.accounts.has(accountId)).toBe(false);
    expect(db.sessions.size).toBe(0);
    expect(db.accountDeletions.has(accountId)).toBe(false);
    expect(db.proRoomLinks.size).toBe(0);
  });

  it('leaves an account alone that another request is deleting or has disabled', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    vi.unstubAllGlobals();
    const [accountId] = db.accounts.keys();
    db.proRoomLinks.set(`${accountId}:000001`, {
      account_id: accountId,
      room_code: '000001',
      first_linked_at: 1,
      last_seen_at: 1,
    });
    const purgeProRoomAccountAuthority = vi.fn(async () => true);
    const orphanAccountProGrants = vi.fn(async () => true);
    const deferAccountDeletion = vi.fn();
    const remove = async () => {
      const response = await handleAccountAuthRequest(
        new Request('https://musixquare.com/api/auth/account', {
          method: 'DELETE',
          headers: mutationHeaders(login.sessionCookie!),
          body: JSON.stringify({ confirm: true }),
        }),
        env,
        undefined,
        { purgeProRoomAccountAuthority, orphanAccountProGrants, deferAccountDeletion },
      );
      return [response?.status, await response?.json()];
    };

    const startedAt = Date.now();
    db.accountDeletions.set(accountId, startedAt);
    expect(await remove()).toEqual([409, { error: 'ACCOUNT_DELETE_IN_PROGRESS' }]);
    expect(db.accountDeletions.get(accountId)).toBe(startedAt);
    expect(db.accounts.get(accountId)?.status).toBe('active');
    expect(db.sessions.size).toBe(1);

    // The account is disabled between the login check and the deletion itself.
    db.accountDeletions.clear();
    const readAll = db.all.bind(db);
    vi.spyOn(db, 'all').mockImplementation(async (sql, values) => {
      const rows = await readAll(sql, values);
      if (sql.includes('mxqr_account_pro_room_generations')) {
        db.accounts.get(accountId)!.status = 'disabled';
      }
      return rows;
    });
    expect(await remove()).toEqual([202, { ok: true, pending: true }]);
    expect(deferAccountDeletion).toHaveBeenCalledExactlyOnceWith(accountId);
    expect(db.accountDeletions.has(accountId)).toBe(true);
    expect(purgeProRoomAccountAuthority).not.toHaveBeenCalled();
    expect(orphanAccountProGrants).not.toHaveBeenCalled();
    expect(db.accounts.size).toBe(1);
  });

  it('does not let an older failed deletion remove a newer takeover fence', async () => {
    const db = new FakeAuthDb();
    const env = authEnv(db);
    const login = await completeLogin(env);
    const accountId = [...db.accounts.keys()][0]!;
    db.proRoomLinks.set(`${accountId}:000001`, {
      account_id: accountId,
      room_code: '000001',
      first_linked_at: 1,
      last_seen_at: 1,
    });
    vi.unstubAllGlobals();

    let takeoverFence = 0;
    const response = await handleAccountAuthRequest(
      new Request('https://musixquare.com/api/auth/account', {
        method: 'DELETE',
        headers: mutationHeaders(login.sessionCookie!),
        body: JSON.stringify({ confirm: true }),
      }),
      env,
      undefined,
      {
        purgeProRoomAccountAuthority: async () => {
          takeoverFence = (db.accountDeletions.get(accountId) || 0) + 1;
          db.accountDeletions.set(accountId, takeoverFence);
          return false;
        },
      },
    );

    expect(response?.status).toBe(202);
    expect(db.accountDeletions.get(accountId)).toBe(takeoverFence);
    expect(db.accounts.get(accountId)?.status).toBe('disabled');
  });

  it('expires sessions and OAuth states in scheduled cleanup', async () => {
    const db = new FakeAuthDb();
    db.sessions.set('expired-session', {
      session_hash: 'expired-session',
      account_id: 'acct_0000000000000000000000',
      created_at: 1,
      last_seen_at: 1,
      expires_at: 10,
    });
    db.sessions.set('current-session', {
      session_hash: 'current-session',
      account_id: 'acct_0000000000000000000000',
      created_at: 1,
      last_seen_at: 1,
      expires_at: 100,
    });
    db.flows.set('expired-flow', { state_hash: 'expired-flow', created_at: 1, expires_at: 10 });
    db.flows.set('current-flow', { state_hash: 'current-flow', created_at: 1, expires_at: 100 });
    db.deletedSessions.set('expired-deleted-session', {
      session_hash: 'expired-deleted-session',
      account_id: 'acct_0000000000000000000000',
      deleted_at: 1,
      expires_at: 10,
    });
    db.deletedSessions.set('current-deleted-session', {
      session_hash: 'current-deleted-session',
      account_id: 'acct_0000000000000000000000',
      deleted_at: 1,
      expires_at: 100,
    });
    // Cleanup intentionally needs only D1. It must continue after OAuth
    // credentials are removed during a rollback.
    await expect(cleanupExpiredAccountSessions({ MUSIXQUARE_AUTH_DB: db }, 50)).resolves.toEqual({
      configured: true,
      deleted: true,
    });
    expect([...db.sessions.keys()]).toEqual(['current-session']);
    expect([...db.flows.keys()]).toEqual(['current-flow']);
    expect([...db.deletedSessions.keys()]).toEqual(['current-deleted-session']);
  });
});

describe('account endpoint abuse bounds', () => {
  beforeEach(() => {
    // These assertions exercise fixed-window buckets. Freeze the wall clock so
    // a CPU-contended full-suite run cannot cross a minute boundary midway
    // through the sequential venue burst and make the limit appear to reset.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-22T00:00:00.000Z'));
  });

  it('allows a 100-device OAuth venue burst before bounding repeated starts', async () => {
    const cache = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn(async (request: Request) => cache.get(request.url)?.clone() || undefined),
        put: vi.fn(async (request: Request, response: Response) => {
          cache.set(request.url, response.clone());
        }),
      },
    });
    const env = authEnv();
    for (let index = 0; index < 120; index += 1) {
      const response = await appWorker.fetch(
        new Request('https://musixquare.com/api/auth/google/start', {
          headers: { 'CF-Connecting-IP': '203.0.113.7' },
        }),
        env,
        createAppExecutionContextFixture(),
      );
      expect(response.status).toBe(302);
    }
    const limited = await appWorker.fetch(
      new Request('https://musixquare.com/api/auth/google/start', {
        headers: { 'CF-Connecting-IP': '203.0.113.7' },
      }),
      env,
      createAppExecutionContextFixture(),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('600');
    expect(limited.headers.get('X-Content-Type-Options')).toBe('nosniff');
    await expectSignInProblemPage(limited, 'error');
  });

  it('gives the OAuth callback the same 100-device venue burst budget', async () => {
    const cache = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn(async (request: Request) => cache.get(request.url)?.clone() || undefined),
        put: vi.fn(async (request: Request, response: Response) => {
          cache.set(request.url, response.clone());
        }),
      },
    });
    const env = authEnv();
    const request = () =>
      new Request('https://musixquare.com/api/auth/google/callback?error=access_denied', {
        headers: { 'CF-Connecting-IP': '203.0.113.8' },
      });

    for (let index = 0; index < 120; index += 1) {
      const response = await appWorker.fetch(request(), env, createAppExecutionContextFixture());
      expect(response.status, `callback ${index + 1}`).toBe(400);
    }
    const limited = await appWorker.fetch(request(), env, createAppExecutionContextFixture());
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('600');
  });

  it('isolates aggregate stats reporting from account profile mutations', async () => {
    const cache = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn(async (request: Request) => cache.get(request.url)?.clone() || undefined),
        put: vi.fn(async (request: Request, response: Response) => {
          cache.set(request.url, response.clone());
        }),
      },
    });
    const env = authEnv();
    const ip = '203.0.113.77';
    const statsRequest = () =>
      new Request('https://musixquare.com/api/auth/stats', {
        headers: { 'CF-Connecting-IP': ip, 'X-MXQR-Account-Stats-Scope': 'S'.repeat(43) },
      });

    for (let index = 0; index < 300; index += 1) {
      const response = await appWorker.fetch(
        statsRequest(),
        env,
        createAppExecutionContextFixture(),
      );
      expect(response.status, `stats read ${index + 1}`).toBe(401);
    }
    const limited = await appWorker.fetch(statsRequest(), env, createAppExecutionContextFixture());
    expect(limited.status).toBe(429);

    const profile = await appWorker.fetch(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'CF-Connecting-IP': ip,
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'X-MXQR-Account-CSRF': '1',
        },
        body: JSON.stringify({ nickname: 'Minsu' }),
      }),
      env,
      createAppExecutionContextFixture(),
    );
    expect(profile.status).toBe(401);
  });

  it('gives room assertion renewal its own 100-device venue rate bucket', async () => {
    const cache = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn(async (request: Request) => cache.get(request.url)?.clone() || undefined),
        put: vi.fn(async (request: Request, response: Response) => {
          cache.set(request.url, response.clone());
        }),
      },
    });
    const env = authEnv();
    const request = () =>
      new Request('https://musixquare.com/api/auth/room-assertion', {
        method: 'POST',
        headers: {
          'CF-Connecting-IP': '203.0.113.100',
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'X-MXQR-Account-CSRF': '1',
        },
        body: JSON.stringify({ roomCode: '123456', peerId: 'venue-peer', role: 'guest' }),
      });

    for (let index = 0; index < 600; index += 1) {
      const response = await appWorker.fetch(request(), env, createAppExecutionContextFixture());
      expect(response.status, `renewal ${index + 1}`).not.toBe(429);
    }
    const limited = await appWorker.fetch(request(), env, createAppExecutionContextFixture());
    expect(limited.status).toBe(429);

    // The high-frequency lease bucket must not consume the lower-frequency
    // profile/logout mutation budget for that same venue IP.
    const mutation = await appWorker.fetch(
      new Request('https://musixquare.com/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'CF-Connecting-IP': '203.0.113.100',
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'X-MXQR-Account-CSRF': '1',
        },
        body: JSON.stringify({ nickname: 'Minsu' }),
      }),
      env,
      createAppExecutionContextFixture(),
    );
    expect(mutation.status).toBe(401);
  });
});
