/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getProStartObservations,
  recordProStartObservation,
  resetProStartObservations,
} from '../pro-start-observations.ts';

beforeEach(() => {
  resetProStartObservations();
});

afterEach(() => {
  resetProStartObservations();
  vi.restoreAllMocks();
});

describe('PRO start observations', () => {
  it('retains only the latest 512 observations in order', () => {
    for (let generation = 0; generation < 600; generation += 1) {
      recordProStartObservation('clock-sample', { generation, rttMs: 20 });
    }
    const records = getProStartObservations();
    expect(records).toHaveLength(512);
    expect(records[0].detail.generation).toBe(88);
    expect(records.at(-1)?.detail.generation).toBe(599);
  });

  it('expires on reads and writes using monotonic time despite wall-clock changes', () => {
    const monotonic = vi.spyOn(performance, 'now').mockReturnValue(100);
    recordProStartObservation('clock-sample', { generation: 1 });
    vi.spyOn(Date, 'now').mockReturnValue(0);
    monotonic.mockReturnValue(20 * 60 * 1_000 + 100);
    expect(getProStartObservations()).toHaveLength(1);
    monotonic.mockReturnValue(20 * 60 * 1_000 + 101);
    expect(getProStartObservations()).toEqual([]);

    recordProStartObservation('clock-sample', { generation: 2 });
    monotonic.mockReturnValue(40 * 60 * 1_000 + 102);
    recordProStartObservation('clock-sample', { generation: 3 });
    expect(getProStartObservations().map((record) => record.detail.generation)).toEqual([3]);
  });

  it('copies both input and returned snapshots', () => {
    const detail = { generation: 1, rttMs: 20 };
    recordProStartObservation('clock-sample', detail);
    detail.rttMs = 99;
    const first = getProStartObservations();
    first[0].detail.rttMs = 88;
    first[0].kind = 'changed';
    first.length = 0;
    expect(getProStartObservations()[0]).toMatchObject({
      kind: 'clock-sample',
      detail: { generation: 1, rttMs: 20 },
    });
  });

  it('retains applied and ignored fixed output advance separately from scheduled lead', () => {
    recordProStartObservation('youtube-release', {
      platformLeadMs: 250,
      timelineLeadMs: 0,
      scheduledLeadMs: 230,
      outputPositionAdvanceMs: 0,
      ignoredOutputPositionAdvanceMs: 20,
    });
    expect(getProStartObservations()[0].detail).toEqual({
      platformLeadMs: 250,
      timelineLeadMs: 0,
      scheduledLeadMs: 230,
      outputPositionAdvanceMs: 0,
      ignoredOutputPositionAdvanceMs: 20,
    });
  });

  it('retains only finite metrics and known categories, never raw identities or messages', () => {
    const secret = 'private-room-peer-video-filename';
    recordProStartObservation('youtube-sample', {
      generation: 1,
      rttMs: Number.NaN,
      offsetMs: Number.POSITIVE_INFINITY,
      uncertaintyMs: Number.NEGATIVE_INFINITY,
      eligible: true,
      platform: 'android',
      reason: 'scheduled-control-observation-only',
      sampleId: secret,
      roomId: secret,
      peerId: secret,
      transitionId: secret,
      queueItemId: secret,
      videoId: secret,
      title: secret,
      filename: secret,
      message: secret,
      [secret]: 1,
      path: 'https://private.example/path',
      source: 'connection' + 'x'.repeat(10_000),
    });
    expect(getProStartObservations()[0].detail).toEqual({
      generation: 1,
      rttMs: null,
      offsetMs: null,
      uncertaintyMs: null,
      eligible: true,
      platform: 'android',
      reason: 'scheduled-control-observation-only',
    });
    expect(JSON.stringify(getProStartObservations())).not.toContain(secret);
    recordProStartObservation(secret, { generation: 2 });
    recordProStartObservation('clock-sample' + 'x'.repeat(10_000), { generation: 3 });
    expect(getProStartObservations()).toHaveLength(1);
  });

  it.each(['wall-monotonic-mismatch', 'server-stamps-reversed', 'server-hold-exceeds-round-trip'])(
    'keeps the four-timestamp fields of a clock sample refused for %s, never the 9.0.850 midpoint fields',
    (reason) => {
      recordProStartObservation('clock-sample', {
        requestId: 3,
        accepted: false,
        reason,
        serverReceivedAtMs: 1_530,
        serverSentAtMs: 1_571,
        wallElapsedMs: 60,
        monotonicElapsedMs: 60,
        continuityToleranceMs: 50,
        serverTimeMs: 1_550.5,
        serverProcessingMs: 41,
        clockContinuitySuspect: true,
      });
      expect(getProStartObservations()[0]?.detail).toEqual({
        requestId: 3,
        accepted: false,
        reason,
        serverReceivedAtMs: 1_530,
        serverSentAtMs: 1_571,
        wallElapsedMs: 60,
        monotonicElapsedMs: 60,
        continuityToleranceMs: 50,
      });
    },
  );

  it.each([
    // The reply whose receipt showed the move, and the READY round it reset.
    { requestId: 5, roundId: 2, measuredFrom: 'receipt' },
    // A READY decision's own check, with no reply and no round reset.
    { requestId: null, roundId: null, measuredFrom: 'receipt' },
    // A sample past the tolerance only since its send: its own ping's move
    // and the move after its receipt add up.
    { requestId: 6, roundId: null, measuredFrom: 'send' },
  ])(
    'keeps a clock discontinuity record with request $requestId and round $roundId, measured from the $measuredFrom',
    ({ requestId, roundId, measuredFrom }) => {
      const detail = {
        generation: 1,
        requestId,
        // The newest sample dropped, which the move is measured against.
        sampleId: 4,
        roundId,
        measuredFrom,
        wallDeltaMs: 1_720,
        monotonicDeltaMs: 720,
        clockJumpMs: 1_000,
        continuityToleranceMs: 50,
        clearedCandidateCount: 1,
      };
      recordProStartObservation('clock-discontinuity', detail);
      expect(getProStartObservations()).toEqual([
        { at: expect.any(String), kind: 'clock-discontinuity', detail },
      ]);
    },
  );

  it('drops a clock discontinuity reference other than the receipt or the send', () => {
    recordProStartObservation('clock-discontinuity', {
      generation: 1,
      sampleId: 4,
      measuredFrom: 'arrival',
      clockJumpMs: 1_000,
    });
    expect(getProStartObservations()[0]?.detail).toEqual({
      generation: 1,
      sampleId: 4,
      clockJumpMs: 1_000,
    });
  });

  it('keeps a READY round waiting record: the slow best it waits past, the delay reference and the horizon', () => {
    const detail = {
      generation: 1,
      roundId: 2,
      // The slow best the round waits past.
      sampleId: 6,
      reason: 'waiting',
      responseCount: 1,
      rttMs: 200,
      offsetMs: -30,
      // The delay reference: the lowest-delay sample among the connection's others.
      bestCandidateSampleId: 1,
      bestCandidateRttMs: 140,
      bestCandidateOffsetMs: 0,
      bestCandidateAgeMs: 2_080,
      excessDelayToleranceMs: 20,
      // Requests the round already sent that could still come back faster.
      outstandingRequestCount: 2,
      horizonMs: 160,
    };
    recordProStartObservation('clock-round', detail);
    expect(getProStartObservations()).toEqual([
      { at: expect.any(String), kind: 'clock-round', detail },
    ]);
  });

  it.each(['within-tolerance', 'no-faster-reply', 'no-reference', 'budget', 'deadline'])(
    'keeps how a waited READY round decided (%s) and how long it waited',
    (waitEnd) => {
      const detail = {
        generation: 1,
        roundId: 2,
        sampleId: 7,
        reason: 'complete',
        responseCount: 2,
        waitedMs: 10,
        rttMs: 150,
        offsetMs: 0,
        waitEnd,
      };
      recordProStartObservation('clock-round', detail);
      expect(getProStartObservations()[0]?.detail).toEqual(detail);
    },
  );

  it('drops a READY round wait end outside the five', () => {
    recordProStartObservation('clock-round', {
      generation: 1,
      roundId: 2,
      sampleId: 7,
      reason: 'complete',
      responseCount: 2,
      waitedMs: 10,
      rttMs: 150,
      offsetMs: 0,
      waitEnd: 'other',
    });
    expect(getProStartObservations()[0]?.detail).toEqual({
      generation: 1,
      roundId: 2,
      sampleId: 7,
      reason: 'complete',
      responseCount: 2,
      waitedMs: 10,
      rttMs: 150,
      offsetMs: 0,
    });
  });

  it('keeps a PREPARE READY clock row with the time since the PREPARE and whether its media had settled', () => {
    const detail = {
      purpose: 'prepare',
      revision: 2,
      outcome: 'selected',
      sampleId: 8,
      generation: 1,
      offsetMs: 0,
      rttMs: 140,
      sampledAtMs: 3_320,
      elapsedMs: 320,
      mediaSettled: false,
    };
    recordProStartObservation('playback-clock', detail);
    expect(getProStartObservations()[0]?.detail).toEqual(detail);
  });

  it('ignores inherited fields, accessors, and nonprimitive data without executing getters', () => {
    const getter = vi.fn(() => 'private');
    const detail = Object.create({ offsetMs: 99 }) as Record<
      string,
      string | number | boolean | null
    >;
    Object.defineProperty(detail, 'reason', { get: getter, enumerable: true });
    Object.defineProperty(detail, 'rttMs', { value: { secret: 'private' }, enumerable: true });
    detail.generation = 1;
    recordProStartObservation('clock-sample', detail);
    expect(getter).not.toHaveBeenCalled();
    expect(getProStartObservations()[0].detail).toEqual({ generation: 1 });
  });

  it('has no storage, network, or console side effects and can be reset', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const save = vi.spyOn(Storage.prototype, 'setItem');
    const logs = ['log', 'debug', 'info', 'warn', 'error'].map((method) =>
      vi.spyOn(console, method as 'log'),
    );
    recordProStartObservation('youtube-release', { platform: 'other', revision: 1 });
    expect(getProStartObservations()).toHaveLength(1);
    resetProStartObservations();
    expect(getProStartObservations()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
});
