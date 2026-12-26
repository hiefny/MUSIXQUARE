import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import type { QueueItemId } from '../types/index.ts';

/**
 * Whether this device already said that the current track could not be loaded.
 *
 * A PRO room starts the current track again on every heartbeat (RO-29) until
 * this device has it, and a guest of a Standard room asks its player for the
 * host's video in the same way. That retry recovers the device and goes on, but
 * only the first failure of a track, or of one video of a playlist, is told: the
 * retries stay quiet until the track plays here, another one is selected, or the
 * person uses a playback control.
 */
let noticed: { readonly queueItemId: QueueItemId; readonly subIndex: number } | null = null;
let stopWatching: (() => void) | null = null;

/** Only a Standard host starts a track for the whole room, so its failures are always told. */
function followsRoomPlayback(): boolean {
  return getState('room.context').kind === 'pro' || getState('network.hostConn') !== null;
}

export function forgetTrackLoadFailureNotice(): void {
  noticed = null;
  stopWatching?.();
  stopWatching = null;
}

/** True while the automatic retries of this track have to stay quiet. */
export function isTrackLoadFailureNoticed(queueItemId: QueueItemId | null): boolean {
  return queueItemId !== null && queueItemId === noticed?.queueItemId && followsRoomPlayback();
}

/** True when this failure has to be told. */
export function claimTrackLoadFailureNotice(queueItemId: QueueItemId | null): boolean {
  if (queueItemId === null || !followsRoomPlayback()) return true;
  // -1 and 0 both stand for a video outside a playlist.
  const subIndex = Math.max(0, getState('youtube.currentSubIndex'));
  if (noticed?.queueItemId === queueItemId && noticed.subIndex === subIndex) return false;
  forgetTrackLoadFailureNotice();
  noticed = { queueItemId, subIndex };
  // A failed load may clear the selection before the retry sets it again.
  const stopSelection = bus.on('state:playlist.currentQueueItemId', () => {
    const selected = getState('playlist.currentQueueItemId');
    if (selected !== null && selected !== noticed?.queueItemId) forgetTrackLoadFailureNotice();
  });
  // The next room, or the same one joined again, tells it anew.
  const stopRoom = bus.on('state:network.hostConn', () => {
    if (getState('network.hostConn') === null) forgetTrackLoadFailureNotice();
  });
  stopWatching = () => {
    stopSelection();
    stopRoom();
  };
  return true;
}
