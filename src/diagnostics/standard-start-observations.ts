/**
 * Local Standard clock and playback observations. Independent bounded rings
 * keep clock traffic from evicting playback evidence. No storage, transport,
 * or console side effects; raw room, peer, queue, and video identities are
 * never accepted. Correlation uses caller-supplied numeric local identifiers.
 */

import {
  copyStartObservations,
  createObservationRing,
  createStartObservation,
  type ObservationValue,
  type StartObservation,
} from './observation-ring.ts';

const CLOCK_KINDS = new Set(['clock-selection', 'clock-continuity']);
const PLAYBACK_KINDS = new Set([
  'youtube-rendezvous-start',
  'youtube-rendezvous-release',
  'youtube-rendezvous-sample',
  'youtube-automatic-realign-blocked',
  'youtube-automatic-realign-admitted',
  'youtube-automatic-realign-recovery',
]);

const METRIC_FIELDS = [
  'previousSampleId',
  'selectedSampleId',
  'previousEpoch',
  'epoch',
  'previousIsHostClock',
  'isHostClock',
  'previousOffsetMs',
  'selectedOffsetMs',
  'previousRttMs',
  'selectedRttMs',
  'previousAgeMs',
  'selectedAgeMs',
  'sampleCount',
  'comparisonToleranceMs',
  'offsetDifferenceMs',
  'intervalGapMs',
  'sameEpoch',
  'disjointIntervals',
  'sentAtMs',
  'rawSentAtMs',
  'rawWallElapsedMs',
  'receivedAtMs',
  'hostTimeMs',
  'sentPerformanceMs',
  'receivedPerformanceMs',
  'wallElapsedMs',
  'monotonicElapsedMs',
  'continuityToleranceMs',
  'localClockStepMs',
  'clockContinuitySuspect',
  'operationId',
  'plannedPlayAtMs',
  'plannedHostPlayAtMs',
  'plannedClockOffsetMs',
  'scheduledClockOffsetMs',
  'releaseClockOffsetMs',
  'sampleClockOffsetMs',
  'releaseLatenessMs',
  'appliedCatchUpMs',
  'uncorrectedLatenessMs',
  'timelineDriftMs',
  'learningDriftMs',
  'clockOffsetDeltaMs',
  'clockMappingDeltaMs',
  'clockOffsetSpanMs',
  'clockMappingSpanMs',
  'plannedClockCalibrated',
  'scheduledClockCalibrated',
  'releaseClockCalibrated',
  'sampleClockCalibrated',
  'clockToleranceMs',
  'wallToleranceMs',
  'clockStable',
  'sampleLatenessMs',
  'manualOffsetSeconds',
  'effectiveLeadMs',
  'audibleLeadMs',
  'minimumLatencyMs',
  'previousLatencyMs',
  'nextLatencyMs',
  'eligible',
  'plannedWallMs',
  'plannedMonotonicMs',
  'scheduledAtMs',
  'releasedAtMs',
  'sampledAtMs',
  'newestSampleAgeMs',
  'uncertaintyMs',
  'triggerMs',
];
const REASONS = new Set([
  'new-sample',
  'equal-rtt',
  'expired',
  'capacity',
  'reset',
  'restore',
  'rebase',
  'clock-step',
  'host-role',
  'wall-monotonic',
  'eligible',
  'clock-changed',
  'invalid-sample',
  'hidden',
  'stale-snapshot',
  'video-mismatch',
  'not-playing',
  'near-end',
  'live',
  'outlier',
  'player-read-failed',
  'uncalibrated',
  'discontinuity',
  'selected-expired',
  'replies-stale',
  'uncertainty',
  'admitted',
  'recovery',
  'late-release',
]);
const CATEGORIES = { reason: REASONS };
const DETAIL_FIELDS = ['reason', ...METRIC_FIELDS];
const clockRing = createObservationRing<StartObservation>(1_200);
const playbackRing = createObservationRing<StartObservation>(512);

export function recordStandardStartObservation(
  kind: string,
  detail: Record<string, ObservationValue>,
): void {
  const ring = CLOCK_KINDS.has(kind) ? clockRing : PLAYBACK_KINDS.has(kind) ? playbackRing : null;
  if (!ring || !detail || typeof detail !== 'object') return;
  ring.push(createStartObservation(kind, detail, CATEGORIES, DETAIL_FIELDS));
}

/** Detached oldest-to-newest snapshots, separately bounded by event family. */
export function getStandardStartObservations(): {
  clock: StartObservation[];
  playback: StartObservation[];
} {
  return { clock: copyStartObservations(clockRing), playback: copyStartObservations(playbackRing) };
}

/** Clear at recorder/session boundaries, never after individual samples. */
export function resetStandardStartObservations(): void {
  clockRing.clear();
  playbackRing.clear();
}
