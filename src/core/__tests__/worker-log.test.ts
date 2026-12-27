import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  d1ErrorClass,
  googleApiErrorReason,
  logErrorClass,
  resetWorkerLogForTests,
  warnOncePerMinute,
} from '../../../cloudflare/worker-log.ts';

const PRIVATE = 'acct_private000000000000001';

function named(name: string, message: string) {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe('Worker log error classes', () => {
  it.each([
    [new Error(`D1_ERROR: Network connection lost. ${PRIVATE}`), 'd1_network'],
    [new Error(`D1_ERROR: D1 DB is overloaded. ${PRIVATE}`), 'd1_overloaded'],
    [new Error('D1_ERROR: no such table: mxqr_accounts: SQLITE_ERROR'), 'd1_schema'],
    [new Error(`D1_ERROR: UNIQUE constraint failed: ${PRIVATE}`), 'd1_constraint'],
    [new Error('D1_ERROR: D1 DB storage operation exceeded timeout'), 'd1_timeout'],
    [new Error(`D1_ERROR: Exceeded maximum DB size. ${PRIVATE}`), 'd1_other'],
    [new Error('Network connection lost.'), 'network_lost'],
    [new Error('Durable Object is overloaded. Too many requests queued.'), 'overloaded'],
    [new Error('The awaited promise can never settle.'), 'cross_request'],
    [new Error('PRO_ACCOUNT_LINK_CHANGED'), 'PRO_ACCOUNT_LINK_CHANGED'],
    [new Error('SORO_RSS_HTTP_503'), 'SORO_RSS_HTTP_503'],
    [new Error(`put: internal error for ${PRIVATE} (10001)`), 'r2_10001'],
    [new Error('KV PUT failed: 429 Too Many Requests'), 'kv_429'],
    [new SyntaxError(`Unexpected token in "${PRIVATE}"`), 'SyntaxError'],
    [named('TimeoutError', PRIVATE), 'TimeoutError'],
    [named(`Name with ${PRIVATE}`, PRIVATE), 'other'],
    [PRIVATE, 'other'],
    [undefined, 'other'],
  ])('reduces %s to a fixed class', (error, expected) => {
    expect(logErrorClass(error)).toBe(expected);
  });

  it('keeps the classes of the admin registry check', () => {
    expect(d1ErrorClass(new Error('D1_ERROR: no such table: mxqr_accounts'))).toBe('d1_other');
    expect(d1ErrorClass(new TypeError('Missing method'))).toBe('other');
  });

  it.each([
    [
      { error: { errors: [{ reason: 'quotaExceeded' }], status: 'PERMISSION_DENIED' } },
      'quotaExceeded',
    ],
    [
      {
        error: {
          status: 'INVALID_ARGUMENT',
          errors: [{ reason: 'badRequest' }],
          details: [{ '@type': 'help' }, { reason: 'API_KEY_INVALID' }],
        },
      },
      'API_KEY_INVALID',
    ],
    [{ error: { errors: [{ reason: 'forbidden' }] } }, 'forbidden'],
    [{ error: { status: 'RESOURCE_EXHAUSTED', message: PRIVATE } }, 'RESOURCE_EXHAUSTED'],
    [{ error: { status: PRIVATE, errors: [{ reason: PRIVATE }], details: PRIVATE } }, 'unknown'],
    [{ error: PRIVATE }, 'unknown'],
    [null, 'unknown'],
  ])('reads only a known reason from the Google error %j', (payload, expected) => {
    expect(googleApiErrorReason(payload)).toBe(expected);
  });

  describe('repeated warnings', () => {
    afterEach(() => {
      resetWorkerLogForTests();
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('logs the same line once a minute and another reason at once', () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_900_000_000_000);
      resetWorkerLogForTests();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      warnOncePerMinute('[Service] failed', { status: 503 });
      vi.setSystemTime(1_900_000_059_999);
      warnOncePerMinute('[Service] failed', { status: 503 });
      expect(warn).toHaveBeenCalledTimes(1);
      warnOncePerMinute('[Service] failed', { status: 403 });
      expect(warn).toHaveBeenLastCalledWith('[Service] failed', { status: 403 });
      vi.setSystemTime(1_900_000_060_000);
      warnOncePerMinute('[Service] failed', { status: 503 });
      expect(warn).toHaveBeenCalledTimes(3);
    });
  });

  it('passes no raw error to a Worker log', () => {
    const raw: string[] = [];
    for (const file of readdirSync('cloudflare').filter((name) => name.endsWith('.ts'))) {
      const source = readFileSync(`cloudflare/${file}`, 'utf8');
      for (const [call] of source.matchAll(
        /(?:console\.(?:log|info|warn|error)|warnOncePerMinute)\([^;]*?\);/gu,
      )) {
        if (/\berror\.message\b|[{,]\s*error\s*[,})]/u.test(call)) {
          raw.push(`${file}: ${call}`);
        }
      }
    }
    expect(raw).toEqual([]);
  });
});
