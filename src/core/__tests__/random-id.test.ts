import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRandomUuid } from '../random-id.ts';

describe('createRandomUuid', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('makes the same kind of number with and without crypto.randomUUID', () => {
    const shape = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(createRandomUuid()).toMatch(shape);

    const native = globalThis.crypto;
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => native.getRandomValues(bytes),
    });
    const first = createRandomUuid();
    expect(first).toMatch(shape);
    expect(createRandomUuid()).not.toBe(first);
  });

  it('fails instead of guessing when there is no secure source', () => {
    vi.stubGlobal('crypto', {});
    expect(() => createRandomUuid()).toThrow('SECURE_RANDOM_UNAVAILABLE');
    expect(() => createRandomUuid('EXAMPLE_UNAVAILABLE')).toThrow('EXAMPLE_UNAVAILABLE');
  });
});
