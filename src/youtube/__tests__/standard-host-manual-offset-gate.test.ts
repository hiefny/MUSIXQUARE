import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { YouTubePlayerInstance } from '../_state.ts';
import {
  afterStandardHostManualOffsetTransaction,
  cancelStandardHostManualOffsetTransaction,
  deferPastStandardHostManualOffset,
  prepareStandardHostManualOffsetRuntimeForTests,
  requestStandardHostManualOffsetTransaction,
  resetStandardHostManualOffsetTransaction,
} from '../standard-host-manual-offset-gate.ts';

const runtime = vi.hoisted(() => ({ begin: vi.fn() }));

vi.mock('../standard-host-manual-offset-runtime.ts', () => ({
  beginStandardHostManualOffsetTransaction: runtime.begin,
}));

beforeEach(() => {
  resetStandardHostManualOffsetTransaction();
  clearAllManagedTimers();
  resetState();
  bus.clear();
  runtime.begin.mockClear();
});

afterEach(() => {
  resetStandardHostManualOffsetTransaction();
  clearAllManagedTimers();
});

// 'invalidates a cold deferred command synchronously before its chunk
// resolves' runs in standard-host-manual-offset-gate-cold.test.ts: each row
// here loads the runtime chunk, and the gate keeps it loaded.
describe('Standard-host manual-offset eager gate', () => {
  it('releases deferred one-shot work only after a verified commit', async () => {
    const player = {} as YouTubePlayerInstance;
    const listener = vi.fn();

    requestStandardHostManualOffsetTransaction(player, 0.5);
    await prepareStandardHostManualOffsetRuntimeForTests();
    expect(afterStandardHostManualOffsetTransaction(listener)).toBe(true);

    const lease = runtime.begin.mock.calls.at(-1)?.[0] as {
      commit(action: () => void): boolean;
    };
    expect(lease.commit(() => undefined)).toBe(true);
    await Promise.resolve();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'runs kept playback commands in press order unless the video changed (%s)',
    async (videoChanged) => {
      const ran: string[] = [];
      expect(deferPastStandardHostManualOffset(() => ran.push('early'))).toBe(false);
      setState('youtube.currentSubIndex', 0);

      requestStandardHostManualOffsetTransaction({} as YouTubePlayerInstance, 0.5);
      await prepareStandardHostManualOffsetRuntimeForTests();
      expect(deferPastStandardHostManualOffset(() => ran.push('seek'))).toBe(true);
      expect(deferPastStandardHostManualOffset(() => ran.push('pause'))).toBe(true);
      if (videoChanged) setState('youtube.currentSubIndex', 1);

      const lease = runtime.begin.mock.calls.at(-1)?.[0] as {
        commit(action: () => void): boolean;
      };
      expect(lease.commit(() => undefined)).toBe(true);
      expect(ran).toEqual([]);
      await Promise.resolve();
      expect(ran).toEqual(videoChanged ? [] : ['seek', 'pause']);
    },
  );

  it('ends the edit for a Pause, after the commands kept before it but not an older Play', async () => {
    const ran: string[] = [];
    setState('sync.youtubeLocalOffset', 0.1);
    requestStandardHostManualOffsetTransaction({} as YouTubePlayerInstance, 0.5);
    await prepareStandardHostManualOffsetRuntimeForTests();
    const lease = runtime.begin.mock.calls.at(-1)?.[0] as {
      isCurrent(): boolean;
    };
    expect(deferPastStandardHostManualOffset(() => ran.push('play'), 'play')).toBe(true);
    expect(deferPastStandardHostManualOffset(() => ran.push('seek'))).toBe(true);
    expect(ran).toEqual([]);

    expect(deferPastStandardHostManualOffset(() => ran.push('pause'), 'pause')).toBe(true);
    expect(ran).toEqual(['seek', 'pause']);
    expect(lease.isCurrent()).toBe(false);
    expect(getState('sync.youtubeLocalOffset')).toBe(0.5);
    expect(deferPastStandardHostManualOffset(() => ran.push('later'), 'play')).toBe(false);
  });

  it('discards deferred work on a hard media transition', async () => {
    const player = {} as YouTubePlayerInstance;
    const listener = vi.fn();

    requestStandardHostManualOffsetTransaction(player, 0.5);
    expect(afterStandardHostManualOffsetTransaction(listener)).toBe(true);
    expect(cancelStandardHostManualOffsetTransaction()).toBe(true);
    await Promise.resolve();

    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps deferred work behind a rapid follow-up transaction', async () => {
    const player = {} as YouTubePlayerInstance;
    const listener = vi.fn();

    requestStandardHostManualOffsetTransaction(player, 0.5);
    await prepareStandardHostManualOffsetRuntimeForTests();
    expect(afterStandardHostManualOffsetTransaction(listener)).toBe(true);

    const firstLease = runtime.begin.mock.calls.at(-1)?.[0] as {
      commit(action: () => void): boolean;
    };
    expect(firstLease.commit(() => undefined)).toBe(true);
    requestStandardHostManualOffsetTransaction(player, 0.75);
    await Promise.resolve();

    expect(listener).not.toHaveBeenCalled();
    const secondLease = runtime.begin.mock.calls.at(-1)?.[0] as {
      commit(action: () => void): boolean;
    };
    expect(secondLease.commit(() => undefined)).toBe(true);
    await Promise.resolve();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
