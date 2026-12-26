import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROOM_VISIT_KEY } from '../../core/navigation-contract.ts';

/** What the tab keeps from one document to the next. */
let kept: Map<string, string>;

/** The module as the next document of the tab loads it. */
async function reload() {
  vi.resetModules();
  return import('../room-visit.ts');
}

describe('room visit key', () => {
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('sessionStorage', {
      getItem: (name: string) => kept.get(name) ?? null,
      setItem: (name: string, value: string) => kept.set(name, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stays the same for one room, also after a reload', async () => {
    const page = await reload();
    const key = page.getRoomVisitKey('123456');
    expect(page.isRoomVisitKey(key)).toBe(true);
    expect(page.getRoomVisitKey('123456')).toBe(key);

    expect((await reload()).getRoomVisitKey('123456')).toBe(key);
  });

  it('is new for another room, so that two hosts cannot compare it', async () => {
    const page = await reload();
    const key = page.getRoomVisitKey('123456');
    const other = page.getRoomVisitKey('654321');

    expect(other).not.toBe(key);
    expect(kept.get(ROOM_VISIT_KEY)).toBe(`654321:${other}`);
    expect(page.getRoomVisitKey('123456')).not.toBe(key);
  });

  it.each(['', '123456', '123456:short', `654321:${'a'.repeat(32)}`])(
    'makes a new key when the kept one is not for this room: %j',
    async (old) => {
      kept.set(ROOM_VISIT_KEY, old);
      const page = await reload();
      const key = page.getRoomVisitKey('123456');

      expect(page.isRoomVisitKey(key)).toBe(true);
      expect(kept.get(ROOM_VISIT_KEY)).toBe(`123456:${key}`);
    },
  );

  it('keeps the key in memory when the browser refuses the storage', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('refused');
      },
      setItem: () => {
        throw new Error('refused');
      },
    });
    const page = await reload();
    const key = page.getRoomVisitKey('123456');

    expect(page.isRoomVisitKey(key)).toBe(true);
    expect(page.getRoomVisitKey('123456')).toBe(key);
  });

  it('gives no key without secure randomness', async () => {
    vi.stubGlobal('crypto', {});

    expect((await reload()).getRoomVisitKey('123456')).toBeUndefined();
  });
});
