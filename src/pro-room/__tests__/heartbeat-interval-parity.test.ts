/**
 * Source parity for the PRO presence heartbeat. HEARTBEAT_INTERVAL_MS is
 * private to src/pro-room/runtime.ts, its RO-29 timing home. The room's Worker
 * counts with the same interval to store a presence before it lapses, and the
 * heartbeat benchmark spaces its requests by it. This row fails when one value
 * moves alone.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readInterval(path: string, name: string): number {
  const source = readFileSync(resolve(path), 'utf8');
  const values = [...source.matchAll(new RegExp(`^const ${name} = ([\\d_]+);$`, 'gmu'))];
  expect(values, `${name} in ${path}`).toHaveLength(1);
  return Number(values[0]![1]!.replaceAll('_', ''));
}

describe('PRO presence heartbeat interval copies', () => {
  it.each([
    ['cloudflare/pro-room-worker.ts', 'PRESENCE_HEARTBEAT_EXPECTED_INTERVAL_MS'],
    ['scripts/benchmark-pro-room-heartbeats.mts', 'HEARTBEAT_INTERVAL_MS'],
  ])('%s expects the interval the App keeps', (path, name) => {
    expect(readInterval(path, name)).toBe(
      readInterval('src/pro-room/runtime.ts', 'HEARTBEAT_INTERVAL_MS'),
    );
  });
});
