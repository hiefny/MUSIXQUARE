/** Document-scoped ESM failures that require a real page reload to recover. */

import { isBrowserReportedOffline } from './browser-offline.ts';
import { bus } from './events.ts';
import type { LazyFeatureName } from '../types/index.ts';

const FAILURE_MESSAGES: Readonly<Record<LazyFeatureName, string>> = {
  announcement: 'ANNOUNCEMENT_LOAD_FAILED_RELOAD_REQUIRED',
  connect: 'CONNECT_RUNTIME_LOAD_FAILED_RELOAD_REQUIRED',
  'debug-console': 'DEBUG_CONSOLE_LOAD_FAILED_RELOAD_REQUIRED',
  'large-audio': 'LARGE_AUDIO_ENGINE_LOAD_FAILED_RELOAD_REQUIRED',
  'playlist-dialog': 'PLAYLIST_DIALOG_LOAD_FAILED_RELOAD_REQUIRED',
  'playlist-edit': 'PLAYLIST_EDIT_LOAD_FAILED_RELOAD_REQUIRED',
  'pro-room': 'PRO_ROOM_RUNTIME_LOAD_FAILED_RELOAD_REQUIRED',
  'qr-scanner': 'QR_SCANNER_LOAD_FAILED_RELOAD_REQUIRED',
  'room-session': 'ROOM_SESSION_FEATURE_LOAD_FAILED_RELOAD_REQUIRED',
  screensaver: 'SCREENSAVER_LOAD_FAILED_RELOAD_REQUIRED',
  'visualizer-spectrum': 'VISUALIZER_SPECTRUM_LOAD_FAILED_RELOAD_REQUIRED',
};

class LazyFeatureLoadError extends Error {
  override readonly name = 'LazyFeatureLoadError';
  /**
   * Whether the browser reported no network when the feature failed. A chunk
   * that could not be fetched offline was not removed by an update, so its
   * guidance names the network. Most loaders wrap their failure once and
   * latch it for the document, so this stays the record of that moment: a
   * failure from offline still names the network after the network returns,
   * and one from online keeps the update copy when a later trigger meets it
   * offline. A stale offline report gives a removed chunk the network copy
   * too; Refresh is offered either way. A loader that the person's next press
   * starts again wraps each failure anew.
   */
  readonly whileOffline = isBrowserReportedOffline();

  constructor(
    readonly feature: LazyFeatureName,
    cause: unknown,
  ) {
    super(FAILURE_MESSAGES[feature]);
    // Chromium 79 ignores ErrorOptions. Own the standard field explicitly so
    // failure diagnostics and recursive classification retain the root cause.
    Object.defineProperty(this, 'cause', {
      configurable: true,
      value: cause,
    });
  }
}

export function createLazyFeatureLoadError(feature: LazyFeatureName, cause: unknown): Error {
  return new LazyFeatureLoadError(feature, cause);
}

/**
 * The loader of a feature that rooms start by themselves. A failed ESM
 * evaluation may remain cached for this document, so a failure is terminal and
 * is reported for a real reload instead of a fake same-specifier retry. The
 * wrapper records whether the browser reported a network at this moment, and
 * every later report carries that same record. The room's own triggers go on
 * after the person closed the reload dialog, so they report the failure once;
 * only `openedByPerson` reports it again.
 */
export function createLatchedFeatureLoader(
  feature: 'announcement' | 'connect',
  load: () => Promise<void>,
): (openedByPerson?: boolean) => void {
  let loading: Promise<void> | null = null;
  let failure: Error | null = null;
  return (openedByPerson = false) => {
    if (failure) {
      if (openedByPerson) bus.emit('app:lazy-feature-load-failed', feature, failure);
      return;
    }
    loading ??= load().catch((error: unknown) => {
      failure = createLazyFeatureLoadError(feature, error);
      bus.emit('app:lazy-feature-load-failed', feature, failure);
    });
  };
}

/** The terminal error, found even after a boundary wraps it as `cause`. */
function findLazyFeatureLoadError(error: unknown): LazyFeatureLoadError | null {
  const seen = new Set<object>();
  let current = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    if (current instanceof LazyFeatureLoadError) return current;
    seen.add(current);
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/** Recognize the terminal error even after a boundary wraps it as `cause`. */
export function isLazyFeatureLoadError(error: unknown): boolean {
  return findLazyFeatureLoadError(error) !== null;
}

/**
 * Whether a feature failure happened while the browser reported no network,
 * so its guidance names the network instead of an update. A terminal error
 * answers with the record of the moment it failed. An error that no loader
 * wrapped is never latched, so the moment it is handled is the one to read.
 */
export function wasOfflineLazyFeatureFailure(error: unknown): boolean {
  return findLazyFeatureLoadError(error)?.whileOffline ?? isBrowserReportedOffline();
}
