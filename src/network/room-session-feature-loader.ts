/**
 * Load the listener graph that is only meaningful once a room transport is
 * about to exist. The shared promise makes concurrent standard and PRO entry
 * callers converge on one fail-closed module evaluation.
 */

import { bus } from '../core/events.ts';
import { createLazyFeatureLoadError } from '../core/lazy-feature-failure.ts';
import { raceWithAbortSignal } from '../core/request-lifetime.ts';
import { prepareSyncFlightRecorder } from '../diagnostics/sync-flight-recorder-loader.ts';

let loadFlight: Promise<void> | null = null;
let loadFailure: Error | null = null;

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Room session setup cancelled', 'AbortError');
}

export function prepareRoomSessionFeatures(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortReason(signal));
  if (loadFailure) bus.emit('app:lazy-feature-load-failed', 'room-session', loadFailure);

  loadFlight ??= Promise.all([
    import('./room-session-feature-runtime.ts'),
    prepareSyncFlightRecorder(),
  ])
    .then(() => undefined)
    .catch((cause: unknown) => {
      // Browsers may cache a failed ESM fetch/evaluation for this document.
      // Keep one terminal rejection instead of presenting a retry button that
      // cannot actually re-evaluate the same specifier; the app offers reload.
      const error = createLazyFeatureLoadError('room-session', cause);
      loadFailure = error;
      bus.emit('app:lazy-feature-load-failed', 'room-session', error);
      throw error;
    });
  return signal ? raceWithAbortSignal(loadFlight, signal, undefined, abortReason) : loadFlight;
}
