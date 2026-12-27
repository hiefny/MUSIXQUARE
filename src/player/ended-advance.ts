/**
 * The start that waits after a track file ends by itself: of the next track, or
 * of the same one under repeat-one. The playlist arms it, and a command that
 * arrives in that gap takes its place.
 */
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { clearManagedTimer, getManagedTimer, setManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import { showToast } from '../ui/toast.ts';
import type { DataConnection } from '../types/index.ts';
import { loadPlaylistModule } from './playlist-loader.ts';

export function isNextTrackWaiting(): boolean {
  return getManagedTimer('ended-advance-next') !== null;
}

export function isEndedAdvanceWaiting(): boolean {
  return isNextTrackWaiting() || getManagedTimer('ended-advance-retry') !== null;
}

export function waitForEndedAdvance(
  name: 'ended-advance-next' | 'ended-advance-retry',
  start: () => void,
  delayMs: number,
): void {
  setManagedTimer(
    name,
    () => {
      try {
        start();
      } finally {
        bus.emit('player:ended-advance-changed');
      }
    },
    delayMs,
  );
}

/** Cancel the waiting start. True when there was one. */
export function cancelEndedAdvance(): boolean {
  if (!isEndedAdvanceWaiting()) return false;
  clearManagedTimer('ended-advance-retry');
  clearManagedTimer('ended-advance-next');
  bus.emit('player:ended-advance-changed');
  return true;
}

/**
 * Play in the gap means "go on now", not the ended track again. False when no
 * next track is waiting.
 */
export function advanceEndedTrackNow(
  shouldApply?: () => boolean,
  requestedBy?: DataConnection,
): boolean {
  if (!isNextTrackWaiting()) return false;
  void loadPlaylistModule()
    .then((mod) => {
      // The gap can be over by now, and another command can have taken its place.
      if (!isNextTrackWaiting() || shouldApply?.() === false) return;
      mod.playNextTrack({ requestedBy });
    })
    .catch((error) => {
      log.warn('[Play] Failed to advance the playlist after track end:', error);
      showToast(t('error.network_generic'));
    });
  return true;
}
