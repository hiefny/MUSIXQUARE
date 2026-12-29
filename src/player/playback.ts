/**
 * MUSIXQUARE — Playback Engine (Coordinator)
 *
 * Orchestrates: protocol handler registration, bus event wiring.
 * Exports only initPlayback(); callers import the rest from its own module.
 *
 * Sub-modules:
 *   _state.ts    — shared module state (leaf node)
 *   transport.ts — play/pause/stop/seek, track position
 *   decode.ts    — file loading, decoding, guest finalization
 */

import { log } from '../core/log.ts';
import { t } from '../i18n/index.ts';
import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import {
  GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS,
  MSG,
  PLAYBACK_STATE,
  TRANSFER_STATE,
} from '../core/constants.ts';
import { transition } from './lifecycle.ts';
import {
  captureLocalFileOutputIdentity,
  isLocalFileOutputIdentityCurrent,
} from './local-file-output-identity.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { cleanupStoredFile, readStoredFile } from '../storage/storage.ts';
import {
  cancelIncomingFileTransfer,
  rememberMissedCurrentFile,
  unicastFile,
} from '../storage/transfer.ts';
import { unicastPreload } from '../storage/preload.ts';
import { resetRecoveryAuthority } from '../storage/recovery.ts';
import { broadcast, isRemoteGuest, safeSend, waitForGuestConnectionType } from '../network/peer.ts';
import {
  cancelRemoteShareWait,
  isRemoteFileRefused,
  prepareRemoteShareWait,
  shouldWaitForRemoteShare,
} from '../share/remote-share.ts';
import { registerHandlers, verifyOperator } from '../network/protocol.ts';
import { notifyRequester } from '../network/host-presence.ts';
import { clearGuestFilePause, rememberGuestFilePause } from './guest-file-pause.ts';
import { initOperatorSeek } from './operator-seek.ts';
import {
  beginFileRequest,
  isFileRequestOpen,
  sendFileRequest,
} from '../network/file-request-authority.ts';
import type { AnyProtocolMsg, DataConnection, QueueItemId, ResidentFile } from '../types/index.ts';
import {
  isGuestR2FileDelivery,
  markLateLocalPeerForR2,
  resolvePeerFileDelivery,
} from '../share/file-delivery-policy.ts';

import {
  isCurrentLoadEpoch,
  getActiveLoadSessionId,
  getCurrentAudioBuffer,
  getPlayerNode,
  getTrackKeyFromItem,
  isTrackFailed,
  newLoadEpoch,
  setPendingRecoveryTarget,
  setPendingPlayTime,
  isPlayPreloadedInProgress,
  setLastClearedQueueItemId,
  setLocalFilePaused,
} from './_state.ts';

import {
  play,
  pause,
  stopAllMedia,
  getTrackPosition,
  getLocalFilePendingStartDeadlineMs,
  getStandardHostPendingFileStartAt,
  handleEnded,
  movePausedHostFile,
  isFilePipelineBusyForPlay,
  skipTime,
  startHostFileAndBroadcastPlay,
} from './transport.ts';

import {
  loadPreloadedTrack,
  getPreloadActivationResident,
  clearPreviousTrackState,
  finalizeGuestFile,
} from './decode.ts';
import { showLoader, showToast } from '../ui/toast.ts';
import {
  createFileTrackMeta,
  isExternalOwner,
  getPlaybackModeActivity,
  isPlaybackActiveYouTube,
  isPlaybackPausedOrPendingFile,
  isPlaybackPlayingFile,
  isPlaybackPlayingSystemAudio,
  isSystemAudioOwner,
  isYouTubeOwner,
  setPlaybackFilePaused,
  setPlaybackTrackMeta,
  setPlaybackTransferState,
} from './ownership.ts';
import {
  findQueueItemIndex,
  getCurrentQueueItemId,
  getQueueItemById,
  isQueueItemId,
  selectQueueItemById,
} from './queue-model.ts';
import { hasSystemAudioDeviceCapacity } from '../audio/system-audio-policy.ts';
import { createSystemAudioStartFrame } from '../network/system-audio-start.ts';
import { getYouTubePlayer } from '../youtube/_state.ts';
import { limitYouTubeSeek } from '../youtube/live-start.ts';
import { deferPastStandardHostManualOffset } from '../youtube/standard-host-manual-offset-gate.ts';
import { loadPlaylistModule } from './playlist-loader.ts';
import { advanceEndedTrackNow, cancelEndedAdvance } from './ended-advance.ts';
import { isActiveStandardRoomCoordinator } from '../rooms/authority.ts';
import { captureGuestFilePlayTiming, resolveFilePlayTiming } from './file-play-timing.ts';
import { getFileDisplayName } from './track-display.ts';
import { refuseOperatorRequestDuringShare } from './share-refusal.ts';

const SAME_TRACK_REPLAY_RESYNC_DELAY_MS = 1000;
let _guestPlayIntentEpoch = 0;
let _activeGuestFileRouteLoaderId: string | null = null;

function releaseActiveGuestFileRouteLoader(): void {
  const loaderId = _activeGuestFileRouteLoaderId;
  if (!loaderId) return;
  _activeGuestFileRouteLoaderId = null;
  showLoader(false, undefined, loaderId);
}

function canonicalizeRequestedSeekTime(value: unknown): number {
  const parsed = Number(value);
  const time = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;

  if (isYouTubeOwner()) {
    try {
      const player = getYouTubePlayer();
      return player ? limitYouTubeSeek(player, time) : time;
    } catch (error) {
      log.debug('[Playback] Could not read YouTube duration for OP seek clamp:', error);
      return time;
    }
  }

  const duration = Number(getCurrentAudioBuffer()?.duration);
  return Number.isFinite(duration) && duration > 0 && time > duration
    ? Math.max(0, duration - 0.1)
    : time;
}

function hasOwnedAudioBuffer(queueItemId: QueueItemId): boolean {
  return !!getCurrentAudioBuffer() && getState('files.current')?.queueItemId === queueItemId;
}

function scheduleSameTrackReplayResync(
  time: number,
  incomingQueueItemId: QueueItemId,
  currentQueueItemId: QueueItemId | null,
): void {
  if (time > 0.001) return;
  if (incomingQueueItemId !== currentQueueItemId) return;

  const hostConn = getState('network.hostConn');
  if (!hostConn?.open) return;

  setManagedTimer(
    'playback-repeat-auto-sync',
    () => bus.emit('sync:force-resync'),
    SAME_TRACK_REPLAY_RESYNC_DELAY_MS,
  );
}

function setFileTrackMetaFromPlaylist(queueItemId: QueueItemId, fallbackName?: string): void {
  const item = getQueueItemById(queueItemId);
  const name = item?.name || fallbackName || '';
  setPlaybackTrackMeta(item ?? { ...createFileTrackMeta(name), queueItemId });
}

/** Failed bytes stay suppressed; the host's selected occurrence still owns the output. */
function selectUnavailableFile(queueItemId: QueueItemId, sessionId?: number): void {
  const item = getQueueItemById(queueItemId);
  if (
    getState('room.context').kind !== 'standard' ||
    !getState('network.hostConn') ||
    isExternalOwner() ||
    !item ||
    !isTrackFailed(getTrackKeyFromItem(item))
  )
    return;

  const localSid = getState('transfer.localSessionId');
  const previousMeta = getState('transfer.meta');
  const latestSid = Math.max(localSid, Number(previousMeta?.sessionId) || 0, sessionId || 0);
  _guestPlayIntentEpoch += 1;
  releaseActiveGuestFileRouteLoader();
  const alreadyRetired =
    getCurrentQueueItemId() === queueItemId &&
    getState('playback.lifecycle') === PLAYBACK_STATE.IDLE &&
    getState('transfer.state') === TRANSFER_STATE.IDLE &&
    !getCurrentAudioBuffer() &&
    !getPlayerNode() &&
    !getState('files.current');
  if (!alreadyRetired) {
    _activePreloadWaiterCleanup?.();
    _activePreloadWaiterCleanup = null;
    stopAllMedia({ cancelInFlight: true, clearBuffer: true });
    cancelIncomingFileTransfer('unavailable-file-selected');
    cancelRemoteShareWait('unavailable-file-selected');
    clearPreviousTrackState('unavailable-file-selected');
  }
  setPendingPlayTime(undefined);
  setPendingRecoveryTarget(null);
  setPlaybackTransferState(TRANSFER_STATE.IDLE);
  selectQueueItemById(queueItemId);
  setPlaybackTrackMeta(item);

  // Keep an identity fence, not a downloadable file. Even PLAY can precede
  // its new header: old equal-session bulk tails must not reclaim the output.
  setState('transfer.localSessionId', latestSid);
  setState('transfer.meta', { queueItemId, sessionId: latestSid, name: item.name });
  showLoader(false);
}

function requestCurrentFile(queueItemId: QueueItemId, name: string, reason: string): void {
  const hostConn = getState('network.hostConn');
  if (!hostConn?.open) return;
  const owner = beginFileRequest(hostConn, queueItemId);
  sendFileRequest(owner, {
    type: MSG.REQUEST_CURRENT_FILE,
    name,
    reason,
  });
}

function setRecoveryTarget(queueItemId: QueueItemId, name: string): void {
  const indexHint = findQueueItemIndex(queueItemId);
  if (indexHint < 0) return;
  setPendingRecoveryTarget({ queueItemId, indexHint, name });
}

function getRemoteWaitSessionId(): number {
  const localSessionId = Number(getState('transfer.localSessionId'));
  if (Number.isFinite(localSessionId) && localSessionId > 0) return localSessionId;
  const currentSessionId = Number(getState('transfer.currentSessionId'));
  if (Number.isFinite(currentSessionId) && currentSessionId > 0) return currentSessionId;
  return 0;
}

// ─── Preload waiter: cross-invocation cleanup ───────────────────────
// (Mechanism M7a in docs/design/playback-concurrency-invariants.md.)
// Tracks active unsubs from storage:use-preloaded's "blob not ready" path.
// Rapid track switches (A→B while both are waiting) would otherwise leave
// A's listeners alive alongside B's, letting A's closure overwrite B's
// stall timer or issue a REQUEST_DATA_RECOVERY for the wrong track.
let _activePreloadWaiterCleanup: (() => void) | null = null;
// Every preload activation, including the direct PLAY fast path, is registered
// here. Matching queue identity, transfer session and Blob identity lets duplicate
// notifications join the in-flight work without decoding the same bytes twice, while
// a replacement resident for the same occurrence still supersedes the stale activation.
// So does the same Blob under a new session: the load for the old one drops its result.
interface ActivePreloadTarget {
  readonly resident: Readonly<ResidentFile>;
  readonly epoch: number;
}

let _activePreloadTarget: ActivePreloadTarget | null = null;

function activatePreloadedTrack(
  resident: Readonly<ResidentFile>,
  awaitedResident?: Readonly<ResidentFile>,
): void {
  const { queueItemId, blob } = resident;
  const active = _activePreloadTarget;
  // Teardown may clear the public in-progress flag while an uncancellable
  // decodeAudioData Promise is still settling. Blob identity dedupes only
  // while that target's load epoch remains current; cancelInFlight invalidates
  // the epoch and permits an intentional same-Blob restart.
  if (
    active?.resident.queueItemId === queueItemId &&
    active.resident.sessionId === resident.sessionId &&
    active.resident.blob === blob &&
    isCurrentLoadEpoch(active.epoch)
  ) {
    log.debug('[Playback] Matching preload activation already in progress, ignoring duplicate');
    return;
  }

  if (isPlayPreloadedInProgress()) {
    log.info(
      `[Playback] preload(${queueItemId}) supersedes in-flight load(${active?.resident.queueItemId ?? '?'})`,
    );
  }

  const newEpoch = newLoadEpoch();
  const target: ActivePreloadTarget = { resident, epoch: newEpoch };
  _activePreloadTarget = target;
  loadPreloadedTrack(queueItemId, newEpoch, awaitedResident)
    .finally(() => {
      if (_activePreloadTarget === target) _activePreloadTarget = null;
    })
    .catch((error) => {
      log.warn('[Playback] Preloaded track activation failed', error);
    });
}

// ─── Network Message Handlers ──────────────────────────────────────

/** Wait for this occurrence's share descriptor, and ask the host once per wait. */
function requestRemoteShareFile(queueItemId: QueueItemId, name: string): void {
  // Only escalate to the host when this call arms a new descriptor wait.
  const recoveryTarget = getState('playback.pendingRecoveryTarget');
  const alreadyWaiting =
    getState('playback.lifecycle') === PLAYBACK_STATE.AWAITING_PRELOAD &&
    recoveryTarget?.queueItemId === queueItemId &&
    recoveryTarget.name === name;
  prepareRemoteShareWait(queueItemId, name, getRemoteWaitSessionId());
  if (!alreadyWaiting) requestCurrentFile(queueItemId, name, 'remote_share_wait');
}

/**
 * Show the track the host has paused on a device that shows no media: a share
 * or the demo held its screen or cut its download, or it joined during one and
 * missed the file. The host has the file loaded when it sends its position, so
 * asking then puts the file on its way before the host plays.
 */
function showHostPausedFile(queueItemId: QueueItemId, reason: unknown): void {
  // Only a pause the host keeps, never the stop inside a transition.
  if (reason !== 'pause' && reason !== 'seek') return;
  if (getState('demo.active') || getState('playback.mode') !== null) return;
  const item = getQueueItemById(queueItemId);
  if (item?.type !== 'file' || isTrackFailed(getTrackKeyFromItem(item))) return;

  if (getState('files.current')?.queueItemId === queueItemId) {
    // Without its buffer, the end of the demo is about to put the file back.
    if (!getCurrentAudioBuffer()) return;
    setPlaybackTrackMeta(item);
    setPlaybackFilePaused();
    return;
  }

  // The file follows by itself after the pause a joining device gets first
  // ('pause'), and while the host has not told this device its route yet.
  const transferState = getState('transfer.state');
  if (
    reason !== 'seek' ||
    getState('network.connectionType') === 'unknown' ||
    getState('playback.lifecycle') !== PLAYBACK_STATE.IDLE ||
    transferState === TRANSFER_STATE.RECEIVING ||
    transferState === TRANSFER_STATE.PROCESSING
  ) {
    return;
  }
  if (!isRemoteGuest() && !isGuestR2FileDelivery(queueItemId)) {
    // The host sends every position it moves to while paused. One request is
    // enough: a second one would start the file again.
    if (isFileRequestOpen(getState('network.hostConn'), queueItemId)) return;
    setRecoveryTarget(queueItemId, item.name);
    requestCurrentFile(queueItemId, item.name, 'no_buffer');
  } else if (shouldWaitForRemoteShare() && !isRemoteFileRefused(queueItemId)) {
    requestRemoteShareFile(queueItemId, item.name);
  } else {
    // No file can come for this track, so only its title is shown.
    setPlaybackTrackMeta(item);
  }
}

function handleRemoteGuestPlay(
  data: Record<string, unknown>,
  incomingQueueItemId: QueueItemId,
  incomingItem: { name?: string },
  time: number,
  setAt: number,
  monotonicSetAt: number,
): void {
  if (isRemoteFileRefused(incomingQueueItemId)) {
    log.debug('[Guest] PLAY ignored: the host cannot share this file');
    return;
  }
  if (shouldWaitForRemoteShare()) {
    const waitName = (typeof data.name === 'string' && data.name) || incomingItem.name || '';
    requestRemoteShareFile(incomingQueueItemId, waitName);
    setPendingPlayTime(time, setAt, monotonicSetAt);
    log.info('[Guest] Remote guest: waiting for remote share descriptor');
    return;
  }
  setFileTrackMetaFromPlaylist(incomingQueueItemId, data.name as string | undefined);
  showLoader(false);
  showToast(t('transfer.recovery_failed'));
  log.info('[Guest] Remote guest: remote share unavailable');
}

async function handlePlayMsg(data: Record<string, unknown>, conn?: DataConnection): Promise<void> {
  // PLAY is an authoritative host→guest command. Host-local changes bypass
  // this handler, and peer-supplied frames must not mutate another guest's
  // queue selection or playback position.
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;

  // Ignore PLAY during system audio mode (live stream, not file-based).
  // The helper also covers the guest's pending placeholder window between
  // SYSTEM_AUDIO_START and the first WebRTC stream.
  if (isSystemAudioOwner()) {
    _guestPlayIntentEpoch += 1;
    releaseActiveGuestFileRouteLoader();
    return;
  }

  const rawTime = Number(data.time);
  const time = Number.isFinite(rawTime) && rawTime >= 0 ? rawTime : 0;
  const incomingQueueItemId = data.queueItemId;
  if (!isQueueItemId(incomingQueueItemId)) return;
  const incomingItem = getQueueItemById(incomingQueueItemId);
  if (!incomingItem) {
    log.debug(`[Guest] PLAY ignored for unknown queue item: ${incomingQueueItemId}`);
    return;
  }

  // Every valid host PLAY is a newer intent, including a track this device
  // previously failed to decode. Advance before that early return so an older
  // PLAY suspended on ICE classification cannot resume behind the new one.
  const playIntentEpoch = ++_guestPlayIntentEpoch;
  clearGuestFilePause();
  releaseActiveGuestFileRouteLoader();
  const playTimeline = captureGuestFilePlayTiming(data, time);
  const queuePlayTimeline = (): void =>
    setPendingPlayTime(playTimeline.time, playTimeline.setAt, playTimeline.monotonicSetAt);
  if (playTimeline.needsClockSync) bus.emit('sync:request-immediate-ping');
  bus.emit('sync:diagnostic-standard-command', {
    trackKey: incomingQueueItemId,
    playing: true,
    positionSeconds: time,
    hostStartAtMs: data.hostStartAt as number | undefined,
  });

  // A decoder failure on this device does not advance or interrupt the room.
  // Ignore repeat/seek/recovery commands for the same unsupported occurrence
  // and rejoin automatically when the host selects another queue item.
  if (isTrackFailed(getTrackKeyFromItem(incomingItem))) {
    selectUnavailableFile(incomingQueueItemId);
    log.debug(`[Guest] PLAY ignored for locally unsupported ${incomingQueueItemId}`);
    return;
  }

  const routeOwnedByActivePipeline =
    isFilePipelineBusyForPlay() &&
    (getState('transfer.meta')?.queueItemId === incomingQueueItemId ||
      getState('preload.activeTarget')?.queueItemId === incomingQueueItemId);
  const routeAlreadyOwned =
    isGuestR2FileDelivery(incomingQueueItemId) ||
    getState('preload.ready')?.queueItemId === incomingQueueItemId ||
    hasOwnedAudioBuffer(incomingQueueItemId) ||
    routeOwnedByActivePipeline;

  // PLAY can arrive before ICE classification on a freshly joined LAN guest.
  // `isRemoteGuest()` deliberately treats unknown as remote everywhere else,
  // but entering the R2 wait UI here would briefly claim that a local file is
  // remote and can also request the wrong delivery route. Keep this one PLAY
  // intent pending under the neutral connection-check UI, then re-enter the
  // normal local/remote branches with the resolved authoritative state.
  let awaitedGuestConnectionType: 'local' | 'remote' | null = null;
  if (!routeAlreadyOwned && getState('network.connectionType') === 'unknown') {
    queuePlayTimeline();
    const routeLoaderId = `guest-file-route-check-${playIntentEpoch}`;
    _activeGuestFileRouteLoaderId = routeLoaderId;
    showLoader(true, t('transfer.check_conn_type'), routeLoaderId);
    try {
      awaitedGuestConnectionType = await waitForGuestConnectionType(
        GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS,
      );
    } finally {
      // The named holder belongs only to this PLAY. A stale continuation can
      // release it without hiding a newer transfer/default loader.
      showLoader(false, undefined, routeLoaderId);
      if (_activeGuestFileRouteLoaderId === routeLoaderId) {
        _activeGuestFileRouteLoaderId = null;
      }
    }
    if (
      playIntentEpoch !== _guestPlayIntentEpoch ||
      getState('network.hostConn') !== hostConn ||
      !hostConn.open ||
      !getQueueItemById(incomingQueueItemId) ||
      isSystemAudioOwner() ||
      isYouTubeOwner()
    ) {
      return;
    }
    const confirmedConnectionType = getState('network.connectionType');
    if (confirmedConnectionType === 'unknown') {
      // A hung/unsupported stats implementation must not strand playback.
      // The waiter returns remote as its bounded safety default; use it for
      // this file decision only, without claiming global ICE authority.
      log.info('[Guest] PLAY route check timed out; using the remote safety route');
    } else {
      awaitedGuestConnectionType = confirmedConnectionType;
    }
  }

  // Only a validated, live queue occurrence may release local pause state or
  // update playback owned by the current file pipeline.
  setLocalFilePaused(false);

  // Guard: If loadPreloadedTrack is in progress, queue the play time
  if (
    isPlayPreloadedInProgress() &&
    _activePreloadTarget?.resident.queueItemId === incomingQueueItemId
  ) {
    queuePlayTimeline();
    log.debug(`[Guest] Preload in progress, queuing play time: ${time}`);
    return;
  }

  // The host-selected occurrence is authoritative. Array positions are only
  // current projections and never participate in distributed ownership.
  const currentQueueItemId = getCurrentQueueItemId();
  if (incomingQueueItemId !== currentQueueItemId) {
    log.info(
      `[Guest] Queue item changed: current=${currentQueueItemId ?? '-'}, play=${incomingQueueItemId}`,
    );
    queuePlayTimeline();
    if (!selectQueueItemById(incomingQueueItemId)) return;

    // Check if preloaded track matches
    const ready = getState('preload.ready');
    if (ready?.queueItemId === incomingQueueItemId) {
      log.debug(`[Guest] Found preloaded resident for ${incomingQueueItemId}`);
      activatePreloadedTrack(ready);
      return;
    }

    // Remote guest: orchestrator won't unicast the file. Queue files always
    // use remote share; bundled demo playback has a separate DEMO_* protocol.
    if (
      awaitedGuestConnectionType === 'remote' ||
      (awaitedGuestConnectionType === null && isRemoteGuest()) ||
      isGuestR2FileDelivery(incomingQueueItemId)
    ) {
      handleRemoteGuestPlay(
        data,
        incomingQueueItemId,
        incomingItem,
        playTimeline.time,
        playTimeline.setAt,
        playTimeline.monotonicSetAt,
      );
      return;
    }

    // For local guests, PLAY provides the authoritative queue occurrence even
    // if FILE_PREPARE/FILE_START are subsequently lost. Persist the exact
    // queue identity plus display name so recovery never falls back to a
    // filename or positional guess.
    const name = incomingItem.name || (typeof data.name === 'string' ? data.name : '');
    setRecoveryTarget(incomingQueueItemId, name);

    // Fresh join (no prior queue selection): the file will be sent automatically
    // by the orchestrator:peer-joined handler after ICE detection completes.
    // Don't send REQUEST_CURRENT_FILE — it would create a redundant double transfer
    // if the request arrives after the orchestrator sets isDataTarget=true.
    if (currentQueueItemId === null) {
      log.debug('[Guest] Fresh join: file will arrive via orchestrator:peer-joined');
      return;
    }

    // Mid-stream track switch on a local guest with no preload — ask host
    // to re-send the current file.
    requestCurrentFile(incomingQueueItemId, name, 'queue_item_mismatch');
    return;
  }

  // During AWAITING_PRELOAD/DOWNLOADING/DECODING the resident AudioBuffer
  // still belongs to the previous track. Defer PLAY until the current
  // pipeline publishes its decoded buffer.
  //
  // The state machine treats these as stay transitions and stores
  // pendingPlayTime for the load-completion path:
  //   AWAITING_PRELOAD → loadPreloadedTrack consumes pendingPlayTime
  //   DOWNLOADING/DECODING → finalizeGuestFile consumes it after decode.
  const lifecycle = getState('playback.lifecycle');
  if (
    lifecycle === PLAYBACK_STATE.AWAITING_PRELOAD ||
    lifecycle === PLAYBACK_STATE.DOWNLOADING ||
    lifecycle === PLAYBACK_STATE.DECODING
  ) {
    queuePlayTimeline();
    // Drive the state machine for observability (it's a stay transition).
    transition({ type: 'PLAY', time, queueItemId: incomingQueueItemId, sameTrack: true });
    log.debug(
      `[Guest] PLAY arrived while ${lifecycle}: deferring to pipeline completion (time=${time})`,
    );
    return;
  }

  // A prepared file source is playable only together with the atomic resident
  // identity that owns it. A leftover source from another occurrence must
  // never be replayed under the selected queue item.
  const hasOwnedSource = hasOwnedAudioBuffer(incomingQueueItemId);

  if (hasOwnedSource) {
    // Lifecycle: we have a prepared source → we're in
    // READY (or PLAYING/PAUSED already if this is a seek). Drive the machine.
    // transition() handles same-track seek, resume from PAUSED, and restart
    // from READY under the tested lifecycle contract.
    transition({ type: 'PLAY', time, queueItemId: incomingQueueItemId, sameTrack: true });

    const residentFile = getState('files.current');
    const buffer = getCurrentAudioBuffer();
    let startPublished = false;
    const occurrenceStillCurrent = (): boolean =>
      playIntentEpoch === _guestPlayIntentEpoch &&
      getState('network.hostConn') === hostConn &&
      hostConn.open &&
      getCurrentQueueItemId() === incomingQueueItemId &&
      getState('files.current') === residentFile &&
      getCurrentAudioBuffer() === buffer;
    const publishStartedPlay = (): void => {
      if (startPublished || !occurrenceStillCurrent() || !isPlaybackPlayingFile()) return;
      startPublished = true;
      bus.emit('sync:arm-initial');
      scheduleSameTrackReplayResync(time, incomingQueueItemId, currentQueueItemId);
    };
    const startOwnedFile = async (
      offset: number,
      scheduleDelay = 0,
      scheduleDeadlineMs?: number,
    ): Promise<boolean> => {
      try {
        const started = await play(
          offset,
          scheduleDelay,
          scheduleDeadlineMs,
          occurrenceStillCurrent,
          {
            timing: 'catch-up',
            // A Standard guest follows its host's PLAY with its screen off, on
            // a clock that kept running (RO-01, App 9.0.851).
            hiddenStart: 'continuous-clock',
            onRecoveredStarted: publishStartedPlay,
          },
        );
        if (started) publishStartedPlay();
        return started;
      } catch (error) {
        log.warn('[Guest] Failed to apply authoritative PLAY:', error);
        return false;
      }
    };

    const timing = resolveFilePlayTiming(
      playTimeline.time,
      playTimeline.setAt,
      playTimeline.monotonicSetAt,
    );
    const started = await startOwnedFile(
      timing.offset,
      timing.scheduleDelay,
      timing.scheduleDeadlineMs,
    );
    if (started) {
      log.debug(
        `[SharedClock] Scheduled play in ${timing.scheduleDelay * 1000}ms at ${timing.offset.toFixed(2)}s (WebAudio)`,
      );
    }
  } else {
    // Remote guest: no queue file arrives via P2P; wait for remote share.
    if (isRemoteGuest() || isGuestR2FileDelivery(incomingQueueItemId)) {
      handleRemoteGuestPlay(
        data,
        incomingQueueItemId,
        incomingItem,
        playTimeline.time,
        playTimeline.setAt,
        playTimeline.monotonicSetAt,
      );
      return;
    }
    queuePlayTimeline();
    log.debug(`[Guest] Storing pending play time: ${time}`);

    // If PLAY targets the current queue item but neither its resident buffer nor an inbound
    // pipeline exists, request the current file. Never do this while transfer
    // state is RECEIVING/PROCESSING: its watchdog owns resume-based recovery,
    // and a second request could restart a healthy partial transfer.
    const lifecycleNow = getState('playback.lifecycle');
    const transferStateNow = getState('transfer.state');
    if (
      (lifecycleNow === PLAYBACK_STATE.IDLE || lifecycleNow === PLAYBACK_STATE.FAILED) &&
      transferStateNow !== TRANSFER_STATE.RECEIVING &&
      transferStateNow !== TRANSFER_STATE.PROCESSING
    ) {
      const trackName = incomingItem.name || (data.name as string) || '';
      log.info('[Guest] PLAY for current queue item with no buffer/pipeline; requesting file');
      requestCurrentFile(incomingQueueItemId, trackName, 'no_buffer');
    }
  }
}

function handlePauseMsg(data: Record<string, unknown>, conn?: DataConnection): void {
  // Drop PAUSE frames not arriving via hostConn. Without this, a malicious
  // guest can send {type:'pause', endOfPlaylist:true} to the host — the
  // endOfPlaylist branch below stops host audio, clears currentTrackMeta,
  // clears the selected queue item, and shows the "playlist ended" toast.
  // A single raw frame from any session participant would otherwise disrupt
  // host playback, so apply the same authoritative-connection boundary as the
  // chat handlers.
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;

  // Ignore PAUSE during system audio mode
  if (isSystemAudioOwner()) return;
  // Ignore PAUSE in YouTube mode — YouTube uses YOUTUBE_STATE/YOUTUBE_STOP instead
  if (isYouTubeOwner()) return;

  const rawTime = Number(data.time);
  const time = Number.isFinite(rawTime) && rawTime >= 0 ? rawTime : 0;
  const endOfPlaylist = !!data.endOfPlaylist;
  const rawQueueItemId = data.queueItemId;
  if (rawQueueItemId !== null && !isQueueItemId(rawQueueItemId)) return;
  const incomingQueueItemId = rawQueueItemId as QueueItemId | null;
  const currentQueueItemId = getCurrentQueueItemId();

  // A delayed pause for a previous occurrence must not stop its successor.
  // Terminal end-of-playlist uses null as the authoritative deselection.
  if (
    (!endOfPlaylist && incomingQueueItemId !== currentQueueItemId) ||
    (endOfPlaylist && incomingQueueItemId !== null && incomingQueueItemId !== currentQueueItemId)
  ) {
    log.debug(
      `[Guest] Stale PAUSE ignored: current=${currentQueueItemId ?? '-'}, pause=${incomingQueueItemId ?? '-'}`,
    );
    return;
  }

  bus.emit('sync:diagnostic-standard-command', {
    trackKey: endOfPlaylist ? null : incomingQueueItemId,
    playing: false,
    positionSeconds: time,
  });

  // A PAUSE ordered after a PLAY supersedes any copy of that PLAY currently
  // suspended on connection-route classification.
  _guestPlayIntentEpoch += 1;
  releaseActiveGuestFileRouteLoader();

  // Authoritative host command — release any local lock-screen pause. Both
  // ends end up paused here; a later host PLAY then resumes this guest.
  setLocalFilePaused(false);

  // If host pauses, cancel any deferred play that was waiting for a
  // download/preload to finish. Otherwise, a guest who completes their
  // download while the host is paused will erroneously auto-start playback.
  setPendingPlayTime(undefined);

  // Host reached end of playlist (Repeat OFF). Short-circuit: skip the
  // regular pause() path. Just stop everything and clear the stale track
  // meta so title/indicator mirror the host's reset.
  if (endOfPlaylist) {
    clearGuestFilePause();
    log.debug('[Guest] Host signalled end of playlist. Clearing track meta');
    setPlaybackTrackMeta(null);
    // Mirror host's deselected state so operator guest's togglePlay
    // also redirects to playTrack(0) instead of resuming stale audio.
    selectQueueItemById(null);
    setState('player.pausedAt', 0);
    // The ended track can still be on its way to this device.
    stopAllMedia({ cancelInFlight: true });
    cancelIncomingFileTransfer('end-of-playlist');
    cancelRemoteShareWait('end-of-playlist');
    // An end after which nothing played names its reason, over any other notice.
    showToast(t(data.nothingPlayable ? 'error.all_tracks_failed' : 'toast.playlist_ended'), {
      givesWay: !data.nothingPlayable,
    });
    return;
  }

  // A late-joining guest can receive the host's PAUSE bootstrap before it has
  // an AudioBuffer or an active transport. pause() deliberately no-ops in that
  // state, so retain the authoritative rendezvous time independently of the
  // concrete transport and use it once the file becomes playable.
  setState('player.pausedAt', time);
  if (incomingQueueItemId) {
    rememberGuestFilePause(incomingQueueItemId, time, data.reason === 'stop');
  }

  // Stop makes the host drop a track that it was still loading, so nothing
  // follows the announcement. The next Play announces the track again. A device
  // on another network waits for a link instead, which says less: its own
  // deadline ends that wait.
  if (
    data.reason === 'stop' &&
    incomingQueueItemId &&
    getState('playback.lifecycle') === PLAYBACK_STATE.DOWNLOADING &&
    getState('transfer.state') === TRANSFER_STATE.IDLE &&
    !isRemoteGuest() &&
    !isGuestR2FileDelivery(incomingQueueItemId)
  ) {
    stopAllMedia({ cancelInFlight: true });
    cancelIncomingFileTransfer('host-stopped');
    // After 15 seconds of waiting this device began to ask for the file.
    resetRecoveryAuthority();
    return;
  }

  const isUserPause = data.reason === 'pause';
  // Stop the concrete WebAudio node before moving semantic state to PAUSED.
  // pause() intentionally no-ops once file ownership is already paused, so
  // doing the lifecycle transition first can leave audio audible while the UI
  // looks stopped.
  pause(time, { holdVisualizer: isUserPause });
  if (incomingQueueItemId) showHostPausedFile(incomingQueueItemId, data.reason);

  // Regular PAUSE enters PAUSED only after the transport has stopped;
  // endOfPlaylist=true returned through the terminal branch above.
  transition({ type: 'PAUSE', time, queueItemId: incomingQueueItemId, endOfPlaylist });
}

/** The room's running file for one device, which joins it without moving the others. */
function createRunningFilePlay(queueItemId: QueueItemId): AnyProtocolMsg {
  const item = getQueueItemById(queueItemId);
  // Running late joins need no future anchor. During a shared start,
  // retain it so a joining guest cannot begin before the coordinator.
  const hostStartAt = getStandardHostPendingFileStartAt();
  return {
    type: MSG.PLAY,
    time: getTrackPosition(),
    queueItemId,
    name: getState('files.current')?.name || item?.name || item?.file?.name || null,
    ...(hostStartAt === undefined ? {} : { hostStartAt }),
  };
}

/**
 * An operator's Play that must load its row first. When it starts the list
 * over, shuffle begins at the front of its order.
 */
function loadRowForOperatorPlay(
  queueItemId: QueueItemId,
  requestedBy: DataConnection,
  startsList = false,
): void {
  void loadPlaylistModule()
    .then((mod) => {
      const front =
        startsList && getState('playlist.isShuffle') ? mod.getShuffleStartQueueItemId() : null;
      return mod.playTrack(front ?? queueItemId, undefined, {
        explicitPlaybackIntent: true,
        requestedBy,
      });
    })
    .catch((error) => {
      log.warn('[Playback] Failed to load the playlist for an operator play request:', error);
      showToast(t('error.network_generic'));
    });
}

async function handleRequestPlay(
  data: Record<string, unknown>,
  conn: DataConnection,
): Promise<void> {
  // Host handles OP's request to play
  const hostConn = getState('network.hostConn');
  if (hostConn) return; // Only Host executes

  if (!verifyOperator(conn, data)) {
    log.warn(`[Playback] Rejected request-play from non-OP: ${conn?.peer}`);
    return;
  }
  if (refuseOperatorRequestDuringShare(conn)) return;

  const currentQueueItemId = getCurrentQueueItemId();
  const playlistItems = getState('playlist.items') || [];

  // Deselected state (post end-of-playlist): an explicit Play for the first
  // visible row starts the list over instead of trying to resume stale PCM.
  if (currentQueueItemId === null && playlistItems[0]) {
    const firstQueueItemId = playlistItems[0].queueItemId;
    if (data.queueItemId !== firstQueueItemId) {
      log.debug('[Playback] Ignoring stale REQUEST_PLAY');
      return;
    }
    loadRowForOperatorPlay(firstQueueItemId, conn, true);
    return;
  }
  if (data.queueItemId !== currentQueueItemId) {
    log.debug('[Playback] Ignoring stale REQUEST_PLAY');
    return;
  }

  // Like the host's own Play in the gap after a natural end.
  if (advanceEndedTrackNow(() => verifyOperator(conn, data), conn)) return;

  const pausedAt = getState('player.pausedAt') || 0;
  const rawTime = Number(data.time);
  const time = Number.isFinite(rawTime) && rawTime >= 0 ? rawTime : pausedAt;
  if (!currentQueueItemId) return;

  // A busy pipeline still holds the previous track's AudioBuffer. Ignore the
  // request; decode completion owns whether the newly selected track plays.
  if (isFilePipelineBusyForPlay()) {
    log.debug('[Playback] Ignoring REQUEST_PLAY while file pipeline is preparing');
    notifyRequester(conn, 'toast.sync_not_ready');
    return;
  }

  const currentResident = getState('files.current');
  if (
    !getCurrentAudioBuffer() ||
    !currentResident ||
    currentResident.queueItemId !== currentQueueItemId
  ) {
    // Like the host's own Play: a file this host no longer holds is loaded again.
    if (getQueueItemById(currentQueueItemId)?.type === 'file' && !getState('demo.active')) {
      loadRowForOperatorPlay(currentQueueItemId, conn);
    } else {
      notifyRequester(conn, 'toast.sync_not_ready');
    }
    return;
  }

  // The room already plays this file: keep its position and bring in only the
  // device that asked, whose own position is where it stopped.
  if (isPlaybackPlayingFile()) {
    safeSend(conn, createRunningFilePlay(currentQueueItemId));
    return;
  }

  // This start takes the place of a repeat that waits after the track ended.
  cancelEndedAdvance();
  await startHostFileAndBroadcastPlay({
    time,
    queueItemId: currentQueueItemId,
    shouldApply: () => verifyOperator(conn, data),
    requestedBy: conn,
    context: 'operator play request',
  });
  // SharedClock handles sync
}

function handleRequestPause(data: Record<string, unknown>, conn: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  if (!verifyOperator(conn, data)) {
    log.warn(`[Playback] Rejected request-pause from non-OP: ${conn?.peer}`);
    return;
  }
  // The requester may believe that a file plays: tell it about a share. pause()
  // would turn a share or a video into a paused file on this device alone.
  if (refuseOperatorRequestDuringShare(conn)) return;
  if (data.queueItemId !== getCurrentQueueItemId()) {
    log.debug('[Playback] Ignoring stale REQUEST_PAUSE');
    return;
  }
  if (isYouTubeOwner()) {
    bus.emit('youtube:toggle-play', false);
    return;
  }

  cancelEndedAdvance();
  const currentQueueItemId = getCurrentQueueItemId();
  pause();
  broadcast({
    type: MSG.PAUSE,
    time: getState('player.pausedAt'),
    queueItemId: currentQueueItemId,
    reason: 'pause',
  });
}

async function handleRequestSeek(
  data: Record<string, unknown>,
  conn: DataConnection,
): Promise<void> {
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  if (!verifyOperator(conn, data)) {
    log.warn(`[Playback] Rejected request-seek from non-OP: ${conn?.peer}`);
    return;
  }
  if (data.queueItemId !== getCurrentQueueItemId()) {
    log.debug('[Playback] Ignoring stale REQUEST_SEEK');
    return;
  }
  // Live audio has no position to move to.
  if (isSystemAudioOwner()) return;

  // The protocol rejects negative requests, but this handler remains defensive
  // because tests and future internal callers can bypass protocol dispatch.
  // Publish one canonical value so host state and every guest receive the same
  // position even when an OP sends a stale/out-of-range seek.
  const time = canonicalizeRequestedSeekTime(data.time);
  const currentQueueItemId = getCurrentQueueItemId();

  // YouTube seek
  if (isYouTubeOwner()) {
    // A kept request asks for the operator's permission again when it runs.
    const seekAgain = (): void => {
      handleRequestSeek(data, conn).catch((e) => log.warn('[Playback] Kept seek failed:', e));
    };
    if (deferPastStandardHostManualOffset(seekAgain)) return;
    bus.emit('youtube:seek-to', time);
    return;
  }

  // A busy file pipeline still holds the previous track's AudioBuffer. Keep
  // this guard after YouTube handling because file lifecycle state must not
  // block seeks owned by another playback mode.
  if (isFilePipelineBusyForPlay()) {
    log.debug('[Playback] Ignoring REQUEST_SEEK while file pipeline is preparing');
    notifyRequester(conn, 'toast.sync_not_ready');
    return;
  }

  if (isPlaybackPlayingFile()) {
    const currentResident = getState('files.current');
    if (
      !currentQueueItemId ||
      !currentResident ||
      currentResident.queueItemId !== currentQueueItemId
    ) {
      log.debug('[Playback] Ignoring REQUEST_SEEK without the selected resident file');
      return;
    }
    await startHostFileAndBroadcastPlay({
      time,
      queueItemId: currentQueueItemId,
      shouldApply: () => verifyOperator(conn, data),
      requestedBy: conn,
      context: 'operator seek request',
    });
  } else if (currentQueueItemId && getState('files.current')?.queueItemId !== currentQueueItemId) {
    // A Stop during its load leaves a row selected without its file. A move in
    // it would send every participant to ask for one.
    notifyRequester(conn, 'player.no_media');
  } else {
    movePausedHostFile(
      time,
      currentQueueItemId,
      'operator seek request',
      () => verifyOperator(conn, data),
      conn,
    );
  }
  // SharedClock handles sync
}

function handleRequestSkipTime(data: Record<string, unknown>, conn: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  if (!verifyOperator(conn, data)) {
    log.warn(`[Playback] Rejected request-skip-time from non-OP: ${conn?.peer}`);
    return;
  }
  if (data.queueItemId !== getCurrentQueueItemId()) {
    log.debug('[Playback] Ignoring stale REQUEST_SKIP_TIME');
    return;
  }

  const sec = Number(data.sec);
  if (!Number.isFinite(sec)) return;
  skipTime(sec, () => verifyOperator(conn, data), conn);
}

// ─── Init ──────────────────────────────────────────────────────────

export function initPlayback(): void {
  clearGuestFilePause();
  initOperatorSeek();
  registerHandlers({
    [MSG.PLAY]: handlePlayMsg,
    [MSG.PAUSE]: handlePauseMsg,
    [MSG.REQUEST_PLAY]: handleRequestPlay,
    [MSG.REQUEST_PAUSE]: handleRequestPause,
    [MSG.REQUEST_SEEK]: handleRequestSeek,
    [MSG.REQUEST_SKIP_TIME]: handleRequestSkipTime,
  });

  // Stop all media (called from youtube player before loading)
  bus.on('player:stop-all-media', (options) => {
    _guestPlayIntentEpoch += 1;
    releaseActiveGuestFileRouteLoader();
    stopAllMedia(options);
  });
  bus.on('player:unavailable-file-selected', selectUnavailableFile);

  bus.on('system-audio:host-started', () => {
    _guestPlayIntentEpoch += 1;
    releaseActiveGuestFileRouteLoader();
  });

  // Long background resume recovery: rebuild/re-arm the current file source at
  // the logical position without surfacing a manual-sync toast.
  bus.on('playback:refresh-current-position', (reason) => {
    if (!isPlaybackPlayingFile()) return;
    const identity = captureLocalFileOutputIdentity();
    if (!identity) return;
    // A background resume may occur during a track change, while the resident
    // buffer still belongs to the previous track. Decode completion owns restart.
    if (isFilePipelineBusyForPlay()) return;
    // Preserve the instant represented by `position` across any asynchronous
    // AudioContext health/setup work inside play(). The absolute deadline
    // makes a necessary rebuild catch up instead of restarting at stale time.
    // A source still waiting for the shared start retains that future anchor.
    const capturedAt = getLocalFilePendingStartDeadlineMs() ?? performance.now();
    const position = getTrackPosition();
    // A standard host can return after its canonical wall timeline already
    // crossed the track boundary while Web Audio was frozen. Replaying exactly
    // at duration would be sanitized to duration - 100ms and briefly resurrect
    // the ended occurrence. Let the canonical end owner advance it instead.
    if (isActiveStandardRoomCoordinator() && handleEnded()) return;
    void play(position, 0, capturedAt, () => isLocalFileOutputIdentityCurrent(identity), {
      outputOnly: true,
      refreshAfterAudioRecovery:
        reason === 'audio-context-recovered' || reason === 'output-behind-room',
    }).catch((error) => log.warn('[Playback] Failed to refresh the current file position:', error));
  });

  // Safety polling: periodically check if track ended (called from UI loop)
  bus.on('player:check-ended', () => {
    handleEnded();
  });

  // Clear previous track state (called from transfer module during track switch)
  bus.on('storage:clear-previous-track', (context) => {
    if (context === 'session-change') setLastClearedQueueItemId(null);
    clearPreviousTrackState(context);
  });

  // Storage file ready: finalize guest download processing
  bus.on('storage:file-ready', async (filename, sessionId, isPreload, queueItemId) => {
    if (!isQueueItemId(queueItemId) || !Number.isSafeInteger(sessionId) || sessionId <= 0) return;
    if (isPreload) {
      // Preload files are handled by preload module via storage:preload-file-ready
      bus.emit('storage:preload-file-ready', filename, sessionId, queueItemId);
      return;
    }

    // Only guest processes incoming files (Host loads directly)
    const hostConn = getState('network.hostConn');
    if (!hostConn) return;
    const loadSessionId = getActiveLoadSessionId();

    // Session + queue occurrence identify the completed transfer. A filename is
    // display metadata and may only veto an inconsistent event; it must never
    // revive bytes from a superseded same-name transfer.
    const isCurrentCompletion = (): boolean => {
      const localSid = getState('transfer.localSessionId');
      const meta = getState('transfer.meta');
      return (
        getState('network.hostConn') === hostConn &&
        getActiveLoadSessionId() === loadSessionId &&
        sessionId === localSid &&
        sessionId === meta?.sessionId &&
        queueItemId === meta?.queueItemId &&
        queueItemId === getCurrentQueueItemId() &&
        getQueueItemById(queueItemId) !== null &&
        !!filename &&
        filename === meta?.name
      );
    };

    const meta = getState('transfer.meta');
    const activeSessionAndName =
      sessionId === getState('transfer.localSessionId') &&
      sessionId === meta?.sessionId &&
      !!filename &&
      filename === meta?.name;

    if (
      activeSessionAndName &&
      (meta?.queueItemId !== queueItemId || getCurrentQueueItemId() !== queueItemId)
    ) {
      log.warn(
        `[Playback] Completed transfer lost queue identity; requesting selected file (sid=${sessionId}, filename=${filename})`,
      );
      cleanupStoredFile(queueItemId, filename, false, sessionId);
      setState('transfer.receivedCount', 0);
      setPlaybackTransferState(TRANSFER_STATE.IDLE);
      showLoader(true, t('transfer.preparing_name', { name: getFileDisplayName(filename) }));
      const selectedQueueItemId = getCurrentQueueItemId();
      const selectedItem = getQueueItemById(selectedQueueItemId);
      if (selectedQueueItemId && selectedItem) {
        requestCurrentFile(selectedQueueItemId, selectedItem.name, 'file_ready_identity_mismatch');
      }
      return;
    }

    if (!isCurrentCompletion()) {
      log.debug(
        `[Playback] storage:file-ready dropped: stale identity (qid=${queueItemId}, sid=${sessionId})`,
      );
      return;
    }

    const file = await readStoredFile(queueItemId, filename, false, sessionId);
    // The RAM read is asynchronous; ownership may have changed while it was
    // pending. Revalidate the connection and cancellation owner as well as
    // the transfer tuple before starting a new decode or changing its loader.
    if (!isCurrentCompletion()) {
      log.debug(
        `[Playback] storage:file-ready dropped after read: superseded (qid=${queueItemId}, sid=${sessionId})`,
      );
      return;
    }
    if (!file) {
      log.error('[Playback] Failed to read file:', filename);
      showLoader(false);
      return;
    }

    // Lifecycle: all chunks received and assembled → DOWNLOADING → DECODING.
    // finalizeGuestFile will emit DECODE_SUCCESS next; without this FILE_END
    // beat, that transition would be rejected because we'd still look to
    // the state machine like we're DOWNLOADING.
    transition({ type: 'FILE_END', queueItemId });

    await finalizeGuestFile(file, queueItemId, sessionId);
  });

  // Use preloaded track (skip download, decode from preload cache)
  bus.on('storage:use-preloaded', (queueItemId, name, sessionId, awaitedResident) => {
    if (
      !isQueueItemId(queueItemId) ||
      !getQueueItemById(queueItemId) ||
      getCurrentQueueItemId() !== queueItemId
    ) {
      return;
    }
    log.debug(`[Playback] Using preloaded track: ${queueItemId} (${name})`);

    // Tear down any previous waiter before starting this one — otherwise
    // rapid track switches (A→B while both waiting) would leave A's
    // progress listener alive alongside B's, causing closure cross-talk.
    if (_activePreloadWaiterCleanup) {
      _activePreloadWaiterCleanup();
      _activePreloadWaiterCleanup = null;
    }

    // (lifecycle is already AWAITING_PRELOAD or DECODING+PRELOAD_PROMOTED
    //  by the caller's transition() — shouldSkipIncomingFile() returns true.)

    // A cancelled native decode may still own the promoted current Blob.
    const ready = awaitedResident ?? getPreloadActivationResident(queueItemId);
    const readyMatches =
      ready?.queueItemId === queueItemId &&
      (sessionId === undefined || ready.sessionId === sessionId);
    if (ready && readyMatches) {
      // activatePreloadedTrack deduplicates a repeated notification for the
      // exact Blob and supersedes only when the target really changed.
      activatePreloadedTrack(ready, awaitedResident);
    } else {
      // Blob not ready yet — set progress-aware watchdog. Will be triggered
      // by storage:file-ready → storage:preload-file-ready → use-preloaded re-emit.
      log.debug('[Playback] Preload blob not ready yet, waiting for download completion...');

      // Progress-aware watchdog
      // ────────────────────────────────────
      // Serialized preload transfers may take arbitrarily longer than one
      // stall window on slow links. Forward progress is the liveness signal;
      // only a true no-progress interval may start duplicate main recovery.
      const PRELOAD_WATCHDOG_STALL_MS = 10_000; // no-progress timeout
      let lastProgressChunk = -1;
      let lastProgressSessionId: number | undefined;
      let disposed = false;

      const cleanup = (): void => {
        if (disposed) return;
        disposed = true;
        clearManagedTimer('preload-blob-watchdog');
        _unsubWatchdog();
        _unsubProgress();
        if (_activePreloadWaiterCleanup === cleanup) {
          _activePreloadWaiterCleanup = null;
        }
      };

      const installStallTimer = (): void => {
        if (disposed) return;
        clearManagedTimer('preload-blob-watchdog');
        setManagedTimer('preload-blob-watchdog', onWatchdogFire, PRELOAD_WATCHDOG_STALL_MS);
      };

      function onWatchdogFire(): void {
        if (disposed) return;
        cleanup();
        // Lifecycle drives the check. If we've left AWAITING_PRELOAD, the blob
        // arrived or got superseded — no recovery needed.
        if (
          getState('playback.lifecycle') !== PLAYBACK_STATE.AWAITING_PRELOAD ||
          getCurrentQueueItemId() !== queueItemId
        ) {
          return;
        }
        log.warn('[Preload] Preloaded blob not available: stall timeout');
        // shouldSkipIncomingFile() will return false once host's response
        // FILE_PREPARE transitions us out of AWAITING_PRELOAD into DOWNLOADING.
        showLoader(false);
        // Request the file from the host after a confirmed stall.
        const hostConn = getState('network.hostConn');
        if (hostConn?.open) {
          showLoader(true, t('transfer.file_requesting'));
          const owner = beginFileRequest(hostConn, queueItemId, sessionId);
          sendFileRequest(owner, {
            type: MSG.REQUEST_DATA_RECOVERY,
            nextChunk: 0,
            fileName: name,
          });
        }
      }

      // Clear watchdog when we transition out of AWAITING_PRELOAD (blob
      // arrived → DECODING, superseded → DOWNLOADING, etc.).
      // Subscribe to lifecycle so watchdog cleanup follows the source of truth.
      const _unsubWatchdog = bus.on('state:playback.lifecycle', (val: unknown) => {
        if (val !== PLAYBACK_STATE.AWAITING_PRELOAD) cleanup();
      });

      // Progress-aware reset: watch preload.sessionState changes. When the
      // session matching our track advances its nextExpectedChunk, reset the
      // stall timer. Session/lifecycle ownership bounds the wait itself.
      const _unsubProgress = bus.on('state:preload.sessionState', () => {
        if (disposed) return;
        if (getState('playback.lifecycle') !== PLAYBACK_STATE.AWAITING_PRELOAD) return;
        if (getCurrentQueueItemId() !== queueItemId) return;

        const sessionState = getState('preload.sessionState');
        for (const [sid, session] of sessionState) {
          if (session.skipped || session.finalized) continue;
          // Match by stable queue occurrence. Name and indexHint are display
          // metadata and cannot own a transfer across reorder.
          if (session.queueItemId !== queueItemId) continue;
          if (sessionId !== undefined && sid !== sessionId) continue;
          const prog = session.nextExpectedChunk || 0;
          // The host restarts a transfer interrupted by ICE from chunk 0; its
          // progress counts from that new start, not the old high-water mark.
          const restarted = sid === lastProgressSessionId && prog < lastProgressChunk;
          if (prog > lastProgressChunk || restarted) {
            lastProgressChunk = prog;
            lastProgressSessionId = sid;
            installStallTimer(); // reset stall timer on any forward progress
          }
          break;
        }
      });

      _activePreloadWaiterCleanup = cleanup;
      installStallTimer();
    }
  });

  // Publish the received percentage with its label and fill in one render.
  bus.on('storage:transfer-progress', (progress, _total) => {
    showLoader(true, t('transfer.receiving'), undefined, { transferPercent: progress });
  });

  // Host: Send playback state to newly connected peer (late-join bootstrap)
  // NOTE: File transfer is deferred to 'orchestrator:peer-type-detected' below,
  // because isDataTarget is still false at this point (ICE detection pending).
  bus.on('network:peer-connected', (conn) => {
    if (!conn?.open) return;

    // Only Host bootstraps guests
    const hostConn = getState('network.hostConn');
    if (hostConn) return;
    if (getState('demo.active')) return;

    const playback = getPlaybackModeActivity();
    const isFilePlaying = isPlaybackPlayingFile(playback);
    const isFilePauseLike = isPlaybackPausedOrPendingFile(playback);
    const isSystemAudioPlaying = isPlaybackPlayingSystemAudio(playback);
    const isYouTubeActive = isPlaybackActiveYouTube(playback);
    const currentQueueItemId = getCurrentQueueItemId();
    const currentItem = getQueueItemById(currentQueueItemId);
    const currentResident = getState('files.current');

    // Send playback state (time-sync for late joiners)
    try {
      const nowPos = getTrackPosition();
      // System audio: send start message instead of PLAY/PAUSE (media call handled by system-audio-host)
      if (isSystemAudioPlaying) {
        // The fifth device causes the active share to stop. Do not briefly
        // bootstrap its placeholder before the capture listener sends STOP.
        if (hasSystemAudioDeviceCapacity()) {
          conn.send(createSystemAudioStartFrame());
        }
      } else if (isYouTubeActive) {
        // YouTube publishes its own late-join state.
      } else if (
        isFilePlaying &&
        currentQueueItemId &&
        currentItem &&
        currentResident?.queueItemId === currentQueueItemId
      ) {
        conn.send(createRunningFilePlay(currentQueueItemId));
      } else if (isFilePlaying) {
        log.warn('[Playback] Bootstrap PLAY skipped: selected queue identity is unavailable');
      } else if (!isYouTubeActive) {
        // IDLE or PAUSED: Send pause to sync position
        conn.send({
          type: MSG.PAUSE,
          time: nowPos,
          queueItemId: currentQueueItemId,
          reason: isFilePauseLike ? 'pause' : 'stop',
        });
      }
      // YouTube state is handled by youtube/player.ts bootstrap
      log.debug('[Playback] Bootstrap: sent playback state to new peer');
    } catch (e) {
      log.warn('[Playback] Bootstrap send failed:', e);
    }
  });

  // Host: Send current file when a peer first joins (post-ICE evaluation).
  // Re-evaluations from topology changes (e.g. another peer leaving) reuse
  // 'peer-evaluated' for routing only — bootstrapping the file again would
  // re-trigger 'storage:transfer-progress' on a peer that already has it.
  async function bootstrapLocalPeerFile(peerId: string, reason: string): Promise<void> {
    const hostConn = getState('network.hostConn');
    if (hostConn) return; // Only Host
    if (getState('demo.active')) return;

    const currentQueueItemId = getCurrentQueueItemId();
    const item = getQueueItemById(currentQueueItemId);
    if (!currentQueueItemId || !item) return;

    const peers = getState('network.connectedPeers') || [];
    const peer = peers.find((p) => p.id === peerId);
    if (!peer) return;
    const conn = peer.conn as DataConnection;
    if (!conn?.open) return;

    markLateLocalPeerForR2(peerId);

    const currentResident = getState('files.current');
    const isCurrentFile =
      item.type !== 'youtube' && currentResident?.queueItemId === currentQueueItemId;
    if (isCurrentFile) {
      const delivery = resolvePeerFileDelivery(peer, currentResident.sessionId);
      const prepare = {
        type: MSG.FILE_PREPARE,
        name: currentResident.name || item.name,
        queueItemId: currentQueueItemId,
        sessionId: currentResident.sessionId,
        size: currentResident.blob.size,
        mime: currentResident.mime || currentResident.blob.type || 'application/octet-stream',
      };
      if (delivery === 'r2') {
        safeSend(conn, {
          ...prepare,
          delivery: 'r2',
        });
        log.debug(`[Playback] Sent R2 file prepare to ${peer.label || peerId} (${reason})`);
        return;
      }
      if (delivery === 'pending') {
        log.debug(`[Playback] Deferring file bootstrap until ICE resolves for ${peerId}`);
        return;
      }
      // 'unsupported' answers only a resident without a valid transfer session.
      if (delivery !== 'direct-local' || !peer.isDataTarget) return;
    }
    if (isCurrentFile && isSystemAudioOwner()) {
      // A guest discards every byte of this file until the share ends.
      rememberMissedCurrentFile(conn);
    } else if (isCurrentFile) {
      log.debug(`[Playback] Sending current file to ${peer.label || peerId} (${reason})`);
      try {
        await unicastFile(conn, currentResident.blob, 0, currentResident.sessionId, {
          queueItemId: currentQueueItemId,
          purpose: 'bootstrap',
          isSourceCurrent: () => {
            const latest = getState('files.current');
            return (
              !isSystemAudioOwner() &&
              getCurrentQueueItemId() === currentQueueItemId &&
              latest?.queueItemId === currentQueueItemId &&
              latest.sessionId === currentResident.sessionId &&
              latest.blob === currentResident.blob
            );
          },
        });
      } catch (e: unknown) {
        log.error('[Host] unicastFile for late joiner failed', e);
        return;
      }
    }

    // The next file is independent of whether the current item is a file or YouTube.
    // Send only the atomically published preload resident.
    const preloadResident = getState('preload.ready');
    if (preloadResident && conn.open) {
      try {
        await unicastPreload(
          conn,
          preloadResident.blob,
          preloadResident.queueItemId,
          preloadResident.sessionId,
        );
      } catch (e: unknown) {
        log.error('[Host] unicastPreload for late joiner failed', e);
      }
    }
  }

  bus.on('orchestrator:peer-joined', async (peerId: string) => {
    await bootstrapLocalPeerFile(peerId, 'post-ICE');
  });

  bus.on('orchestrator:peer-data-target-ready', async (peerId: string) => {
    await bootstrapLocalPeerFile(peerId, 'data-target-ready');
  });

  log.info('[Playback] Engine initialized');
}
