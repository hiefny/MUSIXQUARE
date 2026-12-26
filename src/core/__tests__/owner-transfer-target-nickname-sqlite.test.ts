import { expect, it } from 'vitest';
import appWorker from '../../../cloudflare/app-worker.ts';
import {
  ROOM_CODE,
  ROOM_GENERATION,
  START,
  TARGET,
  transferFixture,
  useSagaClock,
} from './helpers/owner-transfer-saga-fixture.ts';
import { nodeSqlite } from './helpers/worker-test-bindings.ts';

/**
 * Which account the admin console's transfer link is issued for when the
 * target is given by nickname. A nickname key saved before the comparison left
 * out selectors keeps its earlier form until somebody saves a nickname, and
 * for good when another account already holds the current form.
 */

useSagaClock();
const LOOK_ALIKE = 'acct_LookAlikeBoundary00003';
const run = nodeSqlite === null ? it.skip : it;

type StoredNickname = [accountId: string, nickname: string, key: string, status?: string];

async function issueByNickname(stored: StoredNickname[], targetAccount: string) {
  const test = await transferFixture();
  for (const [accountId, nickname, key, status = 'active'] of stored) {
    test.auth.database
      .prepare(
        `INSERT INTO mxqr_accounts
           (account_id, google_subject_hash, nickname, nickname_key, profile_complete, status,
            created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?6)
         ON CONFLICT (account_id) DO UPDATE SET nickname = ?3, nickname_key = ?4`,
      )
      .run(accountId, accountId.slice(5).padEnd(43, 'h'), nickname, key, status, START);
  }
  const env = {
    ...test.appEnv,
    MXQR_ADMIN_PASSWORD: 'admin-password-strong',
    MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
  } as never;
  const post = (path: string, body: object, cookie = '') =>
    appWorker.fetch(
      new Request(`https://musixquare.com/api/admin/${path}`, {
        method: 'POST',
        headers: {
          Origin: 'https://musixquare.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.109',
          'X-MXQR-Admin-CSRF': '1',
          Cookie: cookie,
        },
        body: JSON.stringify(body),
      }),
      env,
    );
  const login = await post('login', { password: 'admin-password-strong' });
  expect(login.status).toBe(200);
  const response = await post(
    `pro-rooms/${ROOM_CODE}/owner-transfer-claim`,
    { roomGeneration: ROOM_GENERATION, targetAccount },
    (login.headers.get('Set-Cookie') || '').split(';')[0],
  );
  await test.settle();
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, target: body.targetAccountId, error: body.error };
}

const issuedFor = (target: string) => ({ status: 200, target, error: undefined });

run('finds a nickname whose key was saved with its selector', async () => {
  expect(await issueByNickname([[TARGET, '\u2615\uFE0F', '\u2615\uFE0F']], '\u2615\uFE0F')).toEqual(
    issuedFor(TARGET),
  );
});

run('takes the account with the exact name out of two that look the same', async () => {
  const lookAlikes: StoredNickname[] = [
    [LOOK_ALIKE, 'Mina', 'mina'],
    [TARGET, 'Mina\uFE0F', 'mina\uFE0F'],
  ];
  expect(await issueByNickname(lookAlikes, 'Mina\uFE0F')).toEqual(issuedFor(TARGET));
});

run('does not fall back to a look-alike when the named account is unavailable', async () => {
  const stored: StoredNickname[] = [
    [TARGET, 'Mina', 'mina'],
    [LOOK_ALIKE, 'Mina\uFE0F', 'mina\uFE0F', 'disabled'],
  ];
  expect(await issueByNickname(stored, 'Mina\uFE0F')).toEqual({
    status: 409,
    target: undefined,
    error: 'OWNER_TRANSFER_TARGET_UNAVAILABLE',
  });
});

run('still matches a nickname typed in another case', async () => {
  expect(await issueByNickname([[TARGET, 'Mina', 'mina']], 'MINA')).toEqual(issuedFor(TARGET));
});
