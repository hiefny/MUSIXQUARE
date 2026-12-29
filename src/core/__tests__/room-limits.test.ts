import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOM_FILE_MAX_BYTES, ROOM_PLAYLIST_COUNT } from '../../../cloudflare/room-limits.ts';
import { MAX_DIRECT_LOCAL_FILE_GUESTS } from '../../share/file-delivery-policy.ts';
import { WARN_WHEN_CONNECTED_LOCAL_GUESTS_AT_LEAST } from '../constants.ts';

const read = (path: string) => readFileSync(path, 'utf8');

describe('limits written where the shared file cannot be imported', () => {
  const openapi = read('public/developers/openapi.yaml');

  it('publishes the same file size', () => {
    expect(ROOM_FILE_MAX_BYTES).toBe(209_715_200);
    const published = [
      ...openapi.matchAll(/byteLength: \{ type: integer, minimum: 1, maximum: (\d+) \}/g),
    ];
    expect(published.map((match) => Number(match[1]))).toEqual(
      Array.from({ length: 4 }, () => ROOM_FILE_MAX_BYTES),
    );
  });

  it('publishes the same number of playlists', () => {
    expect(ROOM_PLAYLIST_COUNT).toBe(3);
    expect(/PlaylistNumber:\n(?: {6}.*\n)*? {6}maximum: (\d+)\n/.exec(openapi)?.[1]).toBe(
      String(ROOM_PLAYLIST_COUNT),
    );
    expect(
      / {10}minItems: (\d+)\n {10}maxItems: (\d+)\n {10}description: Playlists/
        .exec(openapi)
        ?.slice(1),
    ).toEqual([String(ROOM_PLAYLIST_COUNT), String(ROOM_PLAYLIST_COUNT)]);
    // The address of one playlist's queue takes the same numbers.
    expect(read('cloudflare/developer-api-worker.ts')).toContain(
      `/^\\/playlists\\/([1-${ROOM_PLAYLIST_COUNT}])\\/queue$/`,
    );
  });

  it('warns about a large room from the first guest that no direct slot is left for', () => {
    expect(WARN_WHEN_CONNECTED_LOCAL_GUESTS_AT_LEAST).toBe(MAX_DIRECT_LOCAL_FILE_GUESTS + 1);
  });
});
