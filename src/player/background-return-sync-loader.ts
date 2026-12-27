/**
 * Loads the background-return Sync step (background-return-sync.ts). The step
 * only runs after a return, so it stays out of the initial bundle. Its file is
 * installed with the app shell, but a page that has no installed copy (a first
 * visit, a cleared cache) asks the network for it at the moment a phone wakes
 * up, when the connection is often not back yet. A load that failed is
 * therefore tried again on the return chain's own retry schedule, and at once
 * when the browser reports that the network came back.
 */

import { isBrowserReportedOffline } from '../core/browser-offline.ts';
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { delay } from '../core/timers.ts';
import { getRoomContext } from '../rooms/authority.ts';
import { LOCAL_OUTPUT_REALIGN_RETRY_MS } from '../youtube/constants.ts';
import { isLocalFilePaused } from './_state.ts';

type BackgroundReturnSyncModule = typeof import('./background-return-sync.ts');
type BackgroundReturnSyncContext = Parameters<
  BackgroundReturnSyncModule['runBackgroundReturnSync']
>[0];

/** Waits for the browser's next report of a network, at most `delayMs` if given. */
function waitForNetwork(delayMs?: number): Promise<void> {
  return new Promise((resolve) => {
    const settle = (): void => {
      window.removeEventListener('online', settle);
      resolve();
    };
    window.addEventListener('online', settle);
    if (delayMs !== undefined) delay(delayMs).then(settle, settle);
  });
}

/**
 * Resolves null when `isWanted` turned false before the step was there. When
 * the schedule is used up it waits for the network of a browser that reports
 * none, and otherwise rejects with the last failure. `onWait` is called when a
 * load failed and waits for its retry.
 */
export async function loadBackgroundReturnSync(
  isWanted: () => boolean,
  onWait?: () => void,
): Promise<BackgroundReturnSyncModule | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const step = await import('./background-return-sync.ts');
      return isWanted() ? step : null;
    } catch (error) {
      const delayMs = LOCAL_OUTPUT_REALIGN_RETRY_MS[attempt];
      if (delayMs === undefined && !isBrowserReportedOffline()) throw error;
      log.warn('[BackgroundReturnSync] Load failed; trying again', error);
      onWait?.();
      await waitForNetwork(delayMs);
      if (delayMs === undefined) attempt = -1;
      if (!isWanted()) return null;
    }
  }
}

// A newer return runs its own Sync, so it ends an older one's wait.
let latestReturn = 0;

/**
 * Whether this return's Sync is still wanted: no newer return, the same room
 * and connection, and no pause by the participant on this device since.
 */
function watchReturn(): { isWanted: () => boolean; dispose: () => void } {
  const thisReturn = ++latestReturn;
  const { kind, roomId, epoch } = getRoomContext();
  const hostConn = getState('network.hostConn');
  const wasFilePaused = isLocalFilePaused();
  let youtubePaused = false;
  const stopWatching = [
    bus.on('youtube:set-local-paused', (paused) => {
      youtubePaused = paused;
    }),
    bus.on('youtube:pro-listener-visible-pause', () => {
      youtubePaused = true;
    }),
  ];
  return {
    isWanted: () => {
      const room = getRoomContext();
      return (
        thisReturn === latestReturn &&
        getState('setup.sessionStarted') &&
        room.kind === kind &&
        room.roomId === roomId &&
        room.epoch === epoch &&
        getState('network.hostConn') === hostConn &&
        !youtubePaused &&
        (wasFilePaused || !isLocalFilePaused())
      );
    },
    dispose: () => stopWatching.forEach((stop) => stop()),
  };
}

/**
 * Run the Sync of the return that just happened. Resolves once it ran or its
 * first load failed: the retries never hold the return's recovery, whose
 * warning and next return wait for this. `readContext` is read when the step
 * runs, so a recovery dialog that opened meanwhile still owns the file output.
 */
export function syncRoomOnBackgroundReturn(
  readContext: () => BackgroundReturnSyncContext,
): Promise<void> {
  const { isWanted, dispose } = watchReturn();
  return new Promise((release) => {
    loadBackgroundReturnSync(isWanted, release)
      .then((step) => {
        step?.runBackgroundReturnSync(readContext());
      })
      .catch((error: unknown) => {
        log.warn('[BackgroundReturnSync] The Sync of this return did not run', error);
      })
      .finally(() => {
        dispose();
        release();
      });
  });
}
