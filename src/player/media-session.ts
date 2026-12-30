/**
 * MUSIXQUARE — Media Session API
 *
 * Manages: System media controls (lock screen, notification area),
 * track metadata display.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { isSystemAudioHoldingPlayer } from '../audio/system-audio-policy.ts';
import { getState } from '../core/state.ts';
import { getCurrentQueueItemId, getQueueItemById } from './queue-model.ts';
import { playQueueItem } from './queue-selection.ts';
import { getPlaylistSubItems, showsPlaylistName } from '../youtube/queue-manifest.ts';
import type { PlaybackActivityValue } from '../core/constants.ts';
import {
  togglePlay,
  stopPlayback,
  seekTo,
  skipTime,
  pause,
  holdUpcomingFileStart,
  peekTrackPosition,
} from './transport.ts';
import { isNextTrackWaiting } from './ended-advance.ts';
import { getPendingOperatorSeek } from './operator-seek.ts';
import { getPendingProPlaybackSeek } from '../pro-room/playback-authority-hooks.ts';
import { getCurrentAudioBuffer, isLocalFilePaused, setLocalFilePaused } from './_state.ts';
import {
  isPlaybackActivityValue,
  isPlaybackIdle,
  isPlaybackModeFile,
  isPlaybackModeYouTube,
  isPlaybackPlayingFile,
  isPlaybackPlayingYouTube,
  isSystemAudioListener,
  isSystemAudioLocallyPaused,
  setSystemAudioLocallyPaused,
} from './ownership.ts';
import type { TrackMeta } from '../types/index.ts';
import { getTrackDisplayTitle } from './track-display.ts';
import {
  getRoomContext,
  hasRoomCapability,
  isCoordinator,
  isStandardRoomMember,
} from '../rooms/authority.ts';
import { isReapplyingProPlaybackCheckpoint } from '../pro-room/playback-authority-hooks.ts';
import { isLocalYouTubePaused } from '../youtube/_state.ts';
import {
  isYouTubeAutoSyncPending,
  isYouTubeStartUnderWay,
} from '../youtube/player-runtime-bridge.ts';
import {
  beginPlaybackScopeRecoveryFromGesture,
  finishPlaybackScopeRecoveryFromGesture,
  getPendingPlaybackScopeAttemptForGesture,
  hasPendingPlaybackScopeAttempt,
  isPlaybackScopeAttemptCurrent,
} from '../audio/context-recovery.ts';
import {
  initYouTubeNativeControlAuthority,
  shouldIgnoreRecentNativeYouTubeMediaAction,
} from '../youtube/native-control-authority.ts';
import { t } from '../i18n/index.ts';

type PlaybackAudioSession = {
  type: 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient';
};

function requestPlaybackAudioSession(): void {
  const audioSession = (navigator as Navigator & { audioSession?: PlaybackAudioSession })
    .audioSession;
  if (!audioSession) return;
  try {
    // Safari exposes this independently from Media Session. Selecting the
    // playback category is the strongest progressive-enhancement hint that a
    // local music session should remain audible while the PWA is backgrounded.
    audioSession.type = 'playback';
  } catch (error) {
    log.debug('[MediaSession] Playback audio session is unavailable:', error);
  }
}

function mediaSessionStateFromActivity(activity: PlaybackActivityValue): MediaSessionPlaybackState {
  if (activity === 'playing') return isSystemAudioLocallyPaused() ? 'paused' : 'playing';
  if (activity === 'paused') return 'paused';
  // 'pending' covers transient windows the user perceives as "about to resume":
  // file lifecycle DOWNLOADING/AWAITING_PRELOAD/DECODING, and the system-audio
  // guest placeholder before the WebRTC stream arrives. Mapping these to
  // 'paused' (not 'none') keeps iOS's AudioContext-alive hint on so a guest
  // mid-preload with the screen locked doesn't lose audio when playback
  // resumes. 'none' is reserved for the truly idle case.
  if (activity === 'pending') return 'paused';
  return 'none';
}

function registerMediaSessionAction(
  action: MediaSessionAction,
  handler: MediaSessionActionHandler,
): void {
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch (error) {
    // Media Session implementations commonly expose only a subset of actions.
    // Isolate registration failures without masking exceptions thrown later by
    // a successfully-installed application handler.
    log.debug(`[MediaSession] ${action} action is unavailable:`, error);
  }
}

// ─── Metadata Update ───────────────────────────────────────────────

// Programs can add a PRO room track with any text as its picture address.
// MediaMetadata throws for one it cannot parse, which would keep the previous
// track on the lock screen, so such a track counts as one without a picture.
function isAbsoluteAddress(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

export function updateMediaSessionMetadata(item: Partial<TrackMeta> | null): void {
  if (!('mediaSession' in navigator)) return;
  if (!item) {
    navigator.mediaSession.metadata = null;
    return;
  }

  let title =
    item.systemAudioMode === 'receiving'
      ? t('system_audio.receiving')
      : item.systemAudioMode === 'sharing'
        ? t('system_audio.sharing')
        : getTrackDisplayTitle(item, t('common.unknown'));
  const artist = item.artist?.trim() || (item.type === 'youtube' ? 'YouTube' : 'MUSIXQUARE');
  let artwork: MediaImage[] = [
    { src: '/favicon.svg?v=8427697ea030', sizes: '512x512', type: 'image/svg+xml' },
  ];

  if (item.type === 'youtube') {
    let videoId = item.videoId;
    const currentYouTubeSubIndex = getState('youtube.currentSubIndex') ?? -1;
    if (item.playlistId && currentYouTubeSubIndex !== -1) {
      const queueItem = getQueueItemById(item.queueItemId ?? null);
      const subData = queueItem
        ? getPlaylistSubItems(queueItem)
        : getState('youtube.subItemsMap')[item.playlistId];
      videoId = subData?.ids[currentYouTubeSubIndex];
      if (
        subData?.titles &&
        currentYouTubeSubIndex >= 0 &&
        currentYouTubeSubIndex < subData.titles.length &&
        subData.titles[currentYouTubeSubIndex]
      ) {
        title = subData.titles[currentYouTubeSubIndex];
      } else if (!queueItem || showsPlaylistName(item, queueItem)) {
        // The number tells the videos apart while only the playlist has a name.
        title = `${item.title || t('nav.playlist')} (${currentYouTubeSubIndex + 1})`;
      }
    }

    // The playing video of a playlist, not the picture stored for its row.
    const videoPicture = videoId && `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const stored = item.thumbnail && isAbsoluteAddress(item.thumbnail) ? item.thumbnail : undefined;
    const thumb = item.playlistId ? videoPicture || stored : stored || videoPicture;
    if (thumb) {
      artwork = [{ src: thumb, sizes: '480x360', type: 'image/jpeg' }];
    }
  }

  navigator.mediaSession.metadata = new MediaMetadata({
    title,
    artist,
    album: 'MUSIXQUARE',
    artwork,
  });
}

// ─── Position Update ───────────────────────────────────────────────

/** Length of the file this device holds for the current track, or 0. */
function getPublishedFileDuration(): number {
  if (!isPlaybackModeFile()) return 0;
  // While the next track loads, the buffer still belongs to the previous one.
  if (
    !getState('demo.active') &&
    getState('files.current')?.queueItemId !== getCurrentQueueItemId()
  ) {
    return 0;
  }
  const duration = getCurrentAudioBuffer()?.duration ?? 0;
  return Number.isFinite(duration) ? duration : 0;
}

/**
 * Web Audio has no media element, so the system knows no length or position of
 * a file. It counts on by itself between two updates. Everything without a file
 * position clears the bar.
 */
function publishPositionState(): void {
  if (typeof navigator.mediaSession.setPositionState !== 'function') return;
  const duration = getPublishedFileDuration();
  try {
    if (duration <= 0) {
      navigator.mediaSession.setPositionState();
      return;
    }
    // A move waits for the answer of the host or the PRO server, as on the seek bar.
    const position =
      getPendingOperatorSeek()?.targetSeconds ??
      getPendingProPlaybackSeek(getCurrentQueueItemId()) ??
      peekTrackPosition();
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: 1,
      position: Math.min(duration, Math.max(0, position)),
    });
  } catch (error) {
    log.debug('[MediaSession] Position state is unavailable:', error);
  }
}

// ─── Init ──────────────────────────────────────────────────────────

export function initMediaSession(): void {
  initYouTubeNativeControlAuthority();
  requestPlaybackAudioSession();
  if (!('mediaSession' in navigator)) return;
  log.debug('[MediaSession] Initializing action handlers...');

  /** Standard guest or PRO participant without playback control: block room-level
   *  changes & seek, but allow local play/pause. Users must always be able to
   *  pause from lock screen / hardware buttons. */
  const isPlaybackBlocked = (): boolean => {
    if (getRoomContext().kind === 'pro') {
      return !hasRoomCapability('playback.control');
    }
    if (!isStandardRoomMember()) return false;
    const hostConn = getState('network.hostConn');
    // A disconnected standard member does not become the room coordinator.
    // Keep hardware controls participant-local until its authoritative host
    // connection is open again, regardless of the member's former grants.
    if (hostConn?.open !== true) return true;
    return !hasRoomCapability('playback.control');
  };
  const isNonOperatorGuest = isPlaybackBlocked;
  let pendingLocalPlayRecovery: { attemptToken: object } | null = null;
  let localPlayOwner: object | null = null;

  const requestLocalPlay = (mode: 'file' | 'youtube' | 'system-audio'): void => {
    const explicitLocalPause =
      mode === 'file' ? isLocalFilePaused() : mode === 'youtube' && isLocalYouTubePaused();
    const emitRejoin = (requestedMode: typeof mode): void => {
      if (requestedMode === 'youtube') {
        bus.emit('youtube:set-local-paused', false, 'media-session-play');
        return;
      }
      const owner = {};
      localPlayOwner = owner;
      bus.emit('playback:local-output-rejoin', {
        reason: 'media-session-play',
        mode: requestedMode,
        isCurrent: () => localPlayOwner === owner,
      });
    };

    const hasPendingRecovery = hasPendingPlaybackScopeAttempt(mode);
    const attemptToken = getPendingPlaybackScopeAttemptForGesture();
    if (pendingLocalPlayRecovery) {
      // A running statechange can consume the pending slot just before the
      // gesture resume Promise settles. Keep coalescing that exact attempt so
      // a duplicate hardware PLAY cannot emit a second fallback. Conversely,
      // a disposed/superseded attempt must never block a new context binding.
      if (
        hasPendingRecovery &&
        isPlaybackScopeAttemptCurrent(pendingLocalPlayRecovery.attemptToken)
      ) {
        return;
      }
      pendingLocalPlayRecovery = null;
    }
    if (!hasPendingRecovery) {
      emitRejoin(mode);
      return;
    }
    // A running-clock stall can still be preparing its native suspension.
    // Do not bypass that lease with a stale local rejoin; the prepared event or
    // the next trusted PLAY will resume this exact attempt.
    if (!attemptToken) return;
    const flight = { attemptToken };
    // The owner resumes synchronously inside this action, then verifies the
    // clock, escalates a frozen one or commits (RO-01, Phase 7 7C-1).
    void beginPlaybackScopeRecoveryFromGesture()
      .then(async (result) => {
        const recovery = await finishPlaybackScopeRecoveryFromGesture(attemptToken, {
          running: result.running,
          isCurrent: () => pendingLocalPlayRecovery === flight,
          // A PLAY that clears a local pause has resumed the context for an
          // attempt whose output that pause stopped (owner answer Q12, Phase
          // 7 7B-6). The owner retires it and arms the next PLAY's clock
          // check; this PLAY then realigns with the room itself.
          clearsLocalPause: () => explicitLocalPause && getState('playback.mode') === mode,
        });
        if (recovery.kind === 'stale-retired') {
          emitRejoin(mode);
          return;
        }
        if (recovery.kind !== 'recovered') return;
        const currentMode = getState('playback.mode');
        // A successful semantic recovery already publishes one local rejoin.
        // Only add the explicit Media Session PLAY when that recovery did not
        // emit, or when the user is deliberately clearing a local-only pause
        // that automatic recovery must preserve.
        if (currentMode === mode && (explicitLocalPause || !recovery.rejoinEmitted)) {
          emitRejoin(mode);
        }
      })
      .catch((error) => log.debug('[MediaSession] AudioContext PLAY recovery failed:', error))
      .finally(() => {
        if (pendingLocalPlayRecovery === flight) pendingLocalPlayRecovery = null;
      });
    pendingLocalPlayRecovery = flight;
  };

  const handleDemoMediaAction = (action: 'play' | 'pause'): boolean => {
    if (!getState('demo.active')) return false;
    if (getState('demo.loading') || getRoomContext().kind !== 'standard') return true;
    if (action === 'pause') {
      pendingLocalPlayRecovery = null;
      localPlayOwner = null;
      if (isStandardRoomMember()) {
        // A newer PAUSE also owns the interval while PLAY awaits a sync reply.
        setLocalFilePaused(true);
        pause();
      } else if (isCoordinator()) {
        if (isPlaybackPlayingFile()) bus.emit('demo:toggle-play');
        else pause();
      }
      return true;
    }
    if (isPlaybackPlayingFile() && !isLocalFilePaused()) {
      if (hasPendingPlaybackScopeAttempt('file')) requestLocalPlay('file');
      return true;
    }
    // Demo buffers have no playlist occurrence. Guest media keys rejoin only
    // this output, including operators; the host uses the demo wire protocol.
    if (isStandardRoomMember()) requestLocalPlay('file');
    else if (isCoordinator()) bus.emit('demo:toggle-play');
    return true;
  };

  registerMediaSessionAction('play', () => {
    if (handleDemoMediaAction('play')) return;
    if (isPlaybackModeYouTube()) {
      if (shouldIgnoreRecentNativeYouTubeMediaAction('play')) return;
      if (hasPendingPlaybackScopeAttempt() && isPlaybackPlayingYouTube()) {
        requestLocalPlay('youtube');
        return;
      }
      if (isNonOperatorGuest()) {
        // A play action is not a toggle. Rejoin from the authoritative room
        // timeline instead of resuming the iframe at its stale local time.
        // Ignore duplicate wrapper-generated PLAY events while already live.
        if (!isLocalYouTubePaused() && isPlaybackPlayingYouTube()) return;
        requestLocalPlay('youtube');
        return;
      }
      if (isPlaybackPlayingYouTube()) return;
      togglePlay({ desiredPlaying: true });
      return;
    }
    if (isSystemAudioListener()) {
      setSystemAudioLocallyPaused(false);
      if (hasPendingPlaybackScopeAttempt('system-audio')) requestLocalPlay('system-audio');
      return;
    }
    const currentQueueItemId = getCurrentQueueItemId();
    if (isPlaybackIdle()) {
      if (isNonOperatorGuest()) return;
      if (!currentQueueItemId) {
        // After the last track no row is selected. Start the list over like the
        // Play button; without tracks there is nothing to start.
        if (getState('playlist.items').length > 0) togglePlay({ desiredPlaying: true });
        return;
      }
      // Only this device may be silent. Ask for Play, which leaves a playing
      // room where it is; selecting the row again would restart it for everyone.
      // A device that owns the playback itself starts the current row, or goes
      // on to the next one when the current one has just ended. Play also knows
      // which video of a playlist was stopped, while a selection starts the row.
      if (
        isStandardRoomMember() ||
        getRoomContext().kind === 'pro' ||
        isNextTrackWaiting() ||
        getQueueItemById(currentQueueItemId)?.type === 'youtube'
      ) {
        togglePlay({ desiredPlaying: true });
      } else playQueueItem(currentQueueItemId);
      return;
    }
    // Already playing — bail. Some BT/headphone wrappers can re-fire 'play'
    // even while playbackState='playing', and a togglePlay here would pause
    // the music after the user pressed play. Mirrors the 'pause' handler
    // below which guards the symmetric case.
    if (isPlaybackPlayingFile()) {
      if (hasPendingPlaybackScopeAttempt()) requestLocalPlay('file');
      return;
    }
    if (currentQueueItemId) {
      if (isNonOperatorGuest()) {
        // Query the authoritative timeline even if a browser/OS suspension
        // lost the local-pause flag. A room-level pause remains paused because
        // this local-only path never manufactures a room PLAY command.
        requestLocalPlay('file');
        return;
      }
      togglePlay();
    }
  });

  registerMediaSessionAction('pause', () => {
    if (handleDemoMediaAction('pause')) return;
    if (isPlaybackModeYouTube() && shouldIgnoreRecentNativeYouTubeMediaAction('pause')) return;
    // This device is silent while it goes back to what its PRO room plays. The
    // room can still be paused by whoever controls it; a listener pauses only here.
    if (isReapplyingProPlaybackCheckpoint() && !isNonOperatorGuest()) {
      pendingLocalPlayRecovery = null;
      localPlayOwner = null;
      togglePlay({ displayedPlaying: true, desiredPlaying: false });
      return;
    }
    if (isPlaybackModeYouTube()) {
      // PAUSE also cancels a PLAY still waiting on native output recovery,
      // even while the local pause flag has not yet been cleared by that PLAY.
      pendingLocalPlayRecovery = null;
      localPlayOwner = null;
      if (isNonOperatorGuest()) {
        // The native iframe PLAY path may already have paused locally while
        // its rejoin is pending. Still deliver the newer desired PAUSE.
        bus.emit('youtube:set-local-paused', true);
        return;
      }
      // The iframe rests while a shared start is prepared, and buffers after a
      // Play whose guests are not aligned yet; Pause cancels either.
      if (!isPlaybackPlayingYouTube() && !isYouTubeStartUnderWay() && !isYouTubeAutoSyncPending()) {
        return;
      }
      togglePlay({ desiredPlaying: false });
      return;
    }
    pendingLocalPlayRecovery = null;
    localPlayOwner = null;
    if (isSystemAudioListener()) {
      // The share belongs to the device that shares, so nobody pauses the room.
      setSystemAudioLocallyPaused(true);
      return;
    }
    if (isPlaybackModeFile() && isNonOperatorGuest()) {
      // PLAY can be waiting for host time while the output is still paused.
      // Preserve a newer PAUSE so the delayed PONG/reconciliation cannot resume it.
      setLocalFilePaused(true);
      pause();
      return;
    }
    if (isPlaybackPlayingFile()) {
      togglePlay();
    } else {
      // Host PLAY can still be awaiting native resume/init while activity is
      // paused, and the next track waits a moment after one ends. Revoke that
      // start even though there is no source to stop yet.
      holdUpcomingFileStart();
    }
  });

  // During a share the skip keys stay as inert as the buttons on the screen.
  registerMediaSessionAction('previoustrack', () => {
    if (getState('demo.active') || isSystemAudioHoldingPlayer() || isPlaybackBlocked()) return;
    bus.emit('playlist:prev-track');
  });

  registerMediaSessionAction('nexttrack', () => {
    if (getState('demo.active') || isSystemAudioHoldingPlayer() || isPlaybackBlocked()) return;
    bus.emit('playlist:next-track');
  });

  registerMediaSessionAction('seekbackward', (details) => {
    if (getState('demo.active') || isPlaybackBlocked()) return;
    skipTime(-(details.seekOffset || 10));
  });

  registerMediaSessionAction('seekforward', (details) => {
    if (getState('demo.active') || isPlaybackBlocked()) return;
    skipTime(details.seekOffset || 10);
  });

  registerMediaSessionAction('seekto', (details) => {
    // A drag reports positions on its way. Moving the room follows the last one.
    if (details.fastSeek) return;
    const time = Number(details.seekTime);
    const canMove = !getState('demo.active') && !isPlaybackBlocked() && Number.isFinite(time);
    // The system has already moved its bar. Put it back when nothing moves here.
    // A PRO room also takes a move that it cannot send yet, and then no answer follows.
    if (!canMove || !seekTo(time) || getRoomContext().kind === 'pro') publishPositionState();
  });

  registerMediaSessionAction('stop', () => {
    if (handleDemoMediaAction('pause')) return;
    if (isPlaybackBlocked()) return;
    stopPlayback();
  });

  // Listen for metadata updates via state subscription
  bus.on('state:player.currentTrackMeta', () => {
    const meta = getState('player.currentTrackMeta');
    updateMediaSessionMetadata(meta ?? null);
  });

  // Update lock screen metadata when YouTube sub-video changes (playlist auto-advance)
  bus.on('state:youtube.currentSubIndex', () => {
    const meta = getState('player.currentTrackMeta');
    if (meta && isPlaybackModeYouTube()) {
      updateMediaSessionMetadata(meta);
    }
  });

  // Synthetic/fallback titles are locale-owned display text. Re-publish the
  // current canonical metadata when the user changes language so the OS lock
  // screen and notification do not retain the previous locale.
  bus.on('i18n:changed', () => {
    updateMediaSessionMetadata(getState('player.currentTrackMeta') ?? null);
  });

  // Keep the Media Session state aligned with playback activity. Web Audio has
  // no media element from which the browser can infer this state; the explicit
  // value also allows iOS to preserve background playback for an active PWA.
  const publishPlaybackState = (): void => {
    if (!('mediaSession' in navigator)) return;
    const activity = getState('playback.activity');
    if (!isPlaybackActivityValue(activity)) return;
    navigator.mediaSession.playbackState = mediaSessionStateFromActivity(activity);
  };
  bus.on('state:playback.activity', publishPlaybackState);
  bus.on('state:systemAudio.isLocallyPaused', publishPlaybackState);

  // A start or seek changes several of these in one go. Read the position once
  // they agree.
  let positionUpdateQueued = false;
  const queuePositionUpdate = (): void => {
    if (positionUpdateQueued) return;
    positionUpdateQueued = true;
    queueMicrotask(() => {
      positionUpdateQueued = false;
      publishPositionState();
    });
  };
  bus.on('state:playback.mode', queuePositionUpdate);
  bus.on('state:playback.activity', queuePositionUpdate);
  bus.on('state:player.startedAt', queuePositionUpdate);
  bus.on('state:player.pausedAt', queuePositionUpdate);
  bus.on('state:files.current', queuePositionUpdate);
  bus.on('state:playlist.currentQueueItemId', queuePositionUpdate);
  bus.on('player:buffer-changed', queuePositionUpdate);
  bus.on('player:operator-seek-changed', queuePositionUpdate);
  bus.on('pro-playback:ui-control-pending', queuePositionUpdate);
  bus.on('pro-playback:ui-control-settled', queuePositionUpdate);

  // This module can initialize after demo/room state has already committed.
  // Seed the OS surface from canonical state so an import race cannot leave it
  // blank until the next track or playback transition.
  updateMediaSessionMetadata(getState('player.currentTrackMeta') ?? null);
  publishPositionState();
  publishPlaybackState();

  log.info('[MediaSession] Initialized');
}
