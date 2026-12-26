/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import {
  beginLargeAudioResource,
  getLargeAudioDiagnostics,
  recordLargeAudioRead,
  recordLargeAudioSupplyGap,
} from '../../player/large-audio/diagnostics.ts';

const mocks = vi.hoisted(() => ({
  audioReady: false,
  getAudioContext: vi.fn(),
  peekTrackPosition: vi.fn(() => 0),
  getPlayLockSnapshot: vi.fn(() => ({
    locked: false,
    consistent: true,
    generation: null,
    ageMs: null,
    phase: null,
    phaseAgeMs: null,
    pending: false,
    watchdogArmed: false,
  })),
  getCurrentAudioBuffer: vi.fn(() => null),
  getPlayerNode: vi.fn(() => null),
  hostNow: 0,
  hostCalibrated: true,
  proNow: 0,
  proCalibrated: true,
}));

vi.mock('../../audio/engine.ts', () => ({
  isAudioReady: () => mocks.audioReady,
  getAudioContext: mocks.getAudioContext,
}));
vi.mock('../../player/transport.ts', () => ({
  peekTrackPosition: mocks.peekTrackPosition,
  getPlayLockSnapshot: mocks.getPlayLockSnapshot,
}));
vi.mock('../../player/_state.ts', () => ({
  getCurrentAudioBuffer: mocks.getCurrentAudioBuffer,
  getPlayerNode: mocks.getPlayerNode,
}));
vi.mock('../../network/shared-clock.ts', () => ({
  getHostNow: () => mocks.hostNow,
  getSharedClockDiagnostics: () => ({
    isHostClock: false,
    calibrated: mocks.hostCalibrated,
    sampleCount: 4,
    pendingPingCount: 0,
    pongsReceived: 4,
    bestOffsetMs: 2,
    bestRttMs: 8,
    newestSampleAgeMs: 10,
  }),
}));
vi.mock('../../pro-room/network-bridge.ts', () => ({
  getProRoomServerNow: () => mocks.proNow,
  getProRoomServerClockDiagnostics: () => ({
    connected: false,
    calibrated: mocks.proCalibrated,
    bestOffsetMs: 0,
    bestRttMs: null,
    readyCalibrationAgeMs: null,
  }),
}));

import {
  captureSyncFlightRecorderSampleForTests as captureSyncFlightRecorderSample,
  collectSyncFlightRecorderText,
  initSyncFlightRecorder,
  markSyncFlightRecorderIncident,
  resetSyncFlightRecorderForTests,
} from '../sync-flight-recorder.ts';
import { getProStartObservations, recordProStartObservation } from '../pro-start-observations.ts';
import {
  getStandardStartObservations,
  recordStandardStartObservation,
} from '../standard-start-observations.ts';

const RAW_QUEUE_ID = '00000000-0000-4000-8000-0000000000aa';

function startStandardGuest(): void {
  setState('setup.sessionStarted', true);
  setState('network.appRole', 'guest');
  setState('room.context', {
    kind: 'standard',
    roomId: '123456',
    role: 'member',
    coordinatorId: null,
    epoch: 1,
    snapshotRevision: 1,
    capabilities: [],
  });
  setState('playlist.currentQueueItemId', RAW_QUEUE_ID);
  setState('playback.mode', 'file');
  setState('playback.activity', 'playing');
}

/** The host plays this track: 4 s in at its 5,000, by the pong that says so. */
function hostPlaysFile(hostStartAtMs?: number): void {
  bus.emit('sync:diagnostic-standard-pong', {
    trackKey: RAW_QUEUE_ID,
    trackMatches: true,
    playing: true,
    hostTimeMs: 5_000,
    positionSeconds: 4,
    hostStartAtMs,
    rttMs: 8,
    offsetMs: 2,
  });
}

function sampleNow(hostNow: number, localPosition: number): Record<string, unknown> {
  mocks.hostNow = hostNow;
  mocks.peekTrackPosition.mockReturnValue(localPosition);
  captureSyncFlightRecorderSample();
  return JSON.parse(collectSyncFlightRecorderText().trim().split('\n').at(-1) ?? '{}');
}

function sampleCount(report: string): number {
  return Number(/samples:(\d+)/.exec(report)?.[1] ?? -1);
}

beforeEach(() => {
  vi.useRealTimers();
  clearAllManagedTimers();
  resetSyncFlightRecorderForTests();
  bus.clear();
  resetState();
  mocks.audioReady = false;
  mocks.getAudioContext.mockReset();
  mocks.peekTrackPosition.mockReset();
  mocks.peekTrackPosition.mockReturnValue(0);
  mocks.getCurrentAudioBuffer.mockReset();
  mocks.getCurrentAudioBuffer.mockReturnValue(null);
  mocks.getPlayerNode.mockReset();
  mocks.getPlayerNode.mockReturnValue(null);
  mocks.hostNow = 0;
  mocks.hostCalibrated = true;
  mocks.proNow = 0;
  mocks.proCalibrated = true;
});

afterEach(() => {
  resetSyncFlightRecorderForTests();
  clearAllManagedTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('sync flight recorder', () => {
  it('identifies the executing client build without inspecting service workers or fetching metadata', () => {
    vi.stubGlobal('__MXQR_APP_VERSION__', '8.10.5');
    vi.stubGlobal('__MXQR_BUILD_CACHE_VERSION__', 'v666');
    const readServiceWorker = vi.fn(() => {
      throw new Error('Diagnostics must not inspect an unrelated service-worker generation');
    });
    vi.stubGlobal(
      'navigator',
      Object.defineProperty({}, 'serviceWorker', { get: readServiceWorker }),
    );
    const fetch = vi.spyOn(globalThis, 'fetch');
    const save = vi.spyOn(Storage.prototype, 'setItem');
    try {
      const report = collectSyncFlightRecorderText();
      expect(report).toContain(
        'Client build: app=8.10.5 | cacheEpoch=v666 (embedded JS build; active service worker not inspected)',
      );
      expect(readServiceWorker).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reports missing build injection as unknown without guessing a service-worker version', () => {
    expect(collectSyncFlightRecorderText()).toContain(
      'Client build: app=unknown | cacheEpoch=unknown (embedded JS build; active service worker not inspected)',
    );
  });

  it('exports separate sanitized Standard clock and playback JSONL without consuming samples', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    recordStandardStartObservation('clock-selection', {
      selectedSampleId: 3,
      selectedOffsetMs: 10,
      reason: 'equal-rtt',
      peerId: 'private-peer',
    });
    recordStandardStartObservation('youtube-rendezvous-release', {
      operationId: 1,
      releaseLatenessMs: 30,
      appliedCatchUpMs: 0,
      queueItemId: RAW_QUEUE_ID,
    });
    captureSyncFlightRecorderSample();
    markSyncFlightRecorderIncident();
    const report = collectSyncFlightRecorderText();
    expect(report).toContain('standardClock:1 standardStarts:1');
    expect(report).toContain('STANDARD START timelineDriftMs: positive = local YouTube position');
    expect(report).not.toContain('private-peer');
    expect(report).not.toContain(RAW_QUEUE_ID);
    const clockSection = report.split('STANDARD CLOCK OBSERVATIONS JSONL')[1].split('\n\n')[0];
    const playbackSection = report.split('STANDARD START OBSERVATIONS JSONL')[1].split('\n\n')[0];
    const clock = JSON.parse(clockSection.split('\n')[1]);
    const playback = JSON.parse(playbackSection.split('\n')[1]);
    expect(clock).toMatchObject({ kind: 'clock-selection', detail: { selectedSampleId: 3 } });
    expect(playback).toMatchObject({
      kind: 'youtube-rendezvous-release',
      detail: { operationId: 1, releaseLatenessMs: 30, appliedCatchUpMs: 0 },
    });
    expect(clockSection).not.toContain('youtube-rendezvous-release');
    expect(playbackSection).not.toContain('clock-selection');
    expect(getStandardStartObservations().clock).toHaveLength(1);
    expect(getStandardStartObservations().playback).toHaveLength(1);
    expect(JSON.parse(report.trim().split('\n').at(-1) ?? '{}').room).toBe('standard');
  });

  it('clears both Standard observation rings on session boundaries and recorder disposal', () => {
    initSyncFlightRecorder();
    for (const boundary of ['start', 'stop', 'reset'] as const) {
      recordStandardStartObservation('clock-selection', { selectedSampleId: 1 });
      recordStandardStartObservation('youtube-rendezvous-start', { operationId: 1 });
      if (boundary === 'start') startStandardGuest();
      else if (boundary === 'stop') setState('setup.sessionStarted', false);
      else resetSyncFlightRecorderForTests();
      expect(getStandardStartObservations()).toEqual({ clock: [], playback: [] });
    }
  });

  it('omits expired Standard clock and playback observations when copying the report', () => {
    const monotonic = vi.spyOn(performance, 'now').mockReturnValue(0);
    recordStandardStartObservation('clock-selection', { selectedSampleId: 1 });
    recordStandardStartObservation('youtube-rendezvous-start', { operationId: 1 });
    monotonic.mockReturnValue(20 * 60 * 1_000 + 1);
    const report = collectSyncFlightRecorderText();
    expect(report).toContain('standardClock:0 standardStarts:0');
    expect(report).not.toContain('"kind":"clock-selection"');
    expect(report).not.toContain('"kind":"youtube-rendezvous-start"');
  });

  it('exports sanitized PRO start observations without consuming them during sampling', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    recordProStartObservation('youtube-release', {
      commitGeneration: 1,
      platform: 'android',
      rawReleaseLatenessMs: 30,
      appliedReleaseLatenessMs: 0,
      roomId: 'private-room',
      queueItemId: RAW_QUEUE_ID,
    });
    captureSyncFlightRecorderSample();
    markSyncFlightRecorderIncident();
    const report = collectSyncFlightRecorderText();
    expect(report).toContain('PRO START OBSERVATIONS JSONL');
    expect(report).toContain('SAMPLES logicalDriftMs: positive = canonical timeline is ahead');
    expect(report).toContain(
      'PRO START timelineDriftMs: positive = local YouTube canonical position is ahead',
    );
    expect(report).toContain('"rawReleaseLatenessMs":30');
    expect(report).toContain('"appliedReleaseLatenessMs":0');
    expect(report).toContain('proStarts:1');
    expect(report).not.toContain('private-room');
    expect(report).not.toContain(RAW_QUEUE_ID);
    expect(getProStartObservations()).toHaveLength(1);
    expect(JSON.parse(report.trim().split('\n').at(-1) ?? '{}').room).toBe('standard');
  });

  it('clears PRO start observations on session boundaries and recorder disposal', () => {
    initSyncFlightRecorder();
    recordProStartObservation('clock-sample', { generation: 1 });
    startStandardGuest();
    expect(getProStartObservations()).toEqual([]);
    recordProStartObservation('clock-sample', { generation: 2 });
    setState('setup.sessionStarted', false);
    expect(getProStartObservations()).toEqual([]);
    recordProStartObservation('clock-sample', { generation: 3 });
    resetSyncFlightRecorderForTests();
    expect(getProStartObservations()).toEqual([]);
  });

  it('omits expired PRO start observations when copying the report', () => {
    const monotonic = vi.spyOn(performance, 'now').mockReturnValue(0);
    recordProStartObservation('clock-sample', { generation: 1 });
    monotonic.mockReturnValue(20 * 60 * 1_000 + 1);
    const report = collectSyncFlightRecorderText();
    expect(report).toContain('proStarts:0');
    expect(report).not.toContain('"kind":"clock-sample"');
  });

  it.each(['host', 'guest'] as const)(
    'classifies a live Standard %s using its native session projection',
    (role) => {
      setState('network.appRole', role);
      setState('network.sessionCode', '123456');
      setState('setup.sessionStarted', true);
      // Standard setup does not populate room.context.roomId or room.context.role.
      captureSyncFlightRecorderSample();
      const last = JSON.parse(collectSyncFlightRecorderText().trim().split('\n').at(-1) ?? '{}');
      expect(last.room).toBe('standard');
    },
  );

  it('keeps a standalone demo separate from an active Standard room', () => {
    setState('setup.sessionStarted', true);
    setState('demo.active', true);
    captureSyncFlightRecorderSample();
    const last = JSON.parse(collectSyncFlightRecorderText().trim().split('\n').at(-1) ?? '{}');
    expect(last.room).toBe('none');
  });

  it('aliases raw queue identity and reports canonical logical drift', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    mocks.hostNow = 6_000;
    mocks.peekTrackPosition.mockReturnValue(4.9);
    bus.emit('sync:diagnostic-standard-pong', {
      trackKey: RAW_QUEUE_ID,
      trackMatches: true,
      playing: true,
      hostTimeMs: 5_000,
      positionSeconds: 4,
      rttMs: 8,
      offsetMs: 2,
    });

    captureSyncFlightRecorderSample();
    const report = collectSyncFlightRecorderText();
    const last = JSON.parse(report.trim().split('\n').at(-1) ?? '{}');

    expect(report).not.toContain(RAW_QUEUE_ID);
    expect(last.track).toBe('q1');
    expect(last.canonicalPositionSeconds).toBe(5);
    expect(last.localPositionSeconds).toBe(4.9);
    expect(last.logicalDriftMs).toBe(100);
  });

  it('writes no drift for a host pause that the next pong has not confirmed yet', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    hostPlaysFile();
    bus.emit('sync:diagnostic-standard-command', {
      trackKey: RAW_QUEUE_ID,
      playing: false,
      positionSeconds: 5,
    });
    expect(sampleNow(6_900, 5)).toMatchObject({ canonicalPositionSeconds: 5, logicalDriftMs: 0 });

    // The pong that confirms the pause keeps the position the host paused at.
    bus.emit('sync:diagnostic-standard-pong', {
      trackKey: RAW_QUEUE_ID,
      trackMatches: true,
      playing: false,
      hostTimeMs: 7_000,
      positionSeconds: 5,
      rttMs: 8,
      offsetMs: 2,
    });
    expect(sampleNow(7_900, 5)).toMatchObject({ canonicalPositionSeconds: 5, logicalDriftMs: 0 });
  });

  it('keeps the drift of a device that stopped without its host', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    hostPlaysFile();
    setState('playback.activity', 'paused');
    expect(sampleNow(7_000, 5)).toMatchObject({ activity: 'paused', logicalDriftMs: 1_000 });
  });

  it('follows a host seek at once, from the instant the host starts there', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    hostPlaysFile();
    bus.emit('sync:diagnostic-standard-command', {
      trackKey: RAW_QUEUE_ID,
      playing: true,
      positionSeconds: 60,
      hostStartAtMs: 6_200,
    });
    expect(sampleNow(6_000, 60).logicalDriftMs).toBe(0);
    expect(sampleNow(6_700, 60.5).logicalDriftMs).toBe(0);
  });

  it('waits for the next pong after a PLAY that names no start', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    hostPlaysFile();
    bus.emit('sync:diagnostic-standard-command', {
      trackKey: RAW_QUEUE_ID,
      playing: true,
      positionSeconds: 60,
    });
    expect(sampleNow(6_000, 60).logicalDriftMs).toBeNull();
  });

  it('measures a pong from a start that is still ahead of the host', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    hostPlaysFile(5_400);
    expect(sampleNow(5_300, 4).logicalDriftMs).toBe(0);
    expect(sampleNow(6_400, 5).logicalDriftMs).toBe(0);
  });

  it('writes no drift while the room clock has no sample', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    hostPlaysFile();
    mocks.hostCalibrated = false;
    expect(sampleNow(6_000, 5).logicalDriftMs).toBeNull();
    mocks.hostCalibrated = true;
    expect(sampleNow(6_000, 5).logicalDriftMs).toBe(0);

    bus.emit('sync:diagnostic-pro-checkpoint', {
      trackKey: RAW_QUEUE_ID,
      state: 'playing',
      positionSeconds: 10,
      updatedAtMs: 10_000,
      revision: 7,
    });
    mocks.proNow = 90_000;
    mocks.proCalibrated = false;
    expect(sampleNow(6_000, 12).logicalDriftMs).toBeNull();
  });

  it('records a PRO canonical checkpoint against server time', () => {
    setState('setup.sessionStarted', true);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 3,
      capabilities: [],
    });
    setState('playlist.currentQueueItemId', RAW_QUEUE_ID);
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initSyncFlightRecorder();
    mocks.proNow = 12_500;
    mocks.peekTrackPosition.mockReturnValue(12.2);
    bus.emit('sync:diagnostic-pro-checkpoint', {
      trackKey: RAW_QUEUE_ID,
      state: 'playing',
      positionSeconds: 10,
      updatedAtMs: 10_000,
      revision: 7,
    });

    captureSyncFlightRecorderSample();
    const last = JSON.parse(collectSyncFlightRecorderText().trim().split('\n').at(-1) ?? '{}');

    expect(last.room).toBe('pro');
    expect(last.canonicalPositionSeconds).toBe(12.5);
    expect(last.logicalDriftMs).toBe(300);
  });

  it('starts, stops, and restarts the managed sampler with session state', async () => {
    vi.useFakeTimers();
    initSyncFlightRecorder();
    expect(sampleCount(collectSyncFlightRecorderText())).toBe(0);

    startStandardGuest();
    await vi.advanceTimersByTimeAsync(2_100);
    const during = sampleCount(collectSyncFlightRecorderText());
    expect(during).toBe(3);

    setState('setup.sessionStarted', false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sampleCount(collectSyncFlightRecorderText())).toBe(during);

    setState('setup.sessionStarted', true);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(sampleCount(collectSyncFlightRecorderText())).toBe(during + 2);
  });

  it('does not carry a canonical anchor across a session boundary', () => {
    startStandardGuest();
    initSyncFlightRecorder();
    mocks.hostNow = 6_000;
    mocks.peekTrackPosition.mockReturnValue(4.9);
    bus.emit('sync:diagnostic-standard-pong', {
      trackKey: RAW_QUEUE_ID,
      trackMatches: true,
      playing: true,
      hostTimeMs: 5_000,
      positionSeconds: 4,
      rttMs: 8,
      offsetMs: 2,
    });
    captureSyncFlightRecorderSample();

    setState('setup.sessionStarted', false);
    setState('setup.sessionStarted', true);
    mocks.hostNow = 60_000;
    captureSyncFlightRecorderSample();

    const last = JSON.parse(collectSyncFlightRecorderText().trim().split('\n').at(-1) ?? '{}');
    expect(last.canonicalPositionSeconds).toBeNull();
    expect(last.logicalDriftMs).toBeNull();
  });

  it('keeps the sample ring bounded and never creates AudioContext while observing', () => {
    startStandardGuest();
    for (let index = 0; index < 1_250; index += 1) {
      captureSyncFlightRecorderSample();
    }
    markSyncFlightRecorderIncident();

    expect(sampleCount(collectSyncFlightRecorderText())).toBe(1_200);
    expect(mocks.getAudioContext).not.toHaveBeenCalled();
  });

  it('keeps the samples and events of the last twenty minutes when the device clock jumps ahead', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    startStandardGuest();
    markSyncFlightRecorderIncident();
    vi.setSystemTime(Date.now() + 60 * 60 * 1_000);
    markSyncFlightRecorderIncident();
    expect(collectSyncFlightRecorderText()).toContain('samples:2 events:3');
  });

  it('cuts each list to its newest rows for the window and keeps the whole report for a copy', () => {
    startStandardGuest();
    for (let index = 0; index < 30; index += 1) captureSyncFlightRecorderSample();
    for (let operationId = 0; operationId < 3; operationId += 1) {
      recordStandardStartObservation('youtube-rendezvous-start', { operationId });
    }
    const shown = collectSyncFlightRecorderText(null, 5);
    const whole = collectSyncFlightRecorderText();
    expect(sampleCount(shown)).toBe(30);
    expect(shown).toContain('SAMPLES JSONL (oldest to newest): last 5 of 30, COPY copies all\n');
    expect(shown.split('SAMPLES JSONL')[1].trim().split('\n')).toHaveLength(6);
    expect(shown).toContain(
      'STANDARD START OBSERVATIONS JSONL (local operation numbers, no raw identifiers)\n',
    );
    expect(whole.split('SAMPLES JSONL (oldest to newest)\n')[1].split('\n')).toHaveLength(30);
    expect(whole.split('\n').at(-1)).toBe(shown.split('\n').at(-1));
  });

  it('retains detached numeric large-audio snapshots locally across resource release', () => {
    startStandardGuest();
    const before = getLargeAudioDiagnostics();
    const release = beginLargeAudioResource('tracks');
    const fetch = vi.spyOn(globalThis, 'fetch');
    const save = vi.spyOn(Storage.prototype, 'setItem');
    try {
      recordLargeAudioSupplyGap(0.125, true);
      recordLargeAudioRead(45);
      captureSyncFlightRecorderSample();
      const observed = getLargeAudioDiagnostics();
      release();
      recordLargeAudioSupplyGap(0.5, true);
      captureSyncFlightRecorderSample();
      const text = collectSyncFlightRecorderText();
      const lines = text
        .trim()
        .split('\n')
        .slice(-2)
        .map((line) => JSON.parse(line));
      expect(lines[0].largeAudio).toEqual(observed);
      expect(lines[1].largeAudio).toEqual(getLargeAudioDiagnostics());
      expect(lines[0].largeAudio.resources.tracks.live).toBe(before.resources.tracks.live + 1);
      expect(lines[1].largeAudio.resources.tracks.live).toBe(before.resources.tracks.live);
      expect(lines[0].largeAudio.output.supplyGaps).toBe(before.output.supplyGaps + 1);
      expect(lines[1].largeAudio.output.supplyGaps).toBe(before.output.supplyGaps + 2);
      expect(text).not.toContain(RAW_QUEUE_ID);
      const groups = [...Object.values(observed.resources), observed.output];
      expect(groups.every((group) => Object.values(group).every(Number.isFinite))).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(mocks.getAudioContext).not.toHaveBeenCalled();
    } finally {
      release();
    }
  });
});
