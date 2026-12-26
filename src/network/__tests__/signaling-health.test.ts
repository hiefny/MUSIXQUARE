import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState, getState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { DataConnection } from '../../types/index.ts';
import {
  canRecoverSignalingInPlace,
  publishSignalingExhausted,
  publishSignalingExpired,
  publishSignalingReconnectAttempt,
  publishSignalingRecovered,
  resetSignalingHealth,
  SIGNALING_RECOVERY_BACKOFF_MS,
  SIGNALING_RECOVERY_MAX_ATTEMPTS,
  __signalingHealthForTests,
} from '../signaling-health.ts';

beforeEach(() => {
  vi.useFakeTimers();
  clearAllManagedTimers();
  resetState();
  bus.clear();
});

afterEach(() => {
  clearAllManagedTimers();
  vi.useRealTimers();
});

function beginStandardHostSessionWithLivePeer(): void {
  setState('setup.sessionStarted', true);
  setState('network.appRole', 'host');
  setState('network.connectedPeers', [
    {
      id: 'peer-1',
      slot: 1,
      label: 'Peer',
      joinOrder: 1,
      status: 'connected',
      isOp: false,
      preloadedQueueItemIds: new Set(),
      isDataTarget: true,
      connectionType: 'local',
      lastHeartbeat: Date.now(),
      conn: { open: true } as DataConnection,
    },
  ]);
}

describe('signaling health state', () => {
  it('keeps the 1/2/4/8/15 s reconnect schedule and one attempt per delay', () => {
    expect(SIGNALING_RECOVERY_BACKOFF_MS).toEqual([1_000, 2_000, 4_000, 8_000, 15_000]);
    expect(SIGNALING_RECOVERY_MAX_ATTEMPTS).toBe(5);
  });

  it('keeps expiry terminal until the admission is reset, including a pending recovery clear', () => {
    beginStandardHostSessionWithLivePeer();
    publishSignalingReconnectAttempt(1);
    publishSignalingRecovered();
    publishSignalingExpired();
    expect(publishSignalingReconnectAttempt(2)).toBe(false);
    expect(publishSignalingExhausted()).toBe(false);
    publishSignalingRecovered();
    vi.advanceTimersByTime(__signalingHealthForTests.SIGNALING_RECOVERED_VISIBLE_MS);
    expect(getState('network.signalingHealth').status).toBe('expired');
    resetSignalingHealth();
    expect(publishSignalingReconnectAttempt(1)).toBe(true);
  });

  it('shows confirmed expiry for a Standard guest even without surviving media, but never for PRO', () => {
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    publishSignalingExpired();
    expect(getState('network.signalingHealth').status).toBe('expired');
    resetSignalingHealth();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    publishSignalingExpired();
    expect(getState('network.signalingHealth').status).toBe('healthy');
  });

  it('does not publish a partial-outage state for a fully lost ordinary session', () => {
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', null);

    expect(publishSignalingReconnectAttempt(1)).toBe(false);
    expect(getState('network.signalingHealth')).toEqual({
      status: 'healthy',
      attempt: 0,
      maxAttempts: 5,
    });
  });

  it('keeps an idle host room recoverable before its first participant joins', () => {
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'host');
    setState('network.sessionCode', '123456');

    expect(canRecoverSignalingInPlace()).toBe(true);
    expect(publishSignalingReconnectAttempt(1)).toBe(true);
    expect(getState('network.signalingHealth')).toMatchObject({
      status: 'reconnecting',
      attempt: 1,
    });
  });

  it('publishes attempts and exhaustion while an existing data channel remains', () => {
    beginStandardHostSessionWithLivePeer();

    expect(publishSignalingReconnectAttempt(2)).toBe(true);
    expect(getState('network.signalingHealth')).toEqual({
      status: 'reconnecting',
      attempt: 2,
      maxAttempts: 5,
    });

    expect(publishSignalingExhausted()).toBe(true);
    expect(getState('network.signalingHealth')).toEqual({
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
  });

  it('briefly publishes recovery and then clears to healthy', () => {
    beginStandardHostSessionWithLivePeer();
    publishSignalingReconnectAttempt(1);

    publishSignalingRecovered();
    expect(getState('network.signalingHealth').status).toBe('recovered');

    vi.advanceTimersByTime(__signalingHealthForTests.SIGNALING_RECOVERED_VISIBLE_MS - 1);
    expect(getState('network.signalingHealth').status).toBe('recovered');
    vi.advanceTimersByTime(1);
    expect(getState('network.signalingHealth').status).toBe('healthy');
  });

  it('keeps a Standard host eligible from its invite code on, and nobody else before Start', () => {
    setState('setup.sessionStarted', false);
    setState('network.appRole', 'host');
    setState('network.sessionCode', '');
    expect(canRecoverSignalingInPlace()).toBe(false);
    setState('network.sessionCode', '123456');
    expect(canRecoverSignalingInPlace()).toBe(true);
    setState('network.sessionCode', '000001');
    expect(canRecoverSignalingInPlace()).toBe(false);
    setState('network.sessionCode', '123456');
    setState('network.appRole', 'guest');
    expect(canRecoverSignalingInPlace()).toBe(false);
  });

  it('keeps a media-only ordinary session and an accepted PRO room eligible', () => {
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('playback.activity', 'playing');
    expect(canRecoverSignalingInPlace()).toBe(true);

    resetSignalingHealth();
    setState('playback.activity', 'idle');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    expect(canRecoverSignalingInPlace()).toBe(true);
  });
});
