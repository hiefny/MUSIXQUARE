/** Terminal decoder rejection is device-local for guests and PRO participants. */
import { announceSystemMessageLocally, broadcastSystemMessage } from '../chat/protocol.ts';
import { MSG } from '../core/constants.ts';
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { setManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import { cancelPreloadTransfer } from '../storage/preload.ts';
import { cancelOutgoingFileTransfers } from '../storage/transfer.ts';
import { showToast } from '../ui/toast.ts';
import { transition } from './lifecycle.ts';
import { setPlaybackIdle, setPlaybackTrackMeta } from './ownership.ts';
import { loadPlaylistModule } from './playlist-loader.ts';
import { endLaterRounds } from './playlist-video-order.ts';
import { getPreviousWalkOrigin } from './previous-walk.ts';
import { getState, setState } from '../core/state.ts';
import { broadcast, sendToHost } from '../network/peer.ts';
import { routeProPlaybackCommand } from '../pro-room/playback-authority-hooks.ts';
import type { QueueItemId } from '../types/index.ts';
import {
  getTrackKeyFromItem,
  getCurrentLoadEpoch,
  isCurrentLoadEpoch,
  isPausedFileLoad,
  runAutomaticLoad,
  clearFailedTracks,
  forgetFailedTracksOnce,
  setCurrentAudioBuffer,
  isTrackFailed,
  isTrackFormatRefused,
  isTrackRetried,
  markTrackFailed,
  setPendingPlayTime,
  setPendingRecoveryTarget,
} from './_state.ts';
import {
  getQueueItemById,
  getCurrentQueueItemId,
  findQueueItemIndex,
  selectQueueItemById,
} from './queue-model.ts';

export function markDeviceTrackUnavailable(queueItemId: QueueItemId): void {
  // A terminal device-local rejection owns neither the failed occurrence's
  // pending position nor its recovery target. Keeping either would let a
  // PREPARE-lost successor inherit stale playback intent.
  setPendingPlayTime(undefined);
  setPendingRecoveryTarget(null);
  const key = getTrackKeyFromItem(getQueueItemById(queueItemId));
  if (isTrackFailed(key)) return;
  markTrackFailed(key);
  announceSystemMessageLocally('chat.device_track_unavailable_system_message');
  // The later try failed too, so only a new visit to the room tries it again.
  if (isTrackFormatRefused(key)) showToast(t('error.long_file_format'));
  else if (isTrackRetried(key)) showToast(t('toast.track_unplayable_here'));
  if (getState('room.context').kind !== 'pro') {
    sendToHost({ type: MSG.GUEST_DECODE_FAILED, queueItemId });
    return;
  }
  // The server passes the track over once no device in the room can open it.
  routeProPlaybackCommand({
    kind: 'unavailable',
    queueItemId,
    positionSeconds: 0,
    observedPositionSeconds: 0,
    durationSeconds: null,
    mediaKind: 'file',
  });
}

/**
 * A failure can be the device's and not the file's: a guest or a PRO participant
 * tries a row once more when the room returns to it. While the row stays
 * selected, seeks, resumes and heartbeats must not fetch or decode it again. A
 * Standard host keeps its marks, which its own advance reads.
 */
export function initFailedTrackRetry(): void {
  bus.on('state:playlist.currentQueueItemId', () => {
    if (!getState('network.hostConn') && getState('room.context').kind !== 'pro') return;
    forgetFailedTracksOnce(getTrackKeyFromItem(getQueueItemById(getCurrentQueueItemId())));
  });
}

/** Select nothing and stop everyone, like the end of the playlist, without its notice. */
function stopWithoutPlayableTrack(stopAllMedia: () => void, nothingPlayable = false): void {
  endLaterRounds();
  stopAllMedia();
  // This device can fail while participants still receive the file.
  cancelOutgoingFileTransfers();
  cancelPreloadTransfer();
  setCurrentAudioBuffer(null);
  setPlaybackTrackMeta(null);
  selectQueueItemById(null);
  setState('files.current', null);
  setState('player.pausedAt', 0);
  setPlaybackIdle();
  transition({ type: 'PAUSE', time: 0, queueItemId: null, endOfPlaylist: true });
  broadcast({
    type: MSG.PAUSE,
    time: 0,
    queueItemId: null,
    endOfPlaylist: true,
    ...(nothingPlayable ? { nothingPlayable } : {}),
    reason: 'end-of-playlist',
  });
}

/**
 * Mark the track that could not be played and walk to the next playable one, in
 * the order of Next. When none is left, the local player returns to IDLE rather
 * than leaving the UI stuck.
 *
 * The caller must own local playback authority: Standard-room guests and all PRO
 * participants keep a failure on the device (markDeviceTrackUnavailable).
 */
export function markFailedAndAdvance(
  failedQueueItemId: QueueItemId,
  stopAllMedia: () => void,
): void {
  const failedItem = getQueueItemById(failedQueueItemId);
  if (!failedItem || getCurrentQueueItemId() !== failedQueueItemId) return;

  const failedKey = getTrackKeyFromItem(failedItem);
  markTrackFailed(failedKey);

  const playlist = getState('playlist.items') || [];
  const playableCount = playlist.reduce(
    (count, item) => count + (isTrackFailed(getTrackKeyFromItem(item)) ? 0 : 1),
    0,
  );
  if (playableCount === 0) {
    // The reason for a refused format says more than this one; it stays on screen.
    if (!isTrackFormatRefused(failedKey)) showToast(t('error.all_tracks_failed'));
    clearFailedTracks();
    stopWithoutPlayableTrack(stopAllMedia, true);
    return;
  }

  const advanceEpoch = getCurrentLoadEpoch();
  setManagedTimer(
    'decode-fail-advance',
    () => {
      if (
        !isCurrentLoadEpoch(advanceEpoch) ||
        getCurrentQueueItemId() !== failedQueueItemId ||
        !getQueueItemById(failedQueueItemId)
      ) {
        log.debug('[Decode] Skipping auto-advance because queue ownership changed');
        return;
      }

      void loadPlaylistModule()
        .then(({ getShuffleNextPlayableQueueItemId, playPreviousPastFailure, playTrack }) => {
          const livePlaylist = getState('playlist.items') || [];
          const failedIndex = findQueueItemIndex(failedQueueItemId, livePlaylist);
          if (failedIndex < 0 || getCurrentQueueItemId() !== failedQueueItemId) return;

          const startPaused = isPausedFileLoad(advanceEpoch);
          if (
            getPreviousWalkOrigin(failedQueueItemId) !== undefined &&
            runAutomaticLoad(() => playPreviousPastFailure({ startPaused }))
          ) {
            return;
          }

          const isGoodCandidate = (queueItemId: QueueItemId): boolean => {
            const item = getQueueItemById(queueItemId, livePlaylist);
            return (
              !!item &&
              queueItemId !== failedQueueItemId &&
              !isTrackFailed(getTrackKeyFromItem(item))
            );
          };

          // The order decides, as for Next. The preload passes over YouTube rows,
          // so its choice can lie behind the next track; playTrack() uses the
          // prepared file when this row is the one it was prepared for.
          let targetQueueItemId: QueueItemId | null = null;
          if (getState('playlist.isShuffle')) {
            targetQueueItemId = getShuffleNextPlayableQueueItemId((queueItemId) =>
              isGoodCandidate(queueItemId),
            );
          } else {
            const repeatMode = getState('playlist.repeatMode');
            const maxProbe =
              repeatMode === 1 ? livePlaylist.length : livePlaylist.length - 1 - failedIndex;
            for (let probe = 1; probe <= maxProbe; probe++) {
              const candidate = livePlaylist[(failedIndex + probe) % livePlaylist.length];
              if (candidate && isGoodCandidate(candidate.queueItemId)) {
                targetQueueItemId = candidate.queueItemId;
                break;
              }
            }
          }

          if (targetQueueItemId) {
            broadcastSystemMessage('chat.decode_skip_system_message');
            return runAutomaticLoad(() =>
              playTrack(targetQueueItemId, undefined, { queueStep: 'next', startPaused }),
            );
          }
          // The reason the track did not play stays on screen: the rows after it
          // are broken too, or there are none.
          log.debug('[Decode] No playable track follows the failed one');
          stopWithoutPlayableTrack(stopAllMedia);
          return undefined;
        })
        .catch((error) => {
          log.warn('[Decode] Failed to load the playlist for decode-failure recovery:', error);
          showToast(t('error.network_generic'));
        });
    },
    600,
  );
}
