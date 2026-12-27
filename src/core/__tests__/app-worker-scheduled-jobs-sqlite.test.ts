import { describe, expect, it, vi } from 'vitest';
import appWorker from '../../../cloudflare/app-worker.ts';
import {
  issueClaim,
  OLD_OWNER,
  requestTransfer,
  ROOM_CODE,
  ROOM_GENERATION,
  sagaWrite,
  START,
  TARGET,
  type TransferFixture,
  transferFixture,
  useSagaClock,
} from './helpers/owner-transfer-saga-fixture.ts';
import { nodeSqlite } from './helpers/worker-test-bindings.ts';
import { createAtomicRateControlBinding } from './service-control-rate-limit-fixture.ts';

/**
 * The clean-up jobs that only a cron starts, through the App Worker's real
 * `scheduled` entry over the tracked schemas. Each job has tests of its own;
 * here a job that is no longer started leaves its work behind. The last test is
 * the clean-up that the deletion of a room does itself.
 */

const MINUTE_CRON = '* * * * *';
const SIX_HOUR_CRON = '0 */6 * * *';
/** Deleted long ago: too old for the minute cron, which looks back 15 minutes. */
const DELETED_ROOM = { roomCode: '000421', completedAt: START - 60 * 60 * 1000 };
const GRANT_ROOM = '000422';
const GRANT_ACCOUNT = 'acct_DeletedGrantOwner00001';

async function runCron(test: TransferFixture, cron: string) {
  const pending: Promise<unknown>[] = [];
  await appWorker.scheduled({ cron, scheduledTime: Date.now() }, test.appEnv, {
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  } as never);
  await Promise.all(pending);
  await test.settle();
}

/** Work for every job, left as an interrupted request or an earlier day would leave it. */
async function leaveWork(test: TransferFixture) {
  // The blog feeds of the six-hour cron.
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 503 }));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const claim = await issueClaim(test);
  test.failOnce(sagaWrite('committed'));
  expect((await requestTransfer(test, claim)).status).toBe(503);

  const { roomCode, completedAt } = DELETED_ROOM;
  test.auth.database.exec(`
    UPDATE mxqr_account_sessions SET expires_at = ${START} WHERE account_id = '${OLD_OWNER}';
    INSERT INTO mxqr_account_pro_room_generations
      (account_id, room_code, room_generation, first_linked_at, last_seen_at)
    VALUES ('${OLD_OWNER}', '${roomCode}', 0, 1, 1);
  `);
  test.admin.database.exec(`
    INSERT INTO mxqr_pro_room_generation_allocations (room_code, room_generation, allocated_at)
    VALUES ('${roomCode}', 0, 1);
    INSERT INTO mxqr_pro_room_generation_history
      (room_code, room_generation, status, decommissioned_at, request_id)
    VALUES ('${roomCode}', 0, 'decommissioned', ${completedAt}, NULL);
    INSERT INTO mxqr_pro_room_registry
      (room_code, label, status, suspension_reason, activation_state, room_generation,
       created_at, updated_at)
    VALUES ('${GRANT_ROOM}', 'Grant room', 'registered', NULL, 'unactivated', 0, 1, 1);
    INSERT INTO mxqr_pro_grants
      (grant_id, product_code, plan_code, account_id, source_type, source_ref, status,
       valid_from, valid_until, created_at, updated_at)
    VALUES ('grant_${'S'.repeat(22)}', 'pro_room', 'pro_room_perpetual', '${GRANT_ACCOUNT}',
            'manual', 'scheduled-jobs', 'pending_activation', 1, NULL, 1, 1);
    INSERT INTO mxqr_pro_grant_allocations
      (allocation_id, grant_id, room_code, room_generation, status, created_at, updated_at)
    VALUES ('allocation_${'S'.repeat(22)}', 'grant_${'S'.repeat(22)}', '${GRANT_ROOM}', 0,
            'reserved', 1, 1);
  `);
  vi.setSystemTime(START + 60_000);
}

function left(test: TransferFixture) {
  return {
    transfer: test.saga(),
    grant: test.admin.rows('SELECT status FROM mxqr_pro_grants')[0]?.status,
    signedIn: test.auth
      .rows('SELECT account_id FROM mxqr_account_sessions ORDER BY account_id')
      .map((row) => row.account_id),
    deletedRoomLinks: test.auth.rows(
      'SELECT account_id FROM mxqr_account_pro_room_generations WHERE room_code = ?',
      DELETED_ROOM.roomCode,
    ).length,
  };
}

const WORK_LEFT = {
  transfer: 'prepared',
  grant: 'pending_activation',
  signedIn: [TARGET, OLD_OWNER],
  deletedRoomLinks: 1,
};

(nodeSqlite ? describe : describe.skip)('App Worker clean-up jobs on their cron', () => {
  useSagaClock();

  it('finishes owner transfers and PRO grants every minute', async () => {
    const test = await transferFixture();
    await leaveWork(test);
    expect(left(test)).toEqual(WORK_LEFT);

    await runCron(test, MINUTE_CRON);
    expect(left(test)).toEqual({ ...WORK_LEFT, transfer: 'complete', grant: 'orphaned' });
  });

  it('removes expired sign-ins and the links of deleted rooms every six hours', async () => {
    const test = await transferFixture();
    await leaveWork(test);

    await runCron(test, SIX_HOUR_CRON);
    expect(left(test)).toEqual({ ...WORK_LEFT, signedIn: [TARGET], deletedRoomLinks: 0 });
  });
});

(nodeSqlite ? describe : describe.skip)('App Worker room deletion', () => {
  useSagaClock();

  it('does not call a room deleted while its owner still holds the right to it', async () => {
    const test = await transferFixture();
    Object.assign(test.appEnv, {
      MXQR_ADMIN_PASSWORD: 'admin-password-strong',
      MXQR_ADMIN_SESSION_SECRET: 'test-admin-session-secret-at-least-32',
      MUSIXQUARE_SERVICE_CONTROL: createAtomicRateControlBinding().binding,
    });
    test.stubAdminRoom(ROOM_CODE, async () =>
      Response.json({
        ok: true,
        roomCode: ROOM_CODE,
        roomGeneration: ROOM_GENERATION,
        status: 'decommissioned',
        purgeAfterMs: START,
        completedAtMs: START,
      }),
    );
    const send = (method: string, path: string, body: Record<string, unknown>, cookie = '') =>
      appWorker.fetch(
        new Request(`https://musixquare.com/api/admin/${path}`, {
          method,
          headers: {
            Origin: 'https://musixquare.com',
            'Content-Type': 'application/json',
            'X-MXQR-Admin-CSRF': '1',
            'CF-Connecting-IP': '192.0.2.11',
            Cookie: cookie,
          },
          body: JSON.stringify(body),
        }),
        test.appEnv as never,
      );
    const login = await send('POST', 'login', { password: 'admin-password-strong' });
    expect(login.status).toBe(200);
    const deleteRoom = () =>
      send(
        'DELETE',
        `pro-rooms/${ROOM_CODE}`,
        {
          confirmRoomCode: ROOM_CODE,
          roomGeneration: ROOM_GENERATION,
          requestId: '018f977e-5df5-4c8f-bb80-55d847ddec9f',
        },
        (login.headers.get('set-cookie') ?? '').split(';')[0],
      );
    const before = test.entitlements();
    expect(before.old).toBe('active');
    test.failOnce((event) => event.db === 'admin' && /SET status = 'revoked'/.test(event.sql));

    const failed = await deleteRoom();
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' });
    expect(test.entitlements()).toEqual(before);
    expect(test.links()).toEqual(['old']);

    const repeated = await deleteRoom();
    expect(repeated.status).toBe(200);
    expect(test.entitlements()).toEqual({ old: 'revoked' });
    expect(test.links()).toEqual([]);
  });
});
