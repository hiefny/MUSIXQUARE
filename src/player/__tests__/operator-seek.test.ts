/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { DataConnection } from '../../types/index.ts';
import { getPendingOperatorSeek, initOperatorSeek } from '../operator-seek.ts';
import { seekTo, stopPlayback, togglePlay } from '../transport.ts';

const QUEUE_ITEM = '91500000-0000-4000-8000-000000000001';
const send = vi.fn();
let hostConn: DataConnection;

beforeEach(() => {
  vi.useFakeTimers();
  resetState();
  bus.clear();
  send.mockReset();
  hostConn = { peer: 'host', open: true, send } as unknown as DataConnection;
  setState('network.appRole', 'guest');
  setState('network.hostConn', hostConn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', ['playback.control']);
  setState('playlist.currentQueueItemId', QUEUE_ITEM);
  setState('playback.mode', 'file');
  setState('playback.activity', 'paused');
  setState('player.pausedAt', 10);
  initOperatorSeek();
});

afterEach(() => {
  clearAllManagedTimers();
  vi.useRealTimers();
});

it('starts from the position that the administrator asked for just before Play', () => {
  expect(seekTo(80)).toBe(true);
  togglePlay();
  expect(send.mock.calls.map(([message]) => message)).toEqual([
    { type: MSG.REQUEST_SEEK, time: 80, queueItemId: QUEUE_ITEM },
    { type: MSG.REQUEST_PLAY, time: 80, queueItemId: QUEUE_ITEM },
  ]);
});

it('waits for nothing when the seek did not leave this device', () => {
  Object.assign(hostConn, { open: false });
  expect(seekTo(80)).toBe(false);
  expect(getPendingOperatorSeek()).toBeNull();
});

it('takes a start a little after the target as its answer, not one before it', () => {
  seekTo(80);
  setState('player.pausedAt', 40);
  expect(getPendingOperatorSeek()).toEqual(expect.objectContaining({ targetSeconds: 80 }));
  vi.advanceTimersByTime(2_000);
  setState('player.pausedAt', 82.5);
  expect(getPendingOperatorSeek()).toBeNull();
});

it('takes a start from the same position as the last one as its answer', () => {
  setState('playback.activity', 'playing');
  seekTo(10);
  setState('player.startedAt', 500);
  expect(getPendingOperatorSeek()).toBeNull();
});

it('forgets the target of a seek when the administrator stops', () => {
  seekTo(80);
  stopPlayback();
  expect(getPendingOperatorSeek()).toBeNull();
});
