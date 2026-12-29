/**
 * Endpoint-local YouTube time conversion for PRO and the Standard host.
 *
 * Manual and automatic speaker compensation move only the local iframe.
 * PRO server frames and Standard host messages retain the common room time.
 */

import { clampManualSyncOffset } from '../core/constants.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, getManagedTimer } from '../core/timers.ts';
import { getRoomContext, isActiveStandardRoomCoordinator } from '../rooms/authority.ts';
import { getProRoomLocalPlaybackTimelineGeneration } from '../pro-room/local-playback-timeline.ts';
import { STANDARD_HOST_MANUAL_OFFSET_END_GUARD_SEC } from './constants.ts';
import { getCurrentSessionId } from './_state.ts';

export const PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER = 'yt-pro-coordinator-local-nudge';
export const STANDARD_HOST_YOUTUBE_END_HOLD_TIMER = 'yt-standard-host-output-end-hold';

interface ProCoordinatorYouTubeTarget {
  canonicalTime: number;
  localTime: number;
  requestedOffset: number;
  effectiveOffset: number;
}

interface ProCoordinatorYouTubeNudgeAnchor {
  canonicalTime: number;
  capturedAtMs: number;
  playing: boolean;
}

let _nudgeAnchor: ProCoordinatorYouTubeNudgeAnchor | null = null;
let _scheduledStartTimeline: (() => number | null) | null = null;
let standardHostLocalStartTimeline: (() => number | null) | null = null;
let standardHostAutomaticOffset: { identity: string; seconds: number } | null = null;
let standardHostEndHold: {
  identity: string;
  canonicalTime: number;
  duration: number;
  startedAtMs: number;
  isCurrent: () => boolean;
} | null = null;

function standardHostOccurrenceIdentity(): string | null {
  if (!isStandardHostYouTubeManualOffsetEndpoint()) return null;
  return JSON.stringify([
    getCurrentSessionId(),
    getState('network.sessionCode'),
    getState('playlist.currentQueueItemId'),
    getState('youtube.currentSubIndex'),
  ]);
}

/** Record only output compensation actually applied by the current host start. */
export function recordStandardHostYouTubeAutomaticOffset(seconds: number): void {
  const identity = standardHostOccurrenceIdentity();
  standardHostAutomaticOffset = identity
    ? { identity, seconds: Number.isFinite(seconds) ? seconds : 0 }
    : null;
}

export function getStandardHostYouTubeAutomaticOffset(): number {
  return standardHostAutomaticOffset?.identity === standardHostOccurrenceIdentity()
    ? (standardHostAutomaticOffset?.seconds ?? 0)
    : 0;
}

export function clearStandardHostYouTubeEndHold(): void {
  standardHostEndHold = null;
  clearManagedTimer(STANDARD_HOST_YOUTUBE_END_HOLD_TIMER);
}

/** Keep room time advancing while this compensated speaker drains its final audio. */
export function beginStandardHostYouTubeEndHold(
  canonicalTime: number,
  duration: number,
  isCurrent: () => boolean,
): void {
  const identity = standardHostOccurrenceIdentity();
  standardHostEndHold = identity
    ? { identity, canonicalTime, duration, startedAtMs: performance.now(), isCurrent }
    : null;
}

function readStandardHostEndHoldTime(): number | null {
  const hold = standardHostEndHold;
  if (!hold) return null;
  if (hold.identity !== standardHostOccurrenceIdentity() || !hold.isCurrent()) {
    standardHostEndHold = null;
    return null;
  }
  return clampYouTubeTime(
    hold.canonicalTime + Math.max(0, performance.now() - hold.startedAtMs) / 1000,
    hold.duration,
  );
}

export function isStandardHostYouTubeEndHoldActive(): boolean {
  return readStandardHostEndHoldTime() !== null;
}

/** The Standard start owner supplies room time while its own speaker waits. */
export function setYouTubeScheduledStartTimelineReader(reader: () => number | null): void {
  _scheduledStartTimeline = reader;
}

/**
 * The Standard host's local start wait (player.ts's
 * beginStandardHostLocalStart) installs its room-time reader before it pauses
 * the speaker, and ends it with null just before the release plays or when
 * the wait retires.
 */
export function setStandardHostYouTubeLocalStartTimelineReader(
  reader: (() => number | null) | null,
): void {
  standardHostLocalStartTimeline = reader;
}

/**
 * Whether the legacy rendezvous holds this Standard host's speaker for its
 * local start. Only the legacy hold answers: a zero-start run's scheduled
 * start is not a pending local start here, so a BUFFERING or PAUSED in the
 * run's 'starting' phase and a real headset Pause in its calibration window
 * still reach the ordinary state path and the native-control authority.
 */
export function isStandardHostYouTubeLocalStartPending(): boolean {
  return isStandardHostYouTubeManualOffsetEndpoint() && standardHostLocalStartTimeline?.() != null;
}

/**
 * The room time a Standard host's start owner holds while its own speaker
 * waits: the legacy rendezvous's local start, any answer (the caller clamps
 * it, so one that is not finite reads 0), else the zero-start run's
 * scheduled start when finite, else null. Each reader is asked at most once,
 * the legacy one first. Only toCanonicalYouTubeTime reads it.
 */
function readStandardHostYouTubePendingStart(): number | null {
  const localStartTime = standardHostLocalStartTimeline?.();
  if (localStartTime !== null && localStartTime !== undefined) return localStartTime;
  const scheduledTime = _scheduledStartTimeline?.();
  return scheduledTime !== null && scheduledTime !== undefined && Number.isFinite(scheduledTime)
    ? scheduledTime
    : null;
}

/** Keep a time inside the video. A `duration` that is not above 0 has no end: a live, or not known yet. */
export function clampYouTubeTime(time: number, duration: number): number {
  if (!Number.isFinite(time)) return 0;
  if (Number.isFinite(duration) && duration > 0) {
    return Math.max(0, Math.min(time, duration));
  }
  return Math.max(0, time);
}

export function isProCoordinatorYouTubeEndpoint(): boolean {
  const room = getRoomContext();
  return room.kind === 'pro';
}

export function isStandardHostYouTubeManualOffsetEndpoint(): boolean {
  return getRoomContext().kind === 'standard' && isActiveStandardRoomCoordinator();
}

/**
 * Whether this browser has a room timeline that is independent from its local
 * iframe position. PRO always uses the server timeline; an active standard
 * host owns the legacy room timeline itself. In both cases a manual offset
 * must be removed again before any position is projected to the room.
 */
export function isCanonicalYouTubeManualOffsetEndpoint(): boolean {
  return isProCoordinatorYouTubeEndpoint() || isStandardHostYouTubeManualOffsetEndpoint();
}

/** Room and lifecycle fence shared by debounce admission and physical verification. */
export function getYouTubeManualOffsetEndpointIdentity(): string | null {
  const room = getRoomContext();
  if (room.kind === 'pro') {
    return `pro:${room.roomId ?? ''}:${room.epoch}:${getProRoomLocalPlaybackTimelineGeneration()}`;
  }
  if (!isStandardHostYouTubeManualOffsetEndpoint()) return null;
  return `standard-host:${getState('network.sessionCode')}:${room.roomId ?? ''}:${room.epoch}`;
}

/**
 * A standard host's iframe still owns native ENDED and playlist transitions.
 * Neutralize its local delta before either the physical iframe or canonical
 * room clock reaches that boundary, keeping the two end owners coincident.
 */
export function shouldNeutralizeStandardHostYouTubeOffsetAtEnd(
  localTime: number,
  canonicalTime: number,
  duration: number,
  effectiveOffset: number,
  automaticOffset = getStandardHostYouTubeAutomaticOffset(),
): boolean {
  if (!isStandardHostYouTubeManualOffsetEndpoint()) return false;
  if (!Number.isFinite(duration) || duration <= 0) return false;
  if (!Number.isFinite(effectiveOffset)) return false;
  // Fixed output compensation belongs to this speaker, not the user's manual
  // nudge. Its early physical ENDED is held until the canonical boundary.
  const manualResidual = effectiveOffset - automaticOffset;
  if (Math.abs(manualResidual) < 0.0005) return false;
  const localRemaining = duration - clampYouTubeTime(localTime, duration);
  const canonicalRemaining = duration - clampYouTubeTime(canonicalTime, duration);
  return (
    localRemaining <= STANDARD_HOST_MANUAL_OFFSET_END_GUARD_SEC ||
    canonicalRemaining <= STANDARD_HOST_MANUAL_OFFSET_END_GUARD_SEC
  );
}

function getEffectiveProCoordinatorYouTubeOffset(): number {
  if (!isCanonicalYouTubeManualOffsetEndpoint()) return 0;
  // The verified physical residual can exceed the input range by the time
  // spent buffering. Preserve it so local-to-room conversion stays continuous.
  const appliedOffset = getState('sync.youtubeCoordinatorAppliedOffset');
  return Number.isFinite(appliedOffset) ? appliedOffset : 0;
}

function readActiveNudgeAnchor(duration: number, nowMs = Date.now()): number | null {
  if (!_nudgeAnchor) return null;
  if (!getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)) {
    _nudgeAnchor = null;
    return null;
  }
  const elapsedSeconds = _nudgeAnchor.playing
    ? Math.max(0, nowMs - _nudgeAnchor.capturedAtMs) / 1000
    : 0;
  return clampYouTubeTime(_nudgeAnchor.canonicalTime + elapsedSeconds, duration);
}

/**
 * Freeze the room timeline while an iframe-local nudge settles. YouTube may
 * keep returning the pre-seek local position for a short time; without this
 * anchor, a rapid second click or play/pause action would mistake that stale
 * local value for a change to the room's canonical position.
 */
export function beginProCoordinatorYouTubeNudge(
  localTime: number,
  duration: number,
  playing: boolean,
  canonicalPosition?: number,
): number {
  const nowMs = Date.now();
  const existingAnchor = readActiveNudgeAnchor(duration, nowMs);
  const existingPlaying = _nudgeAnchor?.playing;
  const canonicalTime =
    canonicalPosition !== undefined
      ? clampYouTubeTime(canonicalPosition, duration)
      : (existingAnchor ??
        clampYouTubeTime(localTime - getEffectiveProCoordinatorYouTubeOffset(), duration));
  _nudgeAnchor = {
    canonicalTime,
    capturedAtMs: nowMs,
    playing:
      canonicalPosition !== undefined || existingAnchor === null
        ? playing
        : (existingPlaying ?? playing),
  };
  return canonicalTime;
}

export function clearProCoordinatorYouTubeNudgeAnchor(): void {
  _nudgeAnchor = null;
}

/**
 * Whether the room plays, while a running or just retired nudge still answers
 * for its position; null when none does. The nudge can rest the iframe itself.
 */
export function readProCoordinatorYouTubeNudgePlaying(): boolean | null {
  return readActiveNudgeAnchor(0) === null ? null : (_nudgeAnchor?.playing ?? null);
}

/** Rebase an active settling window after an explicit local play/pause state change. */
export function rebaseProCoordinatorYouTubeNudgeAnchor(
  canonicalTime: number,
  duration: number,
  playing: boolean,
): void {
  if (!isCanonicalYouTubeManualOffsetEndpoint()) return;
  if (!getManagedTimer(PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER)) return;
  _nudgeAnchor = {
    canonicalTime: clampYouTubeTime(canonicalTime, duration),
    capturedAtMs: Date.now(),
    playing,
  };
}

/** Convert an iframe-local position to the room timeline. */
export function toCanonicalYouTubeTime(localTime: number, duration = 0): number {
  if (!isCanonicalYouTubeManualOffsetEndpoint()) return localTime;
  if (isStandardHostYouTubeManualOffsetEndpoint()) {
    const heldTime = readStandardHostEndHoldTime();
    if (heldTime !== null) return clampYouTubeTime(heldTime, duration);
    const pendingStartTime = readStandardHostYouTubePendingStart();
    if (pendingStartTime !== null) return clampYouTubeTime(pendingStartTime, duration);
  }
  const anchoredTime = readActiveNudgeAnchor(duration);
  if (anchoredTime !== null) return anchoredTime;
  return clampYouTubeTime(localTime - getEffectiveProCoordinatorYouTubeOffset(), duration);
}

/**
 * Resolve a canonical room position to this PRO participant's local iframe.
 * `effectiveOffset` intentionally reflects what can actually be applied at
 * the media boundaries, not merely what was requested.
 */
export function resolveProCoordinatorYouTubeTarget(
  canonicalTime: number,
  requestedOffset: number,
  duration = 0,
): ProCoordinatorYouTubeTarget {
  const canonical = clampYouTubeTime(canonicalTime, duration);
  const requested = clampManualSyncOffset(requestedOffset);
  const local = clampYouTubeTime(canonical + requested, duration);
  return {
    canonicalTime: canonical,
    localTime: local,
    requestedOffset: requested,
    effectiveOffset: local - canonical,
  };
}

/** A playing start may wait at zero instead of discarding a negative offset.
 * The returned effective delta belongs to the delayed release, not preparation.
 * Paused seeks continue to use resolveProCoordinatorYouTubeTarget.
 */
export function resolveYouTubePlaybackStartTarget(
  canonicalTime: number,
  requestedOffset: number,
  duration = 0,
): ProCoordinatorYouTubeTarget & { localStartDelayMs: number } {
  const target = resolveProCoordinatorYouTubeTarget(canonicalTime, requestedOffset, duration);
  const delaySeconds = Math.max(0, -(target.canonicalTime + target.requestedOffset));
  return {
    ...target,
    effectiveOffset: target.localTime - target.canonicalTime - delaySeconds,
    localStartDelayMs: delaySeconds * 1000,
  };
}

/** Where an iframe plays the manual target with its output lead added, inside the video. */
export function boundYouTubeOutputAwareTime(
  manual: ProCoordinatorYouTubeTarget,
  duration: number,
  outputSeconds: number,
): number {
  // The automatic part alone must never manufacture an exact ENDED seek.
  const ceiling = duration > 0 ? Math.max(manual.localTime, duration - 0.05) : Infinity;
  return Math.min(
    Math.max(0, manual.canonicalTime + manual.requestedOffset + outputSeconds),
    ceiling,
  );
}

/** Compose the bounded user setting with a separate, actually applied output lead. */
export function resolveYouTubeAudiblePlaybackTarget(
  canonicalTime: number,
  requestedOffset: number,
  duration: number,
  outputSeconds: number,
): ProCoordinatorYouTubeTarget & { automaticOffset: number; localStartDelayMs: number } {
  const manual = resolveProCoordinatorYouTubeTarget(canonicalTime, requestedOffset, duration);
  const rawTarget = manual.canonicalTime + manual.requestedOffset + outputSeconds;
  const localTime = boundYouTubeOutputAwareTime(manual, duration, outputSeconds);
  const localStartDelayMs = Math.max(0, -rawTarget * 1000);
  const effectiveOffset = localTime - manual.canonicalTime - localStartDelayMs / 1000;
  const manualEffectiveOffset =
    manual.effectiveOffset - Math.max(0, -(manual.canonicalTime + manual.requestedOffset));
  return {
    ...manual,
    localTime,
    effectiveOffset,
    automaticOffset: effectiveOffset - manualEffectiveOffset,
    localStartDelayMs,
  };
}
