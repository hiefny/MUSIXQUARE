import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import type { QueueItemId } from '../types/index.ts';

/**
 * Whether this device already said that the current track could not be loaded.
 *
 * A PRO room starts the current track again on every heartbeat (RO-29) until
 * this device has it. That retry recovers the device and goes on, but only the
 * first failure of a track is told: the retries stay quiet until the track
 * plays here, another track is selected, or the person uses a playback control.
 */
let noticedQueueItemId: QueueItemId | null = null;
let stopWatchingSelection: (() => void) | null = null;

export function forgetTrackLoadFailureNotice(): void {
  noticedQueueItemId = null;
  stopWatchingSelection?.();
  stopWatchingSelection = null;
}

/** True while the automatic retries of this track have to stay quiet. */
export function isTrackLoadFailureNoticed(queueItemId: QueueItemId | null): boolean {
  return (
    queueItemId !== null &&
    queueItemId === noticedQueueItemId &&
    getState('room.context').kind === 'pro'
  );
}

/** True when this failure has to be told. Only a PRO room retries by itself. */
export function claimTrackLoadFailureNotice(queueItemId: QueueItemId | null): boolean {
  if (queueItemId === null || getState('room.context').kind !== 'pro') return true;
  if (noticedQueueItemId === queueItemId) return false;
  forgetTrackLoadFailureNotice();
  noticedQueueItemId = queueItemId;
  // A failed load may clear the selection before the retry sets it again.
  stopWatchingSelection = bus.on('state:playlist.currentQueueItemId', () => {
    const selected = getState('playlist.currentQueueItemId');
    if (selected !== null && selected !== noticedQueueItemId) forgetTrackLoadFailureNotice();
  });
  return true;
}
