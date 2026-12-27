/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { LOCAL_OUTPUT_REALIGN_RETRY_MS } from '../../youtube/constants.ts';
import { setLocalFilePaused } from '../_state.ts';
import {
  loadBackgroundReturnSync,
  syncRoomOnBackgroundReturn,
} from '../background-return-sync-loader.ts';

const step = {
  /** Loads that still fail, as a file the network does not deliver. */
  failures: 0,
  loads: 0,
  runBackgroundReturnSync: vi.fn(),
  runBackgroundStopSync: vi.fn(),
};

const hostConnection = { open: true };
const TOTAL_RETRY_MS = LOCAL_OUTPUT_REALIGN_RETRY_MS.reduce((sum, ms) => sum + ms, 0);
let online = true;

const context = (fileOutputOwned = false) => ({ peerRecovery: null, fileOutputOwned });

/** Lets a mocked module load settle, which takes real tasks. */
async function settleLoads(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** Advances through the retry schedule, settling the load after every wait. */
async function runRetrySchedule(): Promise<void> {
  for (const ms of LOCAL_OUTPUT_REALIGN_RETRY_MS) {
    await vi.advanceTimersByTimeAsync(ms);
    await settleLoads();
  }
}

describe('background-return Sync loader', () => {
  beforeEach(() => {
    // A registered mock keeps its first good load, so each test registers it anew.
    vi.doMock('../background-return-sync.ts', () => {
      step.loads += 1;
      if (step.failures > 0) {
        step.failures -= 1;
        throw new TypeError('Failed to fetch dynamically imported module');
      }
      return {
        runBackgroundReturnSync: step.runBackgroundReturnSync,
        runBackgroundStopSync: step.runBackgroundStopSync,
      };
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    online = true;
    step.failures = 0;
    step.loads = 0;
    step.runBackgroundReturnSync.mockClear();
    bus.clear();
    resetState();
    setLocalFilePaused(false);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConnection as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('runs the Sync of a return whose first loads failed', async () => {
    step.failures = 2;
    // Settles with the failed load: the retries do not hold the recovery.
    await syncRoomOnBackgroundReturn(() => context());
    expect(step.runBackgroundReturnSync).not.toHaveBeenCalled();

    await runRetrySchedule();
    expect(step.loads).toBe(3);
    expect(step.runBackgroundReturnSync).toHaveBeenCalledExactlyOnceWith(context());
  });

  it('reads who owns the file output when the step runs', async () => {
    step.failures = 1;
    let owned = false;
    await syncRoomOnBackgroundReturn(() => context(owned));
    owned = true;
    await runRetrySchedule();
    expect(step.runBackgroundReturnSync).toHaveBeenCalledExactlyOnceWith(context(true));
  });

  it('loads again at once when the browser reports that the network came back', async () => {
    online = false;
    step.failures = 1 + LOCAL_OUTPUT_REALIGN_RETRY_MS.length;
    await syncRoomOnBackgroundReturn(() => context());
    await runRetrySchedule();
    await vi.advanceTimersByTimeAsync(TOTAL_RETRY_MS);
    await settleLoads();
    expect(step.loads).toBe(1 + LOCAL_OUTPUT_REALIGN_RETRY_MS.length);
    expect(step.runBackgroundReturnSync).not.toHaveBeenCalled();

    online = true;
    window.dispatchEvent(new Event('online'));
    await settleLoads();
    expect(step.runBackgroundReturnSync).toHaveBeenCalledOnce();
  });

  it('gives up after the schedule while the browser reports a network', async () => {
    step.failures = 100;
    await syncRoomOnBackgroundReturn(() => context());
    await runRetrySchedule();
    await vi.advanceTimersByTimeAsync(TOTAL_RETRY_MS);
    window.dispatchEvent(new Event('online'));
    await settleLoads();
    expect(step.loads).toBe(1 + LOCAL_OUTPUT_REALIGN_RETRY_MS.length);
    expect(step.runBackgroundReturnSync).not.toHaveBeenCalled();
  });

  it.each([
    ['the participant paused the YouTube video', () => bus.emit('youtube:set-local-paused', true)],
    [
      'a PRO listener paused the visible iframe',
      () => bus.emit('youtube:pro-listener-visible-pause'),
    ],
    ['the participant paused the file', () => setLocalFilePaused(true)],
    ['the person left the room', () => setState('setup.sessionStarted', false)],
    ['the connection was replaced', () => setState('network.hostConn', { open: true } as never)],
  ])('does not align late after %s', async (_name, happen) => {
    step.failures = 1;
    await syncRoomOnBackgroundReturn(() => context());
    happen();
    await runRetrySchedule();
    expect(step.runBackgroundReturnSync).not.toHaveBeenCalled();
  });

  it('leaves the Sync to a newer return', async () => {
    step.failures = 1;
    await syncRoomOnBackgroundReturn(() => context());
    await syncRoomOnBackgroundReturn(() => context(true));
    await runRetrySchedule();
    expect(step.runBackgroundReturnSync).toHaveBeenCalledExactlyOnceWith(context(true));
  });

  it('hands a browser stop that is no longer wanted nothing', async () => {
    step.failures = 1;
    let wanted = true;
    const load = loadBackgroundReturnSync(() => wanted);
    await settleLoads();
    wanted = false;
    await runRetrySchedule();
    await expect(load).resolves.toBeNull();
    expect(step.loads).toBe(1);
  });
});
