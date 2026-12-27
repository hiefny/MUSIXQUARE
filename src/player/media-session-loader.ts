/** Shared optional Media Session boundary for both room and guided-demo playback. */

import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';

let mediaSessionFlight: Promise<void> | null = null;
let stopRetrying: (() => void) | null = null;

/**
 * Load the module again when playback starts, the track changes or the network
 * returns. Its late initialization fills in the current track and state.
 */
function retryOnNextChance(): void {
  if (stopRetrying) return;
  const retry = (): void => {
    prepareMediaSession().catch((error: unknown) => {
      log.warn('[MediaSession] Optional retry failed', error);
    });
  };
  const subscriptions = [
    bus.on('state:playback.activity', (activity) => {
      if (activity === 'playing') retry();
    }),
    bus.on('state:player.currentTrackMeta', retry),
  ];
  window.addEventListener('online', retry);
  stopRetrying = () => {
    for (const unsubscribe of subscriptions) unsubscribe();
    window.removeEventListener('online', retry);
    stopRetrying = null;
  };
}

export function prepareMediaSession(): Promise<void> {
  mediaSessionFlight ??= import('./media-session.ts')
    .then(
      ({ initMediaSession }) => {
        stopRetrying?.();
        initMediaSession();
      },
      (error: unknown) => {
        // Only the load is tried again: the handlers are installed once.
        mediaSessionFlight = null;
        retryOnNextChance();
        throw error;
      },
    )
    .catch((error: unknown) => {
      // Media Session is an optional OS integration. Preserve playback when a
      // browser implementation or its deferred chunk is unavailable.
      log.warn('[MediaSession] Optional initialization failed', error);
    });
  return mediaSessionFlight;
}
