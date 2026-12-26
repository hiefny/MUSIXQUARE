/**
 * Participant-local PRO start observations. No storage, transport, or console
 * side effects. Only static event/field names and categorical strings enter
 * this ring; callers must use numeric local generations, never raw identities.
 */

import {
  copyStartObservations,
  createObservationRing,
  createStartObservation,
  type ObservationValue,
  type StartObservation,
} from './observation-ring.ts';

const KINDS = new Set([
  'clock-request',
  'clock-sample',
  'clock-discontinuity',
  'clock-selection',
  'clock-round',
  'clock-wait',
  'playback-clock',
  'playback-clock-retry',
  'youtube-release',
  'youtube-sample',
  'youtube-learning',
  'youtube-observation-skipped',
]);

// Keep raw identifiers, arbitrary messages, URLs, and caller-chosen keys out
// even when a caller accidentally passes a larger object to the recorder.
const METRIC_FIELDS = new Set([
  'sampleId',
  'requestId',
  'roundId',
  'generation',
  'revision',
  'sentAtMs',
  'receivedAtMs',
  'serverReceivedAtMs',
  'serverSentAtMs',
  'sentPerformanceMs',
  'receivedPerformanceMs',
  'rttMs',
  'offsetMs',
  'uncertaintyMs',
  'wallElapsedMs',
  'monotonicElapsedMs',
  'wallDeltaMs',
  'monotonicDeltaMs',
  'clockJumpMs',
  'clearedCandidateCount',
  'selectedSampleId',
  'selectedOffsetMs',
  'selectedRttMs',
  'comparisonToleranceMs',
  'disjointIntervals',
  'continuityToleranceMs',
  'bestCandidateSampleId',
  'bestCandidateRttMs',
  'bestCandidateOffsetMs',
  'bestCandidateAgeMs',
  'excessDistanceMs',
  'confirmed',
  'candidateCount',
  'responseCount',
  'excessDelayToleranceMs',
  'outstandingRequestCount',
  'horizonMs',
  'waitedMs',
  'sampledAtMs',
  'signedDelayMs',
  'scheduleDelayMs',
  'elapsedMs',
  'mediaSettled',
  'commitGeneration',
  'checkpointMs',
  'plannedSampleAtMs',
  'elapsedSinceStartMs',
  'checkpointLatenessMs',
  'originalCanonicalExecuteAtMs',
  'canonicalExecuteAtMs',
  'canonicalStartSeconds',
  'predictedCanonicalSeconds',
  'rawPositionSeconds',
  'normalizedPositionSeconds',
  'timelineDriftMs',
  'learningDriftMs',
  'manualOffsetSeconds',
  'appliedOffsetSeconds',
  'automaticOffsetSeconds',
  'requestedTargetSeconds',
  'releasedTargetSeconds',
  'playCallAtMs',
  'playingAckAtMs',
  'callToPlayingAckMs',
  'acknowledgementOnly',
  'platformLeadMs',
  'timelineLeadMs',
  'releaseLeadMs',
  'scheduledLeadMs',
  'outputPositionAdvanceMs',
  'ignoredOutputPositionAdvanceMs',
  'localStartDelayMs',
  'rawReleaseLatenessMs',
  'appliedReleaseLatenessMs',
  'uncorrectedCallbackLatenessMs',
  'catchUpSeconds',
  'positiveLeadWasFullyScheduled',
  'learningEnabled',
  'visible',
  'identityMatches',
  'revisionMatches',
  'offsetMatches',
  'playerState',
  'nearEnd',
  'playerReadFailed',
  'adStateKnown',
  'eligible',
  'sampleGapMs',
  'accepted',
  'updated',
  'nextTimelineLeadMs',
]);

const CATEGORIES: Readonly<Record<string, ReadonlySet<string>>> = {
  timingMode: new Set(['zero-start', 'scheduled-control']),
  platform: new Set(['ios', 'android', 'other']),
  path: new Set(['prepared', 'direct']),
  source: new Set(['connection', 'refresh', 'ready', 'ready-late']),
  purpose: new Set(['prepare', 'commit', 'restore', 'reconcile']),
  state: new Set(['playing', 'paused', 'idle']),
  // Why no clock was used: 'stale' had one, but a newer command or clock came
  // first; 'disconnected' had no connection to ask on.
  outcome: new Set(['selected', 'timeout', 'aborted', 'stale', 'disconnected', 'retry']),
  // A clock discontinuity's move: since the dropped sample's receipt or its send.
  measuredFrom: new Set(['receipt', 'send']),
  // How a READY round that waited past a slow best came to decide. 'deadline'
  // also marks one that a server deadline decided without waiting.
  waitEnd: new Set(['within-tolerance', 'no-faster-reply', 'no-reference', 'budget', 'deadline']),
  reason: new Set([
    'eligible',
    'hidden',
    'identity-mismatch',
    'not-playing',
    'invalid-position',
    'near-end',
    'player-read-failed',
    'cancelled-pending',
    'scheduled-control-observation-only',
    'lead-clipped',
    'invalid-sample',
    'ineligible-sample',
    'unstable-samples',
    'deadband',
    'updated',
    'selected',
    'deadline',
    'timeout',
    'aborted',
    'disconnected',
    'expired',
    'wall-monotonic-mismatch',
    'server-stamps-reversed',
    'server-hold-exceeds-round-trip',
    'generation',
    'confirmed',
    'candidate',
    'complete',
    'cancelled',
    // A READY round waiting past a slow best for its own requests already out.
    'waiting',
  ]),
};
const DETAIL_FIELDS = [...Object.keys(CATEGORIES), ...METRIC_FIELDS];

const ring = createObservationRing<StartObservation>(512);

export function recordProStartObservation(
  kind: string,
  detail: Record<string, ObservationValue>,
): void {
  if (!KINDS.has(kind) || !detail || typeof detail !== 'object') return;
  ring.push(createStartObservation(kind, detail, CATEGORIES, DETAIL_FIELDS));
}

/** Return detached primitive-only records; callers cannot mutate the ring. */
export function getProStartObservations(): StartObservation[] {
  return copyStartObservations(ring);
}

/** Clear at session boundaries or recorder disposal, never per sample. */
export function resetProStartObservations(): void {
  ring.clear();
}
