import { MSG } from '../core/constants.ts';
import { bus } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { safeSend } from '../network/peer.ts';
import { hasRoomCapability } from '../rooms/authority.ts';
import { showRoomCapabilityRequired } from '../rooms/permission-feedback.ts';
import type { QueueItemId } from '../types/index.ts';
import { getQueueItemById } from './queue-model.ts';
import { beginProRoomTrackChangeIntent } from './track-change-intent.ts';

function canSelect(queueItemId: QueueItemId): boolean {
  if (!getQueueItemById(queueItemId)) return false;
  if (hasRoomCapability('playback.control')) return true;
  showRoomCapabilityRequired('playback.control');
  return false;
}

// Row clicks, browser commands and hardware Play share this request boundary.
// An operator requests a change and waits for the host's authoritative selection.
export function playQueueItem(queueItemId: QueueItemId): boolean {
  if (!canSelect(queueItemId)) return false;
  const hostConn = getState('network.hostConn');
  if (!hostConn) {
    bus.emit('playlist:play-track', queueItemId, undefined, { explicitPlaybackIntent: true });
    return true;
  }
  if (!safeSend(hostConn, { type: MSG.REQUEST_TRACK_CHANGE, queueItemId })) return false;
  const room = getState('room.context');
  if (room.kind === 'pro' && room.role === 'member') beginProRoomTrackChangeIntent(queueItemId);
  return true;
}

export function seekSubItem(queueItemId: QueueItemId, subIndex: number): boolean {
  if (!Number.isSafeInteger(subIndex) || subIndex < 0 || !canSelect(queueItemId)) return false;
  const hostConn = getState('network.hostConn');
  if (hostConn) {
    return safeSend(hostConn, {
      type: MSG.REQUEST_YOUTUBE_SUB_SEEK,
      queueItemId,
      subIdx: subIndex,
    });
  }
  const isCurrent = queueItemId === getState('playlist.currentQueueItemId');
  bus.emit('youtube:sub-seek', queueItemId, subIndex, isCurrent);
  return true;
}
