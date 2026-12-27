/**
 * MUSIXQUARE — YouTube Protocol Handlers
 *
 * Manages: Network message handlers for YouTube commands
 * (play, pause, toggle, sub-seek, playlist-info).
 */

import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { bus } from '../core/events.ts';
import { clearManagedTimer } from '../core/timers.ts';
import { safeSend } from '../network/peer.ts';
import { verifyOperator } from '../network/protocol.ts';
import { getYouTubePlayer, setLocalYouTubePaused, setYouTubeSubIndex } from './_state.ts';
import { adoptResidentYouTubeOccurrence, loadYouTubeVideo } from './iframe.ts';
import { isFreshYouTubeStart, readYouTubeLength } from './live-start.ts';
import { toCanonicalYouTubeTime } from './local-offset.ts';
import { playlistInfoMessages } from './queue-manifest.ts';
import { deferPastStandardHostManualOffset } from './standard-host-manual-offset-gate.ts';
import { getPlaylistVideoTitle } from './queue-manifest.ts';
import { rejoinHostYouTube } from './sync.ts';
import { cancelIncomingFileTransfer } from '../storage/transfer-receive.ts';
import { cancelRemoteShareWait } from '../share/remote-share.ts';
import {
  getPlaybackSelectionTrackMeta,
  isPlaybackModeYouTube,
  setPlaybackTrackMeta,
} from '../player/ownership.ts';
import { getSelectedPlaylistVideoIndex } from '../player/playlist-video-order.ts';
import {
  getCurrentQueueItemId,
  getQueueItemById,
  selectQueueItemById,
} from '../player/queue-model.ts';
import { refuseOperatorRequestDuringShare } from '../player/share-refusal.ts';
import type { DataConnection, QueueItemId } from '../types/index.ts';

export interface YouTubeAutoSyncOverrides {
  subIndex?: number;
  videoId?: string;
  skipSeek?: boolean;
  rendezvousDelayMs?: number;
  state?: number;
  /**
   * A start from the top, or a pause that holds one: a live broadcast goes to
   * its current point instead.
   */
  freshStart?: boolean;
}

interface YouTubeHandlerRuntimeHooks {
  /** Change the state stored for a load that is not ready yet; false without one. */
  applyToPendingYouTubeStart(playing: boolean): boolean;
  cancelYtAutoSync(): void;
  isStandardHostRoomPlaying(): boolean;
  scheduleYtAutoSync(targetTime: number, overrides?: YouTubeAutoSyncOverrides): void;
  /** Bring one device to the playing room without touching the others. */
  sendRoomPlaybackTo(conn: DataConnection, needsVideo: boolean): void;
  tryBeginYouTubeZeroStart(videoId: string, subIndex: number | null): boolean;
}

let runtimeHooks: YouTubeHandlerRuntimeHooks | null = null;

/** Bind player-owned commands without introducing a handlers -> player import cycle. */
export function configureYouTubeHandlerRuntimeHooks(next: YouTubeHandlerRuntimeHooks): void {
  runtimeHooks = next;
}

function requireRuntimeHooks(): YouTubeHandlerRuntimeHooks {
  if (!runtimeHooks) {
    throw new Error('[YouTube] Handler runtime used before player initialization.');
  }
  return runtimeHooks;
}

function scheduleYtAutoSync(targetTime: number, overrides?: YouTubeAutoSyncOverrides): void {
  const hooks = requireRuntimeHooks();
  if (overrides === undefined) hooks.scheduleYtAutoSync(targetTime);
  else hooks.scheduleYtAutoSync(targetTime, overrides);
}

function tryBeginYouTubeZeroStart(videoId: string, subIndex: number | null): boolean {
  return requireRuntimeHooks().tryBeginYouTubeZeroStart(videoId, subIndex);
}

// ─── Network Handlers ──────────────────────────────────────────────

export function handleYouTubePlay(data: Record<string, unknown>, conn?: DataConnection): void {
  // Drop YOUTUBE_PLAY frames not arriving via hostConn. Without this, a
  // malicious peer can send
  // {type:'youtube-play', videoId:'<attacker_id>', autoplay:true} — the
  // handler cancels in-flight file transfer, sets currentTrackMeta, and
  // calls loadYouTubeVideo() which forces the target into YouTube mode
  // playing arbitrary attacker-supplied content regardless of the target's
  // current mode.
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;

  const videoId = data.videoId as string | null;
  const playlistId = data.playlistId as string | null;
  const queueItemId = data.queueItemId as QueueItemId;
  const autoplay = data.autoplay as boolean | undefined;
  const subIndex = data.subIndex as number | undefined;

  if (!videoId && !playlistId) {
    log.warn('[YouTube] handleYouTubePlay: no videoId or playlistId');
    return;
  }

  // Protocol validation proves the ID shape and current host connection, not
  // membership in the accepted playlist. Reject an obsolete/wrong-kind
  // occurrence before retiring the current transfer or local playback intent.
  const playlistItem = getQueueItemById(queueItemId);
  if (!playlistItem || playlistItem.type !== 'youtube') {
    log.warn('[YouTube] Ignored play for an unknown queue item:', queueItemId);
    return;
  }

  setLocalYouTubePaused(false);

  // A new host command arrived — cancel any pending guest-ENDED fallback
  // from a prior track's ENDED event. Without this, the 5s fallback can
  // fire AFTER a new YOUTUBE_PLAY has already loaded the next track and
  // drop the guest out of YouTube mode on its own.
  clearManagedTimer('yt-guest-ended-fallback');

  // Cancel any in-flight file transfer before switching to YouTube mode.
  cancelInFlightTransfer();

  // Capture the physical iframe identity before selecting the new logical
  // queue occurrence. Distinct queue rows can intentionally resolve to the
  // same video, and a redundant cueVideoById(sameId) can race ZeroStart.
  const previousQueueItemId = getCurrentQueueItemId();
  const residentPlayer = getYouTubePlayer();
  const hadYouTubeOwnership = isPlaybackModeYouTube();
  let residentVideoId = '';
  try {
    residentVideoId = residentPlayer?.getVideoData?.()?.video_id || '';
  } catch {
    // An unreadable/rebuilding iframe falls through to the established load path.
  }

  // The ordered playlist snapshot must land first. queueItemId selects the
  // exact occurrence even if its position changed before this command.
  if (!selectQueueItemById(queueItemId)) return;
  setPlaybackTrackMeta(
    getPlaybackSelectionTrackMeta(playlistItem, getPlaylistVideoTitle(playlistItem, subIndex ?? 0)),
  );

  let finalVideoId = videoId;
  let finalPlaylistId = playlistId;

  // Early-guest fallback: if the host's payload only has a playlistId (no
  // videoId) and we have cached IDs for that playlist, short-circuit to
  // single-video mode. Without cached IDs we must fall through to the
  // native playlist engine to avoid error 150.
  if (!finalVideoId && finalPlaylistId) {
    const subMap = getState('youtube.subItemsMap') || {};
    const knownIds = subMap[finalPlaylistId]?.ids;
    if (knownIds && knownIds.length > 0) {
      finalVideoId = knownIds[0];
      finalPlaylistId = null;
    }
  }

  const reusesResidentOccurrence = Boolean(
    hadYouTubeOwnership &&
    previousQueueItemId &&
    previousQueueItemId !== queueItemId &&
    finalVideoId &&
    residentPlayer &&
    residentVideoId === finalVideoId,
  );

  if (reusesResidentOccurrence) {
    // This is a logical occurrence boundary, not a media replacement. Keep the
    // exact iframe/buffer resident so the following ZeroStart PREPARE can adopt
    // it via resident-reposition instead of racing a same-ID cue. The legacy
    // YOUTUBE_STATE path also carries the new queueItemId and seeks this same
    // resident to the authoritative target when ZeroStart is unavailable.
    requireRuntimeHooks().cancelYtAutoSync();
    adoptResidentYouTubeOccurrence(finalVideoId!);
    setYouTubeSubIndex(subIndex ?? 0);
    log.debug('[YouTube] Guest duplicate-video occurrence: retaining resident iframe');
  } else {
    // When we have a videoId, force playlistId to null so the iframe's native
    // playlist engine stays dormant — single-video mode only.
    loadYouTubeVideo(
      finalVideoId,
      finalVideoId ? null : finalPlaylistId,
      autoplay ?? false,
      subIndex ?? 0,
    );
  }

  // Ask for the list if it is still unknown here, and put its missing titles
  // first. The queue item has the durable playlist identity (the physical
  // command may have normalized it to null for single-video mode).
  if (playlistItem.playlistId) {
    bus.emit('youtube:populate-sub-items', playlistItem.playlistId, queueItemId);
  }
}

/**
 * Load the room's YouTube track again on a guest whose load failed, as if the
 * host had just started it. True when a load began: the guest plays nothing,
 * its current track is a YouTube one and the host still plays it.
 */
export function retryGuestYouTubeLoad(): boolean {
  const hostConn = getState('network.hostConn');
  const item = getQueueItemById(getCurrentQueueItemId());
  if (!hostConn?.open || getState('playback.mode') || item?.type !== 'youtube') return false;
  return rejoinHostYouTube((videoId, subIndex) =>
    handleYouTubePlay(
      { videoId, playlistId: item.playlistId, queueItemId: item.queueItemId, subIndex },
      hostConn,
    ),
  );
}

/**
 * Common guard for host-side request handlers: the host must be acting as host
 * (not a guest), and the incoming request must be from the designated operator.
 * Returns `true` if the handler should proceed, `false` otherwise (caller must
 * early-return). Rejection is logged with the request name for context.
 */
function guardHostRequest(
  data: Record<string, unknown>,
  conn: DataConnection,
  requestName: string,
  requireCurrent = true,
): boolean {
  if (getState('network.hostConn')) return false; // Guest — not our job
  if (!verifyOperator(conn, data)) {
    log.warn(`[YouTube] Rejected ${requestName} from non-OP: ${conn?.peer}`);
    return false;
  }
  if (requireCurrent && data.queueItemId !== getCurrentQueueItemId()) {
    log.warn(`[YouTube] Rejected stale ${requestName} for another queue item`);
    return false;
  }
  return true;
}

export function handleRequestYouTubePlay(
  data: Record<string, unknown>,
  conn: DataConnection,
): void {
  if (!guardHostRequest(data, conn, 'request-youtube-play')) return;
  if (refuseOperatorRequestDuringShare(conn)) return;
  if (deferPastStandardHostManualOffset(() => handleRequestYouTubePlay(data, conn), 'play')) return;

  if (!isPlaybackModeYouTube()) {
    // Nothing holds the selected video here: load and start it, as this
    // device's own Play does. The demo puts the room's video back itself.
    if (!getState('demo.active')) {
      const subIndex = getSelectedPlaylistVideoIndex();
      bus.emit('playlist:play-track', data.queueItemId as QueueItemId, subIndex, {
        explicitPlaybackIntent: true,
        ...(subIndex === undefined ? {} : { continuesVideoOrder: true }),
      });
    }
    return;
  }

  const hooks = requireRuntimeHooks();
  const needsVideo = data.needsVideo === true;
  const playing = hooks.isStandardHostRoomPlaying();
  // The room already plays: only the device that asked is brought in.
  if (playing || needsVideo) hooks.sendRoomPlaybackTo(conn, needsVideo);
  if (playing || hooks.applyToPendingYouTubeStart(true)) return;

  const player = getYouTubePlayer();
  if (player?.getCurrentTime) {
    const currentTime = toCanonicalYouTubeTime(
      player.getCurrentTime() || 0,
      readYouTubeLength(player),
    );
    const videoId = player.getVideoData?.()?.video_id || '';
    const freshStart = isFreshYouTubeStart(player, currentTime);
    if (
      freshStart &&
      tryBeginYouTubeZeroStart(videoId, getState('youtube.currentSubIndex') ?? null)
    ) {
      return;
    }
    scheduleYtAutoSync(currentTime, { freshStart });
  }
}

export function handleRequestYouTubePause(
  data: Record<string, unknown>,
  conn: DataConnection,
): void {
  if (!guardHostRequest(data, conn, 'request-youtube-pause')) return;
  if (refuseOperatorRequestDuringShare(conn)) return;
  if (deferPastStandardHostManualOffset(() => handleRequestYouTubePause(data, conn), 'pause'))
    return;
  if (requireRuntimeHooks().applyToPendingYouTubeStart(false)) return;

  const player = getYouTubePlayer();
  if (player?.pauseVideo) {
    const time = toCanonicalYouTubeTime(player.getCurrentTime?.() || 0, readYouTubeLength(player));
    scheduleYtAutoSync(time, { state: 2 });
  }
}

export function handleRequestYouTubeToggle(
  data: Record<string, unknown>,
  conn: DataConnection,
): void {
  if (!guardHostRequest(data, conn, 'request-youtube-toggle')) return;

  if (!getYouTubePlayer()) return;
  if (requireRuntimeHooks().isStandardHostRoomPlaying()) handleRequestYouTubePause(data, conn);
  else handleRequestYouTubePlay(data, conn);
}

export function handleRequestYouTubeSubSeek(
  data: Record<string, unknown>,
  conn: DataConnection,
): void {
  if (!guardHostRequest(data, conn, 'request-youtube-sub-seek', false)) return;
  if (refuseOperatorRequestDuringShare(conn)) return;
  if (deferPastStandardHostManualOffset(() => handleRequestYouTubeSubSeek(data, conn))) return;

  const subIdx = data.subIdx as number;
  const queueItemId = data.queueItemId as QueueItemId;
  const item = getQueueItemById(queueItemId);
  if (item?.type !== 'youtube' || !Number.isInteger(subIdx) || subIdx < 0) return;
  const isCurrent = queueItemId === getCurrentQueueItemId();
  const ids = item.playlistId ? getState('youtube.subItemsMap')?.[item.playlistId]?.ids : null;
  if (isCurrent && !ids?.[subIdx]) return;

  // Match local sub-row selection: the canonical load owns retained iframe
  // handoff, guest descriptors, and the subsequent zero-start/rendezvous.
  bus.emit('playlist:play-track', queueItemId, subIdx);
}

/**
 * Host responds to Guest's request for YouTube playlist sub-item data.
 * Sends cached IDs and titles from subItemsMap.
 */
export function handleRequestYouTubePlaylistInfo(
  data: Record<string, unknown>,
  conn: DataConnection,
): void {
  const isGuest = !!getState('network.hostConn');
  if (isGuest) return; // Only Host handles peer requests

  const pid = data.playlistId as string;
  if (!pid || !conn) return;

  const subMap = getState('youtube.subItemsMap') || {};
  if (subMap[pid]) {
    const { ids, titles } = subMap[pid];
    for (const message of playlistInfoMessages(pid, ids || [], titles || [])) {
      safeSend(conn, message);
    }
  }
}

/**
 * Encapsulates the cancellation of file transfers to prevent
 * leaky abstractions across module domains.
 */
function cancelInFlightTransfer(): void {
  // R2 download first, UNCONDITIONALLY: the remote path never sets
  // transfer.state, so the RECEIVING/PROCESSING gate below is blind to it —
  // without this an in-flight whole-object download keeps streaming over mobile
  // data through the whole YouTube switch, repaints the loader on top of the
  // new mode, and leaves the 5-minute wait timer armed. Idempotent no-op when
  // nothing is in flight. (No cycle: remote-share imports no youtube/*.)
  cancelRemoteShareWait('youtube-play');

  clearManagedTimer('preloadRecoveryWatchdog');
  cancelIncomingFileTransfer('youtube-play');
}
