/**
 * MUSIXQUARE — Playlist Management
 *
 * Manages: playlist array, repeat/shuffle modes, playTrack,
 * playNextTrack, playPrevTrack, clearPreloadState.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { t } from '../i18n/index.ts';
import { batchSetState as publishPreloadPromotion, getState, setState } from '../core/state.ts';
import { getPlaylistSubItems, getPlaylistVideoTitle } from '../youtube/queue-manifest.ts';
import { shareYouTubePlaylistInfo } from '../youtube/playlist-info.ts';
import {
  cancelStandardPlaylistSelection,
  prepareStandardPlaylistSelection,
} from '../youtube/standard-playlist.ts';
import { MSG, WARN_WHEN_CONNECTED_LOCAL_GUESTS_AT_LEAST } from '../core/constants.ts';
import { nextSessionId } from '../core/session.ts';
import { clearManagedTimer, delay, getManagedTimer, setManagedTimer } from '../core/timers.ts';
import {
  pause,
  stopAllMedia,
  getTrackPosition,
  isFilePipelineBusyForPlay,
  isFilePlayStarting,
  isSelectedFileReady,
  applyProPlaybackFileCommit,
  readRunningProFilePosition,
  fmtTime,
  startHostFileAndBroadcastPlay,
  captureFilePlayIntentGuard,
} from './transport.ts';
import { clearPreviousTrackState, loadAndBroadcastFile, loadPreloadedTrack } from './decode.ts';
import {
  newLoadEpoch,
  isCurrentLoadEpoch,
  keepAutomaticLoad,
  runAutomaticLoad,
  getCurrentAudioBuffer,
  getCurrentLoadEpoch,
  getTrackKeyFromItem,
  isAutomaticLoad,
  isPausedFileLoad,
  isTrackFailed,
  clearFailedTracks,
  markPausedFileLoad,
  setCurrentAudioBuffer,
} from './_state.ts';
import {
  partitionAudioFileCandidates,
  resolveContainerLabels,
  stripRecognizedAudioFileExtension,
} from '../media/audio-file.ts';
import { transition } from './lifecycle.ts';
import {
  beginLaterRound,
  endLaterRounds,
  getLastPlaylistVideoIndex,
  getSelectedPlaylistVideoIndex,
  isLaterRoundRow,
  resetPlaylistVideoOrder,
  startPlaylistVideoPass,
} from './playlist-video-order.ts';
import { getPreviousWalkOrigin, setPreviousWalk } from './previous-walk.ts';
import { cancelEndedAdvance, isEndedAdvanceWaiting, waitForEndedAdvance } from './ended-advance.ts';

import {
  schedulePreload,
  cancelPreloadTransfer,
  isPreloadStillNext,
  keepPreloadForYouTube,
  resetPreloadReceiveAuthority,
} from '../storage/preload.ts';
import { postCommand } from '../storage/storage.ts';
import {
  cancelIncomingFileTransfer,
  cancelOutgoingFileTransfers,
  cancelPendingBroadcast,
  resetIncomingTransferAuthority,
  sendFilePrepareByDelivery,
} from '../storage/transfer.ts';
import { broadcast, safeSend, sendToHost } from '../network/peer.ts';
import { broadcastExcept } from '../network/peer-state.ts';
import { HOST_SILENCE_MS, notifyRequester, refuseHostCommand } from '../network/host-presence.ts';
import {
  cancelYtAutoSync,
  getYouTubePlayer,
  isYouTubePlaybackIntended,
  applyProPlaybackYouTubeCommit,
  readProYouTubePosition,
  setPendingAutoSyncOnReady,
} from '../youtube/player.ts';
import {
  afterStandardHostManualOffsetTransaction,
  isStandardHostManualOffsetTransactionPending,
} from '../youtube/standard-host-manual-offset-gate.ts';
import {
  cancelYouTubeAuthorityPreparation,
  handoffSameVideoOccurrenceRestart,
  isYouTubeOccurrenceStillLoading,
  prepareYouTubeAuthorityOccurrence,
  prepareSameVideoOccurrenceRestart,
  waitForPendingYouTubePrimeBounce,
} from '../youtube/iframe.ts';
import {
  PREV_TRACK_RESTART_THRESHOLD_SEC,
  PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS,
} from '../youtube/constants.ts';
import { isYtLoadInProgress, isYtPlayerReady } from '../youtube/_state.ts';
import { isGuestBlocked } from '../network/guards.ts';
import { showRoomCapabilityRequired } from '../rooms/permission-feedback.ts';
import { registerHandlers, verifyOperator } from '../network/protocol.ts';
import {
  getPlaybackSelectionTrackMeta,
  isPlaybackIdleCompat,
  isExternalOwner,
  isSystemAudioOwner,
  isYouTubeOwner,
  setPlaybackFilePaused,
  setPlaybackIdle,
  setPlaybackTrackMeta,
} from './ownership.ts';
import {
  isSystemAudioCaptureActive,
  isSystemAudioHoldingPlayer,
} from '../audio/system-audio-policy.ts';
import type {
  AnyProtocolMsg,
  DataConnection,
  NextTrackOptions,
  PlaybackOrigin,
  PreviousTrackOptions,
  PlaylistItem,
  PlaylistTransferMode,
  QueueItemId,
} from '../types/index.ts';
import {
  addToInactivePlaylist,
  appendToInactivePlaylists,
  canAppendToPlaylistSlot,
  createPlaylistSlotsSummary,
  getActivePlaylistSlot,
  getInactivePlaylistItems,
  isPlaylistSlot,
  playlistSlotRoom,
  resetPlaylistSlots,
  swapActivePlaylist,
} from './playlist-slots.ts';
import { showToast } from '../ui/toast.ts';
import { showDialog } from '../ui/dialog.ts';
import { hasFileShareWarned, markFileShareWarned } from '../ui/large-room-warnings.ts';
import {
  cancelRemoteShareWait,
  isTooLargeForSomeGuest,
  preloadRemoteFileIfNeeded,
  shareRemoteFileIfNeeded,
} from '../share/remote-share.ts';
import { hasQueueAuthority, markQueueAuthorityReady } from '../network/queue-authority.ts';
import { resetRecoveryAuthority } from '../storage/recovery.ts';
import { getRoomContext, hasRoomCapability, isCoordinator } from '../rooms/authority.ts';
import {
  broadcastTracksAdded,
  localQueueActorName,
  queueActorNameForConnection,
} from '../chat/queue-events.ts';
import {
  acceptStandardQueueMutationRequest,
  sendStandardQueueMutationRequest,
  settleStandardQueueMutationRequest,
} from '../network/queue-mutation-authority.ts';
import { uploadStandardOperatorFiles } from '../network/operator-file-uplink-port.ts';
import {
  cancelProRoomPlaylistFileResolution,
  cancelProRoomPlaylistFilePreload,
  handleProRoomFiles,
  handleProRoomPlaylistSwitch,
  handleProRoomTrackRemoval,
  handleProRoomTrackReorder,
  handleProRoomTrackTransfer,
  isProRoomPersistentPlaylistFile,
  resolveProRoomPlaylistFile,
} from '../pro-room/media-hooks.ts';
import { freezeFileDeliveryMode } from '../share/file-delivery-policy.ts';
import {
  getProPlaybackAuthorityKey,
  isProPlaybackAuthorityToken,
  registerProPlaybackMediaEndpoint,
  routeProPlaybackCommand,
  type ProPlaybackAuthorityToken,
  type ProPlaybackCommitRequest,
  type ProPlaybackCommitResult,
  type ProPlaybackPrepareFailureReason,
  type ProPlaybackPrepareRequest,
  type ProPlaybackPrepareResult,
} from '../pro-room/playback-authority-hooks.ts';
import {
  applyPlaylistSnapshot,
  commitPlaylistItems,
  createPlaylistSnapshot,
  createQueueItemId,
  findQueueItemIndex,
  getCurrentQueueItemId,
  getCurrentQueueItemIndex,
  getQueueItemById,
  isQueueItemId,
  moveQueueItemBefore,
  selectQueueItemById,
} from './queue-model.ts';
import { refuseOperatorRequestDuringShare } from './share-refusal.ts';

interface DeferredStandardHostManualNavigation {
  token: number;
  sourceQueueItemId: QueueItemId | null;
  sourceSubIndex: number;
  context: string;
  action: () => void | Promise<void>;
}

let _deferredStandardHostManualNavigation: DeferredStandardHostManualNavigation | null = null;
let _deferredStandardHostManualNavigationToken = 0;

function isDeferredStandardHostManualNavigationSourceCurrent(
  navigation: DeferredStandardHostManualNavigation,
): boolean {
  return (
    getCurrentQueueItemId() === navigation.sourceQueueItemId &&
    (getState('youtube.currentSubIndex') ?? -1) === navigation.sourceSubIndex
  );
}

function runDeferredStandardHostManualNavigation(token: number): void {
  const navigation = _deferredStandardHostManualNavigation;
  if (!navigation || navigation.token !== token) return;

  if (!isDeferredStandardHostManualNavigationSourceCurrent(navigation)) {
    _deferredStandardHostManualNavigation = null;
    log.debug(`[Playlist] Dropping deferred ${navigation.context}: source media identity changed`);
    return;
  }

  // Clear ownership before invoking the action so an action that starts a new
  // transaction cannot be mistaken for (or overwrite) this settled intent.
  _deferredStandardHostManualNavigation = null;
  try {
    const result = navigation.action();
    if (result && typeof result.then === 'function') {
      void result.catch((error) => {
        log.warn(`[Playlist] Failed to run deferred ${navigation.context}:`, error);
      });
    }
  } catch (error) {
    log.warn(`[Playlist] Failed to run deferred ${navigation.context}:`, error);
  }
}

/**
 * A Standard host's YouTube offset edit can have a fire-and-forget iframe
 * seek/load in flight. Keep every media-identity mutation out of that window,
 * but retain the latest navigation intent so a one-shot natural ENDED or
 * unavailable-video recovery is not lost. The captured source occurrence
 * fences the replay against room/queue/sub-video changes.
 */
function deferStandardHostManualNavigation(
  context: string,
  action: () => void | Promise<void>,
): boolean {
  if (!isStandardHostManualOffsetTransactionPending()) return false;

  const token = ++_deferredStandardHostManualNavigationToken;
  _deferredStandardHostManualNavigation = {
    token,
    sourceQueueItemId: getCurrentQueueItemId(),
    sourceSubIndex: getState('youtube.currentSubIndex') ?? -1,
    context,
    action: keepAutomaticLoad(action),
  };
  afterStandardHostManualOffsetTransaction(() => runDeferredStandardHostManualNavigation(token));
  return true;
}

interface PlayTrackOptions extends PreviousTrackOptions {
  proFilePreparation?: ProRoomFilePreparation;
  /** Treat the selection as an explicit play command, including the first file. */
  explicitPlaybackIntent?: boolean;
  /** Preserve a new same-video occurrence after its previous row was removed. */
  forceNewYouTubeOccurrence?: boolean;
  /** What was left out of the files that this track came with. The ready notice says it first. */
  leftOutNotice?: string;
  /** Next or Previous inside a YouTube playlist row, not a new start in it. */
  continuesVideoOrder?: boolean;
  /** The queue led to this row, and nobody chose it. Previous enters a YouTube playlist at its end. */
  queueStep?: 'next' | 'previous';
  /** Explicit proof that this invocation applies a canonical PRO frame. */
  proAuthority?: ProPlaybackAuthorityToken;
  /** PREPARE loads/cues this occurrence without starting it. */
  proAuthorityPreparation?: {
    positionSeconds: number;
    youtubeSubIndex: number | null;
    youtubeVideoId: string | null;
    /**
     * The exact video is already resident in the persistent iframe, or (for
     * a missed-READY catch-up) still loading there for this occurrence.
     */
    reuseResidentYouTube?: boolean;
  };
}

/** A PRO PREPARE loads its file paused at the server position. */
interface ProRoomFilePreparation {
  queueItemId: QueueItemId;
  positionSeconds: number;
}

/** What the file load of one load epoch does once its file is ready. */
let _localFileLoad: { epoch: number; willStart: () => boolean } | null = null;

function beginLocalFileLoad(
  epoch: number,
  staysPaused: () => boolean,
  willStart: () => boolean,
): void {
  _localFileLoad = { epoch, willStart };
  markPausedFileLoad(epoch, staysPaused);
}

/** The file is ready: from here on, playback itself says what the room does. */
function endLocalFileLoad(): void {
  _localFileLoad = null;
  markPausedFileLoad(null);
}

/** Whether the host's current track plays or a start of it is on its way. */
function isCurrentTrackPlayingOrStarting(): boolean {
  if (isEndedAdvanceWaiting()) return true;
  const advancesAfterFailure = getManagedTimer('decode-fail-advance') !== null;
  if (
    _localFileLoad &&
    isCurrentLoadEpoch(_localFileLoad.epoch) &&
    (isFilePipelineBusyForPlay() || advancesAfterFailure)
  ) {
    return _localFileLoad.willStart();
  }
  if (advancesAfterFailure) return !isPausedFileLoad(getCurrentLoadEpoch());
  if (isYouTubeOwner()) return isYouTubePlaybackIntended();
  return getState('playback.activity') === 'playing' || isFilePlayStarting();
}

function isYouTubePlayerHolding(videoId: string | null): boolean {
  try {
    return !!videoId && getYouTubePlayer()?.getVideoData?.()?.video_id === videoId;
  } catch {
    return true;
  }
}

function startLocalFileAndBroadcastPlay({
  time,
  queueItemId,
  name,
  shouldApply,
  requestedBy,
  context,
}: {
  time: number;
  queueItemId: QueueItemId;
  name?: string;
  shouldApply?: () => boolean;
  requestedBy?: DataConnection;
  context: string;
}): void {
  startHostFileAndBroadcastPlay({
    time,
    queueItemId,
    name,
    // Local/offline playback is valid without a live room. The shared kernel
    // separately snapshots coordinator authority and publishes only while
    // that exact Standard-room authority remains current.
    shouldApply: () => !!getQueueItemById(queueItemId) && shouldApply?.() !== false,
    requestedBy,
    context,
  }).catch((error) => {
    log.warn(`[Playlist] Failed to start ${context} outside its transport boundary:`, error);
  });
}

function observePlayTrack(promise: Promise<void>, context: string): void {
  void promise.catch((error) => log.warn(`[Playlist] Failed to ${context}:`, error));
}

function clampRestorePosition(positionSeconds: number): number {
  const position = Number.isFinite(positionSeconds) ? Math.max(0, positionSeconds) : 0;
  const duration = getCurrentAudioBuffer()?.duration;
  if (!duration || !Number.isFinite(duration) || duration <= 0) return position;
  return Math.min(position, Math.max(0, duration - 0.001));
}

// ─── Shuffle Order (Fisher-Yates) ──────────────────────────────────
// A persistent permutation of queue occurrence IDs so that prev/next in shuffle
// mode traverse a stable order — going back and then forward returns to the
// same track. A new order starts at the current track, so one pass plays every
// track once. Regenerated on:
//   - shuffle toggled ON
//   - another playlist becomes active
// Removal and reorder keep it, new occurrences join the part that has not
// played yet, and repeat-all replays it. A YouTube playlist is one row here;
// playlist-video-order.ts shuffles the videos inside it.

let _shuffleOrder: QueueItemId[] = [];
let _shufflePosition = 0;
interface PlaylistQueueModeState {
  repeatMode: 0 | 1 | 2;
  shuffleEnabled: boolean;
  shuffleOrder: QueueItemId[];
}

function isQueueIdle(): boolean {
  return isPlaybackIdleCompat();
}

function installShuffleOrder(order: readonly QueueItemId[]): boolean {
  const changed =
    order.length !== _shuffleOrder.length ||
    order.some((queueItemId, index) => queueItemId !== _shuffleOrder[index]);
  _shuffleOrder = [...order];
  const currentQueueItemId = getCurrentQueueItemId();
  const position = currentQueueItemId ? _shuffleOrder.indexOf(currentQueueItemId) : -1;
  _shufflePosition = position >= 0 ? position : 0;
  if (changed) bus.emit('playlist:shuffle-order-changed');
  return changed;
}

function isExactShufflePermutation(order: readonly QueueItemId[]): boolean {
  const playlist = getState('playlist.items') || [];
  if (order.length !== playlist.length) return false;
  const liveIds = new Set(playlist.map((item) => item.queueItemId));
  const seen = new Set<QueueItemId>();
  return order.every((queueItemId) => {
    if (!liveIds.has(queueItemId) || seen.has(queueItemId)) return false;
    seen.add(queueItemId);
    return true;
  });
}

function generateShuffleOrder(): boolean {
  const playlist = getState('playlist.items') || [];
  if (playlist.length === 0) {
    return installShuffleOrder([]);
  }
  const currentQueueItemId = getCurrentQueueItemId();
  const order = playlist
    .map((item) => item.queueItemId)
    .filter((queueItemId) => queueItemId !== currentQueueItemId);
  // Fisher-Yates in-place shuffle
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (currentQueueItemId && order.length < playlist.length) order.unshift(currentQueueItemId);
  return installShuffleOrder(order);
}

export function reconcileShuffleOrderForCurrentPlaylist(): void {
  const playlist = getState('playlist.items') || [];
  const liveIds = new Set(playlist.map((item) => item.queueItemId));
  if (_shuffleOrder.length === playlist.length && _shuffleOrder.every((id) => liveIds.has(id))) {
    installShuffleOrder(_shuffleOrder);
    return;
  }
  const survivingOrder = _shuffleOrder.filter((queueItemId) => liveIds.has(queueItemId));
  const survivingIds = new Set(survivingOrder);
  const addedIds = playlist
    .map((item) => item.queueItemId)
    .filter((queueItemId) => !survivingIds.has(queueItemId));
  const currentQueueItemId = getCurrentQueueItemId();
  if (currentQueueItemId && addedIds.includes(currentQueueItemId)) {
    // Nothing was selected before the add, so the new current track starts a pass.
    generateShuffleOrder();
    return;
  }
  // Tracks that already played keep their place. New ones land anywhere after
  // the current track, and after the next track when it is already preloaded.
  let firstPosition = currentQueueItemId ? survivingOrder.indexOf(currentQueueItemId) + 1 : 0;
  const preloadedQueueItemId = getState('preload.nextQueueItemId');
  if (preloadedQueueItemId && survivingOrder[firstPosition] === preloadedQueueItemId) {
    firstPosition += 1;
  }
  for (const queueItemId of addedIds) {
    const openPositions = survivingOrder.length - firstPosition + 1;
    const position = firstPosition + Math.floor(Math.random() * openPositions);
    survivingOrder.splice(position, 0, queueItemId);
  }
  installShuffleOrder(survivingOrder);
}

function ensureShuffleOrderValid(): void {
  reconcileShuffleOrderForCurrentPlaylist();
}

/**
 * Expose for tests, preload.ts, and decode recovery to query the next slot in
 * the row-level shuffle order without advancing the cursor.
 */
export function getShuffleNextPlayableQueueItemId(
  isCandidate: (queueItemId: QueueItemId, item: Readonly<PlaylistItem>) => boolean = () => true,
): QueueItemId | null {
  ensureShuffleOrderValid();
  const repeatMode = getState('playlist.repeatMode') || 0;
  const playlist = getState('playlist.items') || [];
  if (playlist.length <= 1) return null;

  const currentQueueItemId = getCurrentQueueItemId();
  const anchor = currentQueueItemId ? _shuffleOrder.indexOf(currentQueueItemId) : -1;
  const startPos = anchor >= 0 ? anchor : currentQueueItemId ? _shufflePosition : -1;

  for (let pos = startPos + 1; pos < _shuffleOrder.length; pos++) {
    const queueItemId = _shuffleOrder[pos];
    const item = queueItemId ? getQueueItemById(queueItemId, playlist) : null;
    if (
      queueItemId &&
      item &&
      queueItemId !== currentQueueItemId &&
      isCandidate(queueItemId, item)
    ) {
      return queueItemId;
    }
  }

  if (repeatMode !== 1) return null;

  for (let pos = 0; pos <= startPos && pos < _shuffleOrder.length; pos++) {
    const queueItemId = _shuffleOrder[pos];
    const item = queueItemId ? getQueueItemById(queueItemId, playlist) : null;
    if (
      queueItemId &&
      item &&
      queueItemId !== currentQueueItemId &&
      isCandidate(queueItemId, item)
    ) {
      return queueItemId;
    }
  }

  return null;
}

/** A file that this device could not play and has not played since. */
function isKnownUnplayable(queueItemId: QueueItemId): boolean {
  return isTrackFailed(getTrackKeyFromItem(getQueueItemById(queueItemId)));
}

/** Expose for tests & for preload.ts to query the "next in shuffle order". */
export function getShuffleNextQueueItemId(): QueueItemId | null {
  return getShuffleNextPlayableQueueItemId((queueItemId) => !isKnownUnplayable(queueItemId));
}

/** The row a pass starts with while shuffle is on and nothing is selected. */
export function getShuffleStartQueueItemId(): QueueItemId | null {
  ensureShuffleOrderValid();
  return _shuffleOrder[0] ?? null;
}

export function advanceToShuffleNextQueueItemId(
  isCandidate?: (queueItemId: QueueItemId) => boolean,
): QueueItemId | null {
  const queueItemId = getShuffleNextPlayableQueueItemId(isCandidate);
  if (queueItemId) _shufflePosition = _shuffleOrder.indexOf(queueItemId);
  return queueItemId;
}

/** Rows in the order that Next and Previous walk through them. */
export function getQueueOrder(): readonly QueueItemId[] {
  if (getState('playlist.isShuffle')) {
    ensureShuffleOrderValid();
    return _shuffleOrder;
  }
  return (getState('playlist.items') || []).map((item) => item.queueItemId);
}

/** Next leads to this row by passing the end of the order. */
function isBackAtTheFront(queueItemId: QueueItemId): boolean {
  const currentQueueItemId = getCurrentQueueItemId();
  if (!currentQueueItemId) return false;
  const order = getQueueOrder();
  return order.indexOf(queueItemId) <= order.indexOf(currentQueueItemId);
}

/**
 * The row that Previous goes back to in play order. Null when none comes before
 * the current one, unless repeat-all leads on to the last row, also when nothing
 * is selected.
 */
export function getPreviousQueueItemId(): QueueItemId | null {
  const order = getQueueOrder();
  if (order.length <= 1) return null;
  const currentQueueItemId = getCurrentQueueItemId();
  const position = currentQueueItemId ? order.indexOf(currentQueueItemId) : -1;
  if (position > 0) return order[position - 1] ?? null;
  return getState('playlist.repeatMode') === 1 ? (order[order.length - 1] ?? null) : null;
}

function resetShuffleOrder(): boolean {
  return installShuffleOrder([]);
}

export function capturePlaylistQueueModeState(): PlaylistQueueModeState {
  const repeatMode = getState('playlist.repeatMode');
  const normalizedRepeatMode: 0 | 1 | 2 = repeatMode === 1 || repeatMode === 2 ? repeatMode : 0;
  const shuffleEnabled = !!getState('playlist.isShuffle');
  if (shuffleEnabled) ensureShuffleOrderValid();
  return {
    repeatMode: normalizedRepeatMode,
    shuffleEnabled,
    shuffleOrder: shuffleEnabled ? [..._shuffleOrder] : [],
  };
}

/** With `notify`, tells the modes that differ from this device's own. */
export function applyPlaylistQueueModeState(
  state: PlaylistQueueModeState,
  notify = false,
): boolean {
  if (
    (state.repeatMode !== 0 && state.repeatMode !== 1 && state.repeatMode !== 2) ||
    typeof state.shuffleEnabled !== 'boolean' ||
    !Array.isArray(state.shuffleOrder) ||
    (state.shuffleEnabled && !isExactShufflePermutation(state.shuffleOrder)) ||
    (!state.shuffleEnabled && state.shuffleOrder.length !== 0)
  ) {
    return false;
  }
  setRepeatMode(
    state.repeatMode,
    notify && state.repeatMode !== (getState('playlist.repeatMode') || 0),
  );
  setShuffle(
    state.shuffleEnabled,
    notify && state.shuffleEnabled !== !!getState('playlist.isShuffle'),
    state.shuffleOrder,
  );
  return true;
}

// ─── Repeat / Shuffle ──────────────────────────────────────────────

function setPlaylistPressedState(element: Element, pressed: boolean): void {
  element.classList.toggle('active', pressed);
  element.setAttribute('aria-pressed', String(pressed));
}

type QueueModeFrame =
  | { type: typeof MSG.REPEAT_MODE; value: number }
  | { type: typeof MSG.SHUFFLE_MODE; value: boolean };

let _queueModeRequestId = 0;
/**
 * This administrator's newest change of each queue mode that the host has not
 * answered, with the last mode the host is known to have. The host answers in
 * order, so every frame before that answer is older than the change.
 */
const _unansweredQueueModes = new Map<
  QueueModeFrame['type'],
  { requestId: number; hostFrame: QueueModeFrame }
>();

function queueModeAnswerTimer(type: QueueModeFrame['type']): string {
  return `queue-mode-answer:${type}`;
}

function forgetUnansweredQueueMode(type: QueueModeFrame['type']): void {
  clearManagedTimer(queueModeAnswerTimer(type));
  _unansweredQueueModes.delete(type);
}

function forgetUnansweredQueueModes(): void {
  for (const type of [..._unansweredQueueModes.keys()]) forgetUnansweredQueueMode(type);
}

function requestQueueMode(next: QueueModeFrame, shown: QueueModeFrame): void {
  const requestId = ++_queueModeRequestId;
  const sent = sendToHost({
    ...(next.type === MSG.REPEAT_MODE
      ? { settingType: next.type, value: next.value }
      : { settingType: next.type, value: next.value }),
    type: MSG.REQUEST_SETTING,
    requestId,
  });
  if (!sent) return;
  const hostFrame = _unansweredQueueModes.get(next.type)?.hostFrame ?? shown;
  _unansweredQueueModes.set(next.type, { requestId, hostFrame });
  // A change the host dropped is never answered: show what the room has.
  setManagedTimer(
    queueModeAnswerTimer(next.type),
    () => {
      const unanswered = _unansweredQueueModes.get(next.type);
      forgetUnansweredQueueMode(next.type);
      if (unanswered) applyHostQueueMode(unanswered.hostFrame, false);
    },
    HOST_SILENCE_MS,
  );
}

function applyHostQueueMode(frame: QueueModeFrame, notify: boolean): void {
  if (frame.type === MSG.REPEAT_MODE) setRepeatMode(frame.value, notify);
  else setShuffle(frame.value, notify);
}

function receiveHostQueueMode(frame: QueueModeFrame, data: Record<string, unknown>): void {
  const unanswered = _unansweredQueueModes.get(frame.type);
  if (unanswered && !data._bootstrap && data.requestId !== unanswered.requestId) {
    unanswered.hostFrame = frame;
    return;
  }
  if (unanswered) forgetUnansweredQueueMode(frame.type);
  // Silent: a re-baseline (join bootstrap, OPERATOR_REVOKE resync), and the
  // answer to a press that already said its result.
  applyHostQueueMode(frame, !data._bootstrap && data.requestId === undefined);
}

export function toggleRepeat(desired?: 0 | 1 | 2): void {
  if (!hasRoomCapability('queue.mutate')) {
    showRoomCapabilityRequired('queue.mutate');
    return;
  }
  const hostConn = getState('network.hostConn');
  if (refuseHostCommand(hostConn, { type: MSG.REQUEST_SETTING })) return;
  const repeatMode = getState('playlist.repeatMode') || 0;
  const nextMode = desired ?? (repeatMode + 1) % 3;
  setRepeatMode(nextMode);

  if (hostConn) {
    requestQueueMode(
      { type: MSG.REPEAT_MODE, value: nextMode },
      { type: MSG.REPEAT_MODE, value: repeatMode },
    );
  } else {
    broadcast({ type: MSG.REPEAT_MODE, value: nextMode });
  }
}

function syncRepeatControl(mode: number): void {
  const btn = document.getElementById('btn-repeat');
  if (!btn) return;
  // Three modes do not fit aria-pressed, so the name says the current mode.
  btn.classList.toggle('active', mode === 1);
  btn.classList.toggle('active-one', mode === 2);
  btn.removeAttribute('aria-pressed');
  const nameKey =
    mode === 1
      ? 'player.repeat_all_aria'
      : mode === 2
        ? 'player.repeat_one_aria'
        : 'player.repeat_off_aria';
  btn.setAttribute('data-i18n-aria-label', nameKey);
  btn.setAttribute('aria-label', t(nameKey));
}

export function setRepeatMode(mode: number, notify = true): void {
  const prevMode = getState('playlist.repeatMode') || 0;
  setState('playlist.repeatMode', mode);
  syncRepeatControl(mode);

  if (notify) {
    if (mode === 1) showToast(t('playlist.repeat_all'));
    else if (mode === 2) showToast(t('playlist.repeat_one'));
    else showToast(t('playlist.repeat_off'));
  }

  // The "next track" that preload staged was chosen under the previous mode.
  // When repeat-one toggles in/out of 2, the intended next changes (repeat-one
  // means "replay current" which doesn't preload a different track). Also
  // sequential→repeat-all at last track flips from end-of-playlist to wrap-0.
  // Regenerate on the standard host or independently on each PRO participant.
  if (mode !== prevMode) refreshPreloadForQueueMode();
}

/** Replace the prepared next file only when the new mode picks another one. */
function refreshPreloadForQueueMode(): void {
  if (getState('network.hostConn')) return;
  const shuffleNext = getState('playlist.isShuffle') ? getShuffleNextQueueItemId() : null;
  if (!isPreloadStillNext(shuffleNext)) clearPreloadState(false, true);
  schedulePreload();
}

function syncShuffleControl(enabled: boolean): void {
  const btn = document.getElementById('btn-shuffle');
  if (!btn) return;
  // A two-state toggle: the name stays Shuffle and aria-pressed says the state.
  setPlaylistPressedState(btn, enabled);
}

export function toggleShuffle(desired?: boolean): void {
  if (!hasRoomCapability('queue.mutate')) {
    showRoomCapabilityRequired('queue.mutate');
    return;
  }
  const hostConn = getState('network.hostConn');
  if (refuseHostCommand(hostConn, { type: MSG.REQUEST_SETTING })) return;
  const isShuffle = getState('playlist.isShuffle');
  const nextShuffle = desired ?? !isShuffle;
  setShuffle(nextShuffle);

  if (hostConn) {
    requestQueueMode(
      { type: MSG.SHUFFLE_MODE, value: nextShuffle },
      { type: MSG.SHUFFLE_MODE, value: isShuffle },
    );
  } else {
    broadcast({ type: MSG.SHUFFLE_MODE, value: nextShuffle });
  }
}

export function setShuffle(
  enabled: boolean,
  notify = true,
  restoredOrder?: readonly QueueItemId[],
): void {
  const prevEnabled = getState('playlist.isShuffle');
  setState('playlist.isShuffle', enabled);
  syncShuffleControl(enabled);
  if (notify) showToast(enabled ? t('playlist.shuffle_on') : t('playlist.shuffle_off'));

  // Re-seed the Fisher-Yates permutation whenever shuffle turns ON so that
  // prev/next traverse a fresh random order. On OFF, drop the stale order.
  const orderChanged = enabled
    ? restoredOrder !== undefined && isExactShufflePermutation(restoredOrder)
      ? installShuffleOrder(restoredOrder)
      : generateShuffleOrder()
    : resetShuffleOrder();
  resetPlaylistVideoOrder();

  // Preload was chosen under the opposite mode — the stale hint may point to
  // a track that is no longer the "next" under the new mode (sequential vs
  // shuffled). Regenerate on the standard host or each PRO participant.
  if (enabled !== prevEnabled || orderChanged) refreshPreloadForQueueMode();
}

// ─── Clear Preload State ───────────────────────────────────────────

export function clearPreloadState(force = false, preserveCurrentTransfer = false): void {
  const activeTarget = getState('preload.activeTarget');
  const ready = getState('preload.ready');
  const currentQueueItemId = getCurrentQueueItemId();
  const preloadOwner = ready?.queueItemId ?? activeTarget?.queueItemId ?? null;
  const isPreloadOwnerActive =
    !force && preloadOwner !== null && preloadOwner === currentQueueItemId;

  if (getState('room.context').kind === 'pro' && preloadOwner && !isPreloadOwnerActive) {
    cancelProRoomPlaylistFilePreload(preloadOwner);
  }

  // Navigation cancels every old lane. Queue mode changes and non-current
  // removal only replace speculation: slower guests still need the exact
  // preload that has already become the host's current file.
  cancelPreloadTransfer(preloadOwner ?? undefined, !force && preserveCurrentTransfer);
  if (force) resetPreloadReceiveAuthority();

  setState('preload.nextQueueItemId', null);
  if (!isPreloadOwnerActive) {
    setState('preload.ready', null);
    setState('preload.activeTarget', null);
  }
  setState('preload.isPreloading', false);

  // Guests reset preload storage on track change, so invalidate the host's
  // per-peer preload cache as well.
  const hostConn = getState('network.hostConn');
  if (!hostConn) {
    const connectedPeers = getState('network.connectedPeers') || [];
    if (
      connectedPeers.length > 0 &&
      connectedPeers.some((p) => p.preloadedQueueItemIds?.size > 0)
    ) {
      const updatedPeers = connectedPeers.map((p) =>
        p.preloadedQueueItemIds?.size > 0
          ? { ...p, preloadedQueueItemIds: new Set<QueueItemId>() }
          : p,
      );
      setState('network.connectedPeers', updatedPeers);
    }
  }

  // Guest side
  postCommand({ command: 'STORAGE_RESET', isPreload: true });
}

// ─── Play Track ────────────────────────────────────────────────────

/** Leaving a file drops a guest's R2 download that waited behind it. */
function publishKeptNextFile(): void {
  const ready = getState('preload.ready');
  if (!(ready?.blob instanceof File)) return;
  preloadRemoteFileIfNeeded(ready.blob, ready.sessionId, ready.queueItemId).catch(
    (error: unknown) => log.warn('[Playlist] Next file publication failed', error),
  );
}

export async function playTrack(
  queueItemId: QueueItemId,
  subIndex?: number,
  options: PlayTrackOptions = {},
): Promise<void> {
  cancelStandardPlaylistSelection();
  if (
    deferStandardHostManualNavigation('track selection', () =>
      playTrack(queueItemId, subIndex, options),
    )
  ) {
    return;
  }
  const playlist = getState('playlist.items') || [];
  const indexHint = findQueueItemIndex(queueItemId, playlist);
  const item = indexHint >= 0 ? playlist[indexHint] : null;
  if (!item) {
    if (playlist.length === 0) showToast(t('toast.no_tracks'));
    return;
  }

  // An old iframe-derived cache may stop at 200 IDs. Resolve before selecting
  // or stopping any media, so an unavailable manifest leaves playback intact.
  if (
    item.type === 'youtube' &&
    item.playlistId &&
    getRoomContext().kind === 'standard' &&
    !getState('network.hostConn') &&
    getPlaylistSubItems(item)?.manifestComplete !== true
  ) {
    await prepareStandardPlaylistSelection(
      queueItemId,
      keepAutomaticLoad(() => playTrack(queueItemId, subIndex, options)),
    );
    return;
  }

  const itemSubIds = getPlaylistSubItems(item)?.ids;
  const storedVideoSubIndex =
    item.type === 'youtube' && item.videoId && itemSubIds ? itemSubIds.indexOf(item.videoId) : -1;
  if (options.queueStep === 'next') {
    // A removal has selected the successor already and leads past no end.
    if (!options.forceNewYouTubeOccurrence && isBackAtTheFront(queueItemId)) {
      beginLaterRound(playlist.map((row) => row.queueItemId));
    }
  } else if (!options.queueStep && !options.continuesVideoOrder) {
    endLaterRounds();
  }
  setPreviousWalk(queueItemId, options.previousFrom);
  // A shuffled round plays every video wherever it starts.
  const startsAtFirstVideo =
    options.queueStep === 'next' && isLaterRoundRow(queueItemId) && !getState('playlist.isShuffle');
  const entrySubIndex = startsAtFirstVideo ? 0 : Math.max(0, storedVideoSubIndex);
  const goesBackIntoPlaylist =
    options.queueStep === 'previous' && !!item.playlistId && !!itemSubIds?.length;
  const rawRequestedSubIndex =
    item.type !== 'youtube'
      ? null
      : goesBackIntoPlaylist
        ? getLastPlaylistVideoIndex(queueItemId, itemSubIds.length, entrySubIndex)
        : (subIndex ?? entrySubIndex);
  const requestedTrackSubIndex =
    rawRequestedSubIndex !== null &&
    Number.isInteger(rawRequestedSubIndex) &&
    rawRequestedSubIndex >= 0 &&
    (!itemSubIds?.length || itemSubIds[rawRequestedSubIndex])
      ? rawRequestedSubIndex
      : item.type === 'youtube'
        ? 0
        : null;

  const appliesServerAuthority =
    isProPlaybackAuthorityToken(options.proAuthority) || options.proFilePreparation !== undefined;
  if (!appliesServerAuthority) {
    const requestedVideoId =
      item.type === 'youtube'
        ? ((item.playlistId ? itemSubIds?.[requestedTrackSubIndex ?? 0] : null) ??
          item.videoId ??
          null)
        : null;
    if (
      routeProPlaybackCommand({
        kind: 'select',
        queueItemId,
        positionSeconds: 0,
        youtubeSubIndex: requestedTrackSubIndex,
        youtubeVideoId: requestedVideoId,
      })
    ) {
      return;
    }
  }

  cancelEndedAdvance();
  // A direct track choice supersedes any scheduled decode-failure advance.
  // The timer also validates its load epoch when it fires.
  clearManagedTimer('decode-fail-advance');

  const hostConn = getState('network.hostConn');
  const previousQueueItemId = getCurrentQueueItemId();
  const playbackMetaBeforeSelection = getState('player.currentTrackMeta');

  // ─── Fast Path: Host re-clicks currently-playing local file ─────────
  // Skip full reload/rebroadcast/preload-reset. Reset position to 0 and
  // restart immediately. The authoritative PLAY frame restarts guests that
  // already own this exact buffer, so no transfer control frame is needed.
  //
  // Buffer existence alone does not establish ownership: superseded loads may
  // leave the previous track resident while selection has advanced. The
  // resident's queueItemId, not its name or former array slot, proves ownership.
  // A share still holds the output here: like every other track, this one then
  // takes the full path, whose stop ends the share.
  const _isSameTrack = queueItemId === getCurrentQueueItemId();
  const _resident = getState('files.current');
  const _residentFile =
    _resident?.queueItemId === queueItemId && _resident.blob instanceof File
      ? _resident.blob
      : null;
  const _isLocalFileTrack =
    item.type !== 'youtube' &&
    (!!item.file || (isProRoomPersistentPlaylistFile(queueItemId) && !!_residentFile));
  const _bufferMatchesTrack = !!getCurrentAudioBuffer() && _resident?.queueItemId === queueItemId;

  if (
    !appliesServerAuthority &&
    !hostConn &&
    item.playlistId &&
    !options.continuesVideoOrder &&
    !goesBackIntoPlaylist
  ) {
    startPlaylistVideoPass(queueItemId, requestedTrackSubIndex ?? 0);
  }

  // Re-clicking the exact YouTube occurrence is a replay request, not a new
  // iframe load. Reusing youtube:load here can stop/cue the already-resident
  // video without a matching occurrence handoff, producing an ENDED/error
  // callback that incorrectly advances the playlist. Keep the iframe intact
  // and restart the synchronized timeline through the existing zero-start
  // barrier (or its established rendezvous fallback).
  if (
    !appliesServerAuthority &&
    !hostConn &&
    _isSameTrack &&
    !options.forceNewYouTubeOccurrence &&
    item.type === 'youtube' &&
    isYouTubeOwner()
  ) {
    const requestedVideoId =
      getPlaylistSubItems(item)?.ids?.[requestedTrackSubIndex ?? 0] || item.videoId || null;
    const currentSubIndex = getState('youtube.currentSubIndex') ?? 0;
    const player = getYouTubePlayer();
    let residentVideoId: string;
    try {
      residentVideoId = player?.getVideoData?.()?.video_id || '';
    } catch {
      residentVideoId = '';
    }
    const samePlaylistPosition =
      !item.playlistId || currentSubIndex === (requestedTrackSubIndex ?? 0);

    if (requestedVideoId && residentVideoId === requestedVideoId && samePlaylistPosition) {
      const replay = {
        isTrackTransition: false,
        zeroStart: true,
        targetTime: 0,
        videoId: requestedVideoId,
        subIndex: requestedTrackSubIndex ?? 0,
        skipSeek: false,
      };
      if (!isYtPlayerReady() || isYtLoadInProgress()) {
        // Keep the same occurrence's load. Reloading it can queue a cue that
        // runs after READY has already consumed and started this replay.
        setPendingAutoSyncOnReady(true, replay);
        return;
      }
      cancelYtAutoSync();
      bus.emit('youtube:auto-play', replay);
      return;
    }
  }

  if (
    !appliesServerAuthority &&
    !hostConn &&
    _isSameTrack &&
    _isLocalFileTrack &&
    _bufferMatchesTrack &&
    // Only the normal path ends a system audio share.
    !isSystemAudioHoldingPlayer()
  ) {
    log.debug('[Host] Same-track re-click: fast replay path (no redecode/rebroadcast)');

    const file = item.file ?? _residentFile;
    if (!file) return;
    const sessionId =
      _resident?.sessionId || getState('transfer.currentSessionId') || nextSessionId();
    freezeFileDeliveryMode(sessionId);
    if (!isProRoomPersistentPlaylistFile(queueItemId)) {
      shareRemoteFileIfNeeded(file, sessionId, undefined, { queueItemId }).catch((error) => {
        log.warn('[Playlist] Same-track Remote Share publication failed', error);
      });
    }

    // Reset the host position before replacing the current source.
    pause(0, { holdVisualizer: false });
    setState('player.pausedAt', 0);
    setState('player.isFirstTrackLoad', false);
    startLocalFileAndBroadcastPlay({
      time: 0,
      queueItemId,
      name: file.name,
      requestedBy: options.requestedBy,
      context: 'same-track replay',
    });

    return;
  }

  // Cancel in-flight preload (only for non-fast-path — fast path preserves
  // the preload cache since the next track is unchanged)
  setState('preload.isPreloading', false);

  const myLoadEpoch = newLoadEpoch();
  // Any accepted replacement (including a ready preload) supersedes a parked
  // predecessor announcement before it can run during preparation.
  cancelPendingBroadcast();

  // Check if preloaded
  const nextQueueItemId = getState('preload.nextQueueItemId');
  const readyPreload = getState('preload.ready');
  const activePreloadTarget = getState('preload.activeTarget');

  // A persistent PRO object may still be arriving when its selection is
  // requested. Adopt that exact background promise before clearPreloadState()
  // gets a chance to cancel it; the recursive entry then uses either the completed
  // preload fast path or the already-published foreground File. Server PREPARE
  // also adopts the download, while its options keep playback paused until COMMIT.
  if (
    !hostConn &&
    isProRoomPersistentPlaylistFile(queueItemId) &&
    queueItemId === nextQueueItemId &&
    activePreloadTarget?.queueItemId === queueItemId &&
    !readyPreload
  ) {
    const stoppedYouTubeBeforeSelection = isYouTubeOwner();
    if (stoppedYouTubeBeforeSelection) stopAllMedia({ silent: true });
    selectQueueItemById(queueItemId);
    setPlaybackTrackMeta(item);
    if (!stoppedYouTubeBeforeSelection) stopAllMedia({ silent: true });
    // A preload can be promoted before its presigned source resolves. Release
    // both the previous PCM and encoded resident before changing the runtime
    // lane to foreground; otherwise two maximum-size PRO files could overlap
    // outside the byte-bounded cache during the new GET.
    clearPreviousTrackState('pro-preload-promote');
    transition({ type: 'FILE_PREPARE', variant: 'fresh', queueItemId, name: item.name });

    const pendingFile = resolveProRoomPlaylistFile(queueItemId);
    if (pendingFile) {
      try {
        const resolved = await pendingFile;
        if (
          !resolved ||
          !isCurrentLoadEpoch(myLoadEpoch) ||
          getCurrentQueueItemId() !== queueItemId
        ) {
          return;
        }
        const promotedTarget = getState('preload.activeTarget');
        const promotedSessionId = Number(promotedTarget?.sessionId);
        if (
          getState('preload.nextQueueItemId') === queueItemId &&
          promotedTarget?.queueItemId === queueItemId &&
          Number.isSafeInteger(promotedSessionId) &&
          promotedSessionId > 0
        ) {
          const promotedIndexHint = findQueueItemIndex(queueItemId);
          publishPreloadPromotion({
            'preload.activeTarget': {
              ...promotedTarget,
              queueItemId,
              indexHint: promotedIndexHint,
              name: resolved.name || item.name,
              mime: resolved.type || promotedTarget.mime || 'application/octet-stream',
              size: resolved.size,
            },
            // This duplicate reference exists only across the immediate
            // recursive activation; loadPreloadedTrack atomically promotes it
            // to files.current and clears the preload slot.
            'preload.ready': {
              queueItemId,
              indexHint: promotedIndexHint,
              name: resolved.name || item.name,
              sessionId: promotedSessionId,
              blob: resolved,
              mime: resolved.type || promotedTarget.mime || 'application/octet-stream',
              size: resolved.size,
            },
            'preload.isPreloading': false,
          });
        }
        return playTrack(queueItemId, subIndex, options);
      } catch (error) {
        if (isCurrentLoadEpoch(myLoadEpoch) && getCurrentQueueItemId() === queueItemId) {
          log.warn('[Playlist] PRO preload promotion failed', error);
          transition({ type: 'REMOTE_FILE_UNAVAILABLE' });
        }
        return;
      }
    }
  }

  if (
    !appliesServerAuthority &&
    queueItemId === nextQueueItemId &&
    readyPreload?.queueItemId === queueItemId &&
    !hostConn
  ) {
    log.debug('[Host] Using preloaded queue item:', queueItemId);

    // Keep the outgoing YouTube occurrence selected until its teardown has
    // broadcast YOUTUBE_STOP. Selecting the file first would label that stop
    // with the new file queueItemId, so guests still on the old video would
    // reject it as stale and then reject the following FILE_PREPARE while
    // YouTube still owns playback.
    const stoppedYouTubeBeforePreloadSelection = isYouTubeOwner();
    if (stoppedYouTubeBeforePreloadSelection) {
      stopAllMedia({ silent: true });
    }
    selectQueueItemById(queueItemId);
    setPlaybackTrackMeta(item);

    // Advance session ID for recovery
    if (Number.isSafeInteger(readyPreload.sessionId) && readyPreload.sessionId > 0) {
      setState('transfer.currentSessionId', readyPreload.sessionId);
    } else {
      setState('transfer.currentSessionId', nextSessionId());
    }
    freezeFileDeliveryMode(getState('transfer.currentSessionId'));

    if (!stoppedYouTubeBeforePreloadSelection) {
      stopAllMedia({ silent: true }); // suppress IDLE flash — play() follows immediately
    }

    const preloadBlob = readyPreload.blob;
    const preloadFile =
      item.file ??
      (preloadBlob instanceof File
        ? preloadBlob
        : new File([preloadBlob], readyPreload.name || item.name, {
            type: readyPreload.mime || preloadBlob.type || 'application/octet-stream',
          }));
    const fileName = preloadFile.name || readyPreload.name || item.name;
    // A PRO participant fetched these bytes itself and has no peer to tell.
    const isProDirect = isProRoomPersistentPlaylistFile(queueItemId);
    if (!isProDirect) {
      const preloadSessionId = getState('transfer.currentSessionId');
      sendFilePrepareByDelivery(
        {
          type: MSG.FILE_PREPARE,
          queueItemId,
          name: fileName,
          mime: preloadFile.type || readyPreload.mime || 'application/octet-stream',
          size: preloadFile.size,
          sessionId: preloadSessionId,
        },
        preloadSessionId,
        { r2Only: true },
      );
      broadcast({
        type: MSG.PLAY_PRELOADED,
        queueItemId,
        name: fileName,
        mime: item.file?.type,
      });
    }

    // Host must transition to DECODING before decode begins, so that the
    // subsequent DECODE_SUCCESS lands cleanly on READY.
    transition({ type: 'PLAY_PRELOADED', variant: 'blob-ready', queueItemId, name: fileName });

    // Play and broadcast only after the current activation succeeds. Failure
    // owns its auto-advance path; supersession transfers playback ownership to
    // the newer playTrack invocation.
    const mayAutoStart = captureFilePlayIntentGuard();
    const staysPaused = options.startPaused === true;
    const mayStart = (): boolean => !staysPaused && mayAutoStart();
    beginLocalFileLoad(myLoadEpoch, () => !mayStart(), mayStart);
    const activated = await loadPreloadedTrack(queueItemId, myLoadEpoch);
    if (!activated || !isCurrentLoadEpoch(myLoadEpoch) || getCurrentQueueItemId() !== queueItemId) {
      log.debug('[Host] Preloaded activation failed or superseded. Skipping play/broadcast');
      return;
    }
    endLocalFileLoad();
    // Whole-object remote upload is admitted against the active PCM buffer.
    // Start it only after this preloaded track has decoded and published its
    // own AudioBuffer, never while the previous track still owns that slot.
    if (!isProDirect) {
      const remoteShareSessionId = getState('transfer.currentSessionId') || null;
      shareRemoteFileIfNeeded(preloadFile, remoteShareSessionId, undefined, {
        queueItemId,
      }).catch((error) => {
        log.warn('[Playlist] Preloaded Remote Share publication failed', error);
      });
    }
    if (staysPaused) {
      schedulePreload();
      return;
    }
    const started = await startHostFileAndBroadcastPlay({
      time: 0,
      queueItemId,
      name: fileName,
      shouldApply: () =>
        mayAutoStart() && isCurrentLoadEpoch(myLoadEpoch) && !!getQueueItemById(queueItemId),
      onStarted: schedulePreload,
      requestedBy: options.requestedBy,
      context: 'activated preload',
    });
    // play() crosses AudioContext resume/engine-init awaits. A newer
    // playTrack() can take ownership during that window; the transport then
    // aborts the stale local start, so this caller must likewise suppress its
    // old network PLAY and preload side effects.
    if (
      !started ||
      !isCurrentLoadEpoch(myLoadEpoch) ||
      getCurrentQueueItemId() !== queueItemId ||
      getState('playback.activity') !== 'playing'
    ) {
      log.debug('[Host] Preloaded play superseded before broadcast');
      return;
    }
    return;
  }

  const mayKeepNextFile =
    item.type === 'youtube' && !hostConn && getRoomContext().kind === 'standard';
  if (!mayKeepNextFile) clearPreloadState();

  // YOUTUBE_STOP is scoped to the queue occurrence currently owned by each
  // guest. End an outgoing YouTube owner before publishing a file selection;
  // otherwise the stop is stamped with the incoming file qid and ignored.
  const stoppedYouTubeBeforeFileSelection = item.type !== 'youtube' && isYouTubeOwner();
  if (stoppedYouTubeBeforeFileSelection) {
    stopAllMedia({ silent: true });
  }
  selectQueueItemById(queueItemId);
  setPlaybackTrackMeta(
    getPlaybackSelectionTrackMeta(item, getPlaylistVideoTitle(item, requestedTrackSubIndex ?? 0)),
  );

  // YouTube
  if (item.type === 'youtube') {
    // The next file stays ready in every device while it stays the next one.
    const keepsNextFile =
      mayKeepNextFile &&
      keepPreloadForYouTube(getState('playlist.isShuffle') ? getShuffleNextQueueItemId() : null);
    if (!keepsNextFile) {
      if (mayKeepNextFile) clearPreloadState();
      // Force-clear any stale audio preload state to prevent incorrect
      // preloaded file being used when switching back from YouTube to audio
      setState('preload.ready', null);
      setState('preload.activeTarget', null);
      setState('preload.nextQueueItemId', null);
    }

    // Cancel a debounced local-file broadcast before entering YouTube. An
    // already in-flight transfer may finish because its bytes remain reusable
    // if the room returns to that file.
    cancelPendingBroadcast();

    if (!hostConn) {
      // Skip stopAllMedia for YouTube→YouTube transitions — loadYouTubeVideo
      // reuses the existing player instance, preserving the iOS user gesture.
      // Destroying the iframe forces a "tap to play" on mobile.
      const isYtToYt = isYouTubeOwner();
      const wasPreparingFile = isFilePipelineBusyForPlay();
      // A new YouTube selection owns the persistent iframe from this point.
      // Cancel any old zero-start release before cueing the incoming video so
      // an already-scheduled playVideo() cannot fire against the new target.
      cancelYtAutoSync();
      if (!isYtToYt) {
        stopAllMedia({ silent: true }); // suppress IDLE flash — youtube:load follows
        if (wasPreparingFile) {
          // A superseded PRO fetch is aborted by the runtime when selection
          // changes. Release its file-only lifecycle too, otherwise the play
          // button would keep showing the file spinner after YouTube takes
          // ownership.
          transition({
            type: 'PAUSE',
            time: 0,
            queueItemId: null,
            endOfPlaylist: true,
          });
        }
      }

      // Broadcast one resolved videoId; playlistId is UI/navigation context,
      // not an instruction to start YouTube's native playlist engine. Prefer
      // the host's sub-item snapshot when available.
      const hostEntry = getPlaylistSubItems(item);
      const hostIds = hostEntry?.ids;
      const resolvedSubIndex = requestedTrackSubIndex ?? 0;
      const broadcastVideoId = (hostIds && hostIds[resolvedSubIndex]) || (item.videoId ?? null);
      const hasIndexedManifest = Boolean(
        item.playlistId && hostIds && hostEntry?.manifestComplete === true,
      );
      // A populated manifest already gives us the exact sub-video. Keep the
      // playlistId on queue/meta/network state for navigation, but do not pass
      // it to the iframe: doing so wakes YouTube's native playlist resolver
      // and can outlive the initiating iOS gesture before the first video is
      // ready. The youtube:load listener repeats this normalization for other
      // internal callers that still carry both IDs.
      const iframeVideoId = hasIndexedManifest ? broadcastVideoId : (item.videoId ?? null);
      const iframePlaylistId = hasIndexedManifest ? null : (item.playlistId ?? null);

      if (options.proAuthorityPreparation) {
        const preparedSubIndex = options.proAuthorityPreparation.youtubeSubIndex ?? subIndex ?? 0;
        const preparedVideoId =
          options.proAuthorityPreparation.youtubeVideoId ||
          (hostIds && hostIds[preparedSubIndex]) ||
          item.videoId ||
          null;
        if (!preparedVideoId) return;
        if (getState('player.isFirstTrackLoad')) setState('player.isFirstTrackLoad', false);
        if (options.proAuthorityPreparation.reuseResidentYouTube) {
          // A server-authoritative resume/seek (and a repeated queue
          // occurrence of the same resolved video) only needs a new logical
          // occurrence fence. Keep the physical iframe and its buffered media
          // resident; the authority preparation step below owns mute, seek,
          // stabilization, and the scheduled release.
          schedulePreload();
          return;
        }
        // Server PREPARE carries the exact resolved sub-video. Force
        // single-video mode so a persistent iframe cannot auto-advance its
        // native playlist behind the server's canonical queue occurrence.
        bus.emit('youtube:load', preparedVideoId, null, queueItemId, false, preparedSubIndex);
        schedulePreload();
        return;
      }

      if (options.startPaused) {
        // Cueing the video that the player already holds can keep its old
        // position, so a second row with the same video starts from a stop.
        if (isYtToYt && isYouTubePlayerHolding(broadcastVideoId)) stopAllMedia({ silent: true });
        bus.emit('youtube:restore-room-playback', {
          videoId: broadcastVideoId,
          playlistId: item.playlistId ?? null,
          name: item.name || item.title,
          queueItemId,
          autoplay: false,
          positionSeconds: 0,
          subIndex: resolvedSubIndex,
        });
        if (keepsNextFile && !isYtToYt) publishKeptNextFile();
        return;
      }

      // Every shared YouTube transition is loaded paused first. This keeps a
      // persistent iframe from leaking a short burst of the incoming video
      // before the synchronized start path can choose zero-start or the compatible
      // legacy rendezvous path. An ordinary first entry still waits for the
      // user's explicit play tap; an explicit external play command and later
      // entries arm playback immediately after the paused load becomes usable.
      const isFirstTrackLoad = getState('player.isFirstTrackLoad');
      const isAlreadyYt = isYouTubeOwner();
      const shouldAutoplay = false;
      const isNewYouTubeOccurrence =
        isAlreadyYt &&
        (options.forceNewYouTubeOccurrence === true ||
          (previousQueueItemId !== null && previousQueueItemId !== queueItemId)) &&
        Boolean(broadcastVideoId);
      const sameVideoOccurrenceRestartPrepared =
        isNewYouTubeOccurrence && broadcastVideoId
          ? prepareSameVideoOccurrenceRestart(queueItemId, broadcastVideoId)
          : false;
      if (sameVideoOccurrenceRestartPrepared && playbackMetaBeforeSelection?.type === 'youtube') {
        const selectionTrackMeta = getPlaybackSelectionTrackMeta(item);
        setPlaybackTrackMeta({
          ...selectionTrackMeta,
          title: playbackMetaBeforeSelection.title || selectionTrackMeta.title,
          ...(playbackMetaBeforeSelection.artist
            ? { artist: playbackMetaBeforeSelection.artist }
            : {}),
        });
      }

      broadcast({
        type: MSG.YOUTUBE_PLAY,
        videoId: broadcastVideoId,
        playlistId: item.playlistId ?? null,
        name: item.name || item.title,
        queueItemId,
        autoplay: shouldAutoplay,
        subIndex: resolvedSubIndex,
      });

      // Also send YOUTUBE_PLAYLIST_INFO so guests have the sub-items map
      // for navigation (next/prev/sub-seek) and title display.
      if (hostIds && hostIds.length > 0) {
        shareYouTubePlaylistInfo(
          item.playlistId as string,
          hostIds,
          hostEntry?.titles || [],
          isAlreadyYt,
        );
      }

      // Every iframe load remains paused. The ordinary first-load + first-time
      // YouTube path waits for the user; an explicit external play intent uses
      // the same pending zero-start rendezvous as subsequent selections.
      if (isFirstTrackLoad && !isAlreadyYt && !options.explicitPlaybackIntent) {
        setState('player.isFirstTrackLoad', false);
        bus.emit(
          'youtube:load',
          iframeVideoId,
          iframePlaylistId,
          queueItemId,
          shouldAutoplay,
          resolvedSubIndex,
        );
        showToast(t('youtube.ready'));
      } else {
        if (isFirstTrackLoad) setState('player.isFirstTrackLoad', false);
        bus.emit(
          'youtube:load',
          iframeVideoId,
          iframePlaylistId,
          queueItemId,
          shouldAutoplay,
          resolvedSubIndex,
        );
        // Arm after youtube:load: fresh non-YT -> YT loads synchronously
        // stop existing media, which clears stale pending sync first.
        setPendingAutoSyncOnReady(true, {
          isTrackTransition: isAlreadyYt,
          zeroStart: true,
          targetTime: 0,
          subIndex: resolvedSubIndex,
          videoId: broadcastVideoId ?? undefined,
          // Distinct videos are freshly cued at 0, but two queue occurrences
          // may intentionally reuse one resident iframe without cueing it.
          // Zero-start performs its own load in capable cohorts; its legacy
          // fallback must still seek the reused iframe back to 0 explicitly.
          skipSeek: !sameVideoOccurrenceRestartPrepared,
        });
        if (sameVideoOccurrenceRestartPrepared && broadcastVideoId) {
          handoffSameVideoOccurrenceRestart(queueItemId, broadcastVideoId);
        }
      }

      // Keep hybrid playlists warm; preload scanning skips YouTube entries and
      // selects the next preloadable local file.
      schedulePreload();
      if (keepsNextFile && !isAlreadyYt) publishKeptNextFile();
    }
    return;
  }

  // Local file playback
  if (!stoppedYouTubeBeforeFileSelection) {
    // suppress IDLE flash — play() follows
    stopAllMedia({
      silent: true,
      ...(_resident?.queueItemId === queueItemId
        ? { heldPositionSeconds: options.proFilePreparation?.positionSeconds }
        : {}),
    });
  }

  const file = item.file;
  if (!file) {
    const pendingFile = resolveProRoomPlaylistFile(queueItemId);
    if (pendingFile) {
      // Playback of the previous row is already stopped. Release its decoded
      // PCM and encoded resident before assembling the R2 body, both to bound
      // peak RAM and to make a later failed fetch incapable of replaying a
      // stale buffer under this newly selected queue ID.
      if (getCurrentAudioBuffer()) setCurrentAudioBuffer(null);
      if (getState('files.current')?.queueItemId !== queueItemId) setState('files.current', null);
      // Persistent PRO media has a network fetch phase before the ordinary
      // decode pipeline begins. Enter the existing file lifecycle immediately
      // so checkpointing preserves this selected row and every play/seek
      // entry point reuses the established spinner + busy guards.
      transition({ type: 'FILE_PREPARE', variant: 'fresh', queueItemId, name: item.name });
      try {
        const resolvedFile = await pendingFile;
        const stillOwnsSelection =
          isCurrentLoadEpoch(myLoadEpoch) && getCurrentQueueItemId() === queueItemId;
        if (!resolvedFile) {
          if (stillOwnsSelection) transition({ type: 'REMOTE_FILE_UNAVAILABLE' });
          return;
        }
        if (!stillOwnsSelection) {
          return;
        }

        // The PRO runtime publishes the verified File onto the authoritative
        // projected row before resolving. Only retry once that publication is
        // visible; otherwise a faulty hook could recurse forever.
        if (!getQueueItemById(queueItemId)?.file) {
          log.warn('[Playlist] PRO media resolver returned without publishing the file');
          return;
        }
        return playTrack(queueItemId, subIndex, options);
      } catch (error) {
        if (isCurrentLoadEpoch(myLoadEpoch)) {
          log.warn('[Playlist] PRO media download failed', error);
          if (getCurrentQueueItemId() === queueItemId) {
            transition({ type: 'REMOTE_FILE_UNAVAILABLE' });
          }
        }
        return;
      }
    }
    log.warn('[Playlist] No file for queue item', queueItemId);
    return;
  }

  if (!hostConn) {
    const sessionId = nextSessionId();
    freezeFileDeliveryMode(sessionId);
    setState('transfer.currentSessionId', sessionId);

    const isFirstTrackLoad = getState('player.isFirstTrackLoad');
    const staysPaused = options.startPaused === true;
    const waitsForManualStart =
      staysPaused || (isFirstTrackLoad && !options.explicitPlaybackIntent);

    // Publish selection before any audio initialization/decode await so every
    // guest stops the old track and shows the new title while it is prepared.
    // Transfer sessions fence rapid selections; only successfully decoded,
    // still-current bytes enter the existing coalesced send pipeline.
    const prepareMsg = {
      type: MSG.FILE_PREPARE,
      name: file.name,
      queueItemId,
      sessionId,
      // Name and size are transport metadata, not media identity.
      size: file.size,
      mime: file.type,
    };
    // A PRO participant fetched this file itself and has no peer to tell.
    if (!isProRoomPersistentPlaylistFile(queueItemId)) {
      sendFilePrepareByDelivery(prepareMsg, sessionId, { announcePending: true });
    }
    const mayAutoStart = captureFilePlayIntentGuard();
    beginLocalFileLoad(
      myLoadEpoch,
      () => staysPaused || !mayAutoStart(),
      () => !waitsForManualStart && mayAutoStart(),
    );
    const didLoad = await loadAndBroadcastFile(
      file,
      queueItemId,
      sessionId,
      myLoadEpoch,
      prepareMsg,
    );
    if (!didLoad) {
      // The uploader's own file could not be read any more and left the row.
      // Go on with the room's copy, which stays in memory and cannot vanish.
      if (
        isCurrentLoadEpoch(myLoadEpoch) &&
        getCurrentQueueItemId() === queueItemId &&
        isProRoomPersistentPlaylistFile(queueItemId) &&
        !isTrackFailed(getTrackKeyFromItem(item)) &&
        !getQueueItemById(queueItemId)?.file
      ) {
        return playTrack(queueItemId, subIndex, options);
      }
      return;
    }
    if (isCurrentLoadEpoch(myLoadEpoch)) endLocalFileLoad();

    if (options.proFilePreparation) {
      if (
        options.proFilePreparation.queueItemId !== queueItemId ||
        !isCurrentLoadEpoch(myLoadEpoch) ||
        getCurrentQueueItemId() !== queueItemId
      ) {
        return;
      }

      const restorePosition = clampRestorePosition(options.proFilePreparation.positionSeconds);
      setState('player.isFirstTrackLoad', false);
      setState('player.pausedAt', restorePosition);
      transition({
        type: 'PAUSE',
        time: restorePosition,
        queueItemId,
        endOfPlaylist: false,
      });
      if (getState('playback.activity') !== 'paused') return;
      const duration = getCurrentAudioBuffer()?.duration ?? 0;
      bus.emit(
        'ui:time-update',
        fmtTime(restorePosition),
        fmtTime(duration),
        restorePosition,
        duration,
      );
      bus.emit('ui:update-play-state', false);
      broadcast({
        type: MSG.PAUSE,
        time: restorePosition,
        queueItemId,
        reason: 'seek',
      });
      return;
    }

    if (isFirstTrackLoad) setState('player.isFirstTrackLoad', false);
    if (waitsForManualStart) {
      if (!staysPaused) {
        const tooLarge = isTooLargeForSomeGuest(queueItemId);
        const notice = tooLarge ? 'toast.file_ready_too_large_for_some' : 'toast.file_ready';
        showToast([options.leftOutNotice, t(notice)].filter(Boolean).join('\n'), {
          keepReadable: !!options.leftOutNotice,
        });
        // The administrator who added the file is still receiving it, so that
        // device cannot start it yet and gets no call to press Play.
        if (tooLarge) notifyRequester(options.requestedBy, notice);
      }
    } else {
      startLocalFileAndBroadcastPlay({
        time: 0,
        queueItemId,
        name: file.name,
        shouldApply: () => mayAutoStart() && isCurrentLoadEpoch(myLoadEpoch),
        requestedBy: options.requestedBy,
        context: 'automatic track start',
      });
    }
  }
}

// ─── End Of Playlist Handler ───────────────────────────────────────

/**
 * Uniform cleanup path for "playlist finished, nothing should be selected".
 *
 * Clears track meta, audio buffer, and deselects currentQueueItemId so the
 * UI state ("미디어 없음") is internally consistent with transport state.
 * Broadcasts MSG.PAUSE{endOfPlaylist:true} so guests mirror the reset.
 *
 * Clearing the resident buffer and selecting no queue item ensures a later Play
 * restarts from the top instead of resuming an unselected final track.
 */
function handleEndOfPlaylist(
  reason: string,
  message: 'toast.playlist_ended' | 'error.all_tracks_failed' = 'toast.playlist_ended',
): void {
  log.debug(`[Host] End of playlist: ${reason}. Resetting to deselected state.`);
  endLaterRounds();
  // The last track can still be loading or on its way to participants, also as
  // the prepared next file that it was before.
  stopAllMedia({ cancelInFlight: true });
  cancelOutgoingFileTransfers();
  setState('transfer.meta', null);
  setCurrentAudioBuffer(null);
  setPlaybackTrackMeta(null);
  selectQueueItemById(null);
  clearPreloadState();
  setState('files.current', null);
  setState('player.pausedAt', 0);
  transition({ type: 'PAUSE', time: 0, queueItemId: null, endOfPlaylist: true });
  broadcast({
    type: MSG.PAUSE,
    time: 0,
    queueItemId: null,
    endOfPlaylist: true,
    ...(message === 'error.all_tracks_failed' ? { nothingPlayable: true } : {}),
    reason: 'end-of-playlist',
  });
  showToast(t(message));
}

// ─── Next And Previous Of An Administrator ─────────────────────────

type TrackStepRequest = typeof MSG.REQUEST_NEXT_TRACK | typeof MSG.REQUEST_PREV_TRACK;

/** This administrator's Next and Previous presses, numbered in the order they were sent. */
let _trackStepId = 0;
/** Host: the press that led to the selected track. Any other selection ends it. */
let _lastTrackStep: { conn: DataConnection; stepId: number } | null = null;

function requestTrackStep(type: TrackStepRequest): void {
  // A device whose own video failed no longer learns which one the room plays.
  const subIndex = isYouTubeOwner() ? getSelectedPlaylistVideoIndex() : undefined;
  sendToHost({
    type,
    queueItemId: getCurrentQueueItemId(),
    ...(subIndex === undefined ? {} : { subIndex }),
    stepId: ++_trackStepId,
  });
}

/**
 * A press names the track its device shows, and the video of a playlist, so a
 * late one skips nothing that somebody else has just chosen. The next press of
 * one administrator can be sent before the result of the one before is shown
 * there; it goes on from it.
 */
function isTrackStepCurrent(data: Record<string, unknown>, conn: DataConnection): boolean {
  const subIndex = getSelectedPlaylistVideoIndex();
  if (
    data.queueItemId === getCurrentQueueItemId() &&
    (data.subIndex === undefined || subIndex === undefined || data.subIndex === subIndex)
  ) {
    return true;
  }
  return _lastTrackStep?.conn === conn && data.stepId === _lastTrackStep.stepId + 1;
}

function rememberTrackStep(data: Record<string, unknown>, conn: DataConnection): void {
  _lastTrackStep = typeof data.stepId === 'number' ? { conn, stepId: data.stepId } : null;
}

// ─── Play Next Track ───────────────────────────────────────────────

/**
 * Next and the natural end pass over files that are known not to play. When
 * the queue holds nothing else, they are tried again and their failure stops
 * the room with its own notice.
 */
function createNextRowFilter(
  playlist: readonly PlaylistItem[],
): (queueItemId: QueueItemId) => boolean {
  const hasPlayable = playlist.some((item) => !isKnownUnplayable(item.queueItemId));
  return (queueItemId) => !hasPlayable || !isKnownUnplayable(queueItemId);
}

/** Whether the natural end leads on to a track, as playNextTrack will decide. */
function hasTrackAfterEnd(): boolean {
  const playlist = getState('playlist.items') || [];
  if (playlist.length === 0) return false;
  if ((getState('playlist.repeatMode') || 0) !== 0) return true;
  const mayPlay = createNextRowFilter(playlist);
  if (getState('playlist.isShuffle')) return getShuffleNextPlayableQueueItemId(mayPlay) !== null;
  return playlist.slice(getCurrentQueueItemIndex() + 1).some((item) => mayPlay(item.queueItemId));
}

export function playNextTrack(options: NextTrackOptions = {}): void {
  if (isGuestBlocked()) return;
  if (deferStandardHostManualNavigation('next-track navigation', () => playNextTrack(options))) {
    return;
  }

  if (
    routeProPlaybackCommand({
      kind: 'next',
      queueItemId: getCurrentQueueItemId(),
      positionSeconds: getTrackPosition(),
    })
  ) {
    return;
  }

  const hostConn = getState('network.hostConn');
  const canControlPlayback = hasRoomCapability('playback.control');
  if (hostConn && canControlPlayback) {
    requestTrackStep(MSG.REQUEST_NEXT_TRACK);
    return;
  }

  // Host: YouTube internal navigation
  const repeatMode = getState('playlist.repeatMode') || 0;

  // Repeat-one intentionally does not short-circuit to "replay
  // current track" here. Natural track-end handles its own repeat-one
  // replay — for local files, the `player:ended` listener at the bottom
  // of this module; for YouTube, the iframe ENDED handler in
  // youtube/iframe.ts. Reaching this function therefore means either
  //   (a) a manual Next button / media-session skip, or
  //   (b) a YouTube error-recovery bus emit on an unavailable video.
  // In both cases the command must advance rather than replay the same track.
  // Only a press that finds no next track plays the repeated one again.

  if (isYouTubeOwner()) {
    let handled = false;
    bus.emit(
      'youtube:try-next-internal',
      (success: boolean) => {
        handled = success;
      },
      options,
    );
    if (handled) return;
  }

  const playlist = getState('playlist.items') || [];
  const currentIndex = getCurrentQueueItemIndex();
  const isShuffle = getState('playlist.isShuffle');

  if (playlist.length === 0) return;

  let nextQueueItemId: QueueItemId | null = null;

  const mayPlay = createNextRowFilter(playlist);

  if (isShuffle) {
    if (playlist.length === 1) {
      // The same as without shuffle: a lone track follows only itself under
      // repeat-all, or starts while nothing is selected.
      if (currentIndex < 0 || repeatMode === 1) nextQueueItemId = playlist[0]?.queueItemId ?? null;
    } else {
      nextQueueItemId = advanceToShuffleNextQueueItemId(mayPlay);
      // Under repeat-all the current track follows itself when no other can play.
      if (!nextQueueItemId && repeatMode === 1) nextQueueItemId = getCurrentQueueItemId();
    }
  } else {
    const maxProbe = repeatMode === 1 ? playlist.length : playlist.length - 1 - currentIndex;
    for (let probe = 1; probe <= maxProbe && !nextQueueItemId; probe++) {
      const candidate = playlist[(currentIndex + probe) % playlist.length];
      if (candidate && mayPlay(candidate.queueItemId)) nextQueueItemId = candidate.queueItemId;
    }
  }

  if (nextQueueItemId) {
    observePlayTrack(
      playTrack(nextQueueItemId, undefined, { ...options, queueStep: 'next' }),
      'play the next track',
    );
    return;
  }

  // Next is also the way out of a track that cannot play, so that one ends.
  const currentQueueItemId = getCurrentQueueItemId();
  if (
    repeatMode === 2 &&
    !isAutomaticLoad() &&
    currentQueueItemId &&
    !isKnownUnplayable(currentQueueItemId)
  ) {
    cancelEndedAdvance();
    playCurrentTrackAgain(options.requestedBy);
    return;
  }
  handleEndOfPlaylist(isShuffle ? 'shuffle-end' : 'sequential-end');
}

// ─── Play Previous Track ───────────────────────────────────────────

/**
 * Restart the resident buffer from 0:00 and broadcast (Prev-button
 * "restart current track" semantics).
 *
 * During file preparation the resident AudioBuffer belongs to the prior track.
 * Ignore restart in that window and let decode completion own the new start.
 */
function restartCurrentTrackFromStart(
  queueItemId: QueueItemId,
  requestedBy?: DataConnection,
): void {
  if (isFilePipelineBusyForPlay()) {
    log.debug('[Playlist] Ignoring restart-current while file pipeline is preparing');
    notifyRequester(requestedBy, 'toast.sync_not_ready');
    return;
  }
  startLocalFileAndBroadcastPlay({
    time: 0,
    queueItemId,
    requestedBy,
    context: 'current-track restart',
  });
  // SharedClock handles sync
}

/** Start the selected track or video again, or the first row when nothing is selected. */
function playCurrentTrackAgain(requestedBy?: DataConnection): void {
  const currentQueueItemId = getCurrentQueueItemId();
  // In IDLE state (after track ended + stopAllMedia), play(0) silently fails
  // because no media source is available, but broadcast still fires → host-guest
  // desync. Use playTrack to reload the file instead.
  if (!isYouTubeOwner() && !isQueueIdle()) {
    if (currentQueueItemId) restartCurrentTrackFromStart(currentQueueItemId, requestedBy);
    return;
  }
  const current =
    getQueueItemById(currentQueueItemId) ?? getQueueItemById(getQueueOrder()[0] ?? null);
  if (!current) return;
  const subIndex =
    current.queueItemId === currentQueueItemId ? getSelectedPlaylistVideoIndex() : undefined;
  observePlayTrack(
    playTrack(current.queueItemId, subIndex, {
      requestedBy,
      continuesVideoOrder: subIndex !== undefined,
    }),
    'restart the current track',
  );
}

export function playPrevTrack(requestedBy?: DataConnection): void {
  if (isGuestBlocked()) return;
  if (
    deferStandardHostManualNavigation('previous-track navigation', () => playPrevTrack(requestedBy))
  ) {
    return;
  }

  if (
    routeProPlaybackCommand({
      kind: 'previous',
      queueItemId: getCurrentQueueItemId(),
      positionSeconds: getTrackPosition(),
    })
  ) {
    return;
  }

  const hostConn = getState('network.hostConn');
  const canControlPlayback = hasRoomCapability('playback.control');
  if (hostConn && canControlPlayback) {
    requestTrackStep(MSG.REQUEST_PREV_TRACK);
    return;
  }

  const isYouTube = isYouTubeOwner();
  const currentQueueItemId = getCurrentQueueItemId();
  // A second press before the track plays goes on from the same start.
  const walkOrigin = getPreviousWalkOrigin(currentQueueItemId);
  const previousFrom = walkOrigin === undefined ? getPlaybackOrigin() : walkOrigin;
  if (isYouTube) {
    let handled = false;
    bus.emit(
      'youtube:try-prev-internal',
      (success: boolean) => {
        handled = success;
      },
      { requestedBy, previousFrom },
    );
    if (handled) return;
  } else if (cancelEndedAdvance() || getTrackPosition() > PREV_TRACK_RESTART_THRESHOLD_SEC) {
    // Restart current track from the beginning, also in the gap after its natural end,
    // where the position is already back at 0:00.
    if (currentQueueItemId) restartCurrentTrackFromStart(currentQueueItemId, requestedBy);
    return;
  }

  const previousQueueItemId = getPreviousQueueItemId();
  if (previousQueueItemId) {
    observePlayTrack(
      playTrack(previousQueueItemId, undefined, {
        requestedBy,
        queueStep: 'previous',
        previousFrom,
      }),
      'play the previous track',
    );
    return;
  }

  // Nothing comes before the current track.
  playCurrentTrackAgain(requestedBy);
}

function getPlaybackOrigin(): PlaybackOrigin | null {
  const current = getQueueItemById(getCurrentQueueItemId());
  if (!current) return null;
  return current.playlistId
    ? { queueItemId: current.queueItemId, subIndex: getState('youtube.currentSubIndex') }
    : { queueItemId: current.queueItemId };
}

/**
 * Previous led to a track that cannot play: play the one before it, or the one
 * where Previous was pressed when none before it can play. False when neither
 * exists, so that the queue goes on forwards.
 */
export function playPreviousPastFailure(options: NextTrackOptions = {}): boolean {
  const currentQueueItemId = getCurrentQueueItemId();
  const origin = getPreviousWalkOrigin(currentQueueItemId);
  if (!currentQueueItemId || origin === undefined || getState('network.hostConn')) return false;

  let handled = false;
  if (isYouTubeOwner()) {
    bus.emit(
      'youtube:try-prev-internal',
      (success: boolean) => {
        handled = success;
      },
      { ...options, previousFrom: origin, passesFailure: true },
    );
  }
  if (handled) return true;

  const isPlayable = (queueItemId: QueueItemId) =>
    !isTrackFailed(getTrackKeyFromItem(getQueueItemById(queueItemId)));
  const order = getQueueOrder();
  const position = order.indexOf(currentQueueItemId);
  const originPosition = origin ? order.indexOf(origin.queueItemId) : -1;
  // Every row before this one, and under repeat-all on from the last row. The
  // walk ends at the row where it began.
  const before = order.slice(0, Math.max(0, position)).reverse();
  if (originPosition >= position && getState('playlist.repeatMode') === 1) {
    before.push(...order.slice(originPosition + 1).reverse());
  }
  const beginning = origin ? before.indexOf(origin.queueItemId) : -1;
  const target = (beginning < 0 ? before : before.slice(0, beginning)).find(isPlayable);
  if (target) {
    observePlayTrack(
      playTrack(target, undefined, { ...options, queueStep: 'previous', previousFrom: origin }),
      'play the track before one that cannot play',
    );
    return true;
  }
  if (!origin || originPosition < 0 || !isPlayable(origin.queueItemId)) return false;
  observePlayTrack(
    playTrack(origin.queueItemId, origin.subIndex, { ...options, continuesVideoOrder: true }),
    'return to the track where Previous was pressed',
  );
  return true;
}

// ─── Network Handlers ──────────────────────────────────────────────

function handleRepeatMode(data: Record<string, unknown>, conn?: DataConnection): void {
  // REPEAT_MODE is an authoritative host→guest broadcast. Host-local changes
  // bypass this handler, and peer frames must not change another client.
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;

  const value = Math.max(0, Math.min(2, Number(data.value) || 0));
  receiveHostQueueMode({ type: MSG.REPEAT_MODE, value }, data);
}

function handleShuffleMode(data: Record<string, unknown>, conn?: DataConnection): void {
  // SHUFFLE_MODE is an authoritative host→guest broadcast.
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;

  receiveHostQueueMode({ type: MSG.SHUFFLE_MODE, value: !!data.value }, data);
}

function handlePlaylistUpdate(data: Record<string, unknown>, conn?: DataConnection): void {
  // PLAYLIST_UPDATE is an authoritative host→guest snapshot. Peer frames must
  // not replace another participant's queue or trigger its empty-list cleanup.
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;

  const prevLength = (getState('playlist.items') || []).length;
  const previousCurrentQueueItemId = getCurrentQueueItemId();
  const authorityEstablished = hasQueueAuthority(conn);
  if (!authorityEstablished && data.bootstrap !== true) {
    log.warn('[Playlist] Ignored playlist update before authority bootstrap');
    return;
  }
  if (authorityEstablished && data.bootstrap === true) {
    log.debug('[Playlist] Ignored repeated authority bootstrap on established connection');
    return;
  }
  const outcome = applyPlaylistSnapshot(data, authorityEstablished ? 'monotonic' : 'rebase');

  if (outcome === 'invalid') {
    log.warn('[Playlist] Rejected malformed playlist snapshot');
    return;
  }
  if (outcome === 'conflict') {
    log.warn('[Playlist] Rejected conflicting playlist snapshot at equal revision');
    return;
  }
  if (outcome === 'stale') {
    log.debug('[Playlist] Ignored stale playlist snapshot');
    return;
  }
  if (outcome === 'duplicate') {
    if (data.refresh === true) bus.emit('playlist:refresh-requested');
    return;
  }

  const incoming = getState('playlist.items');
  ensureShuffleOrderValid();

  // A changed connection baseline belongs to a new authority even when queue
  // IDs or positions happen to resemble the previous room. Clear all media
  // owners so no resident/preloaded/partial bytes survive that boundary.
  // An incremental snapshot that removes the currently-owned occurrence must
  // also stop that old media immediately, even when a successor remains in
  // the queue and its authoritative media frame has not arrived yet.
  const authorityChanged = outcome === 'rebased';
  const playlistEmptied = outcome === 'applied' && incoming.length === 0 && prevLength > 0;
  const removedCurrentOwner =
    outcome === 'applied' &&
    previousCurrentQueueItemId !== null &&
    previousCurrentQueueItemId !== getCurrentQueueItemId() &&
    !incoming.some((item) => item.queueItemId === previousCurrentQueueItemId);
  const removedCurrentOwnsPreload =
    removedCurrentOwner &&
    (getState('preload.ready')?.queueItemId === previousCurrentQueueItemId ||
      getState('preload.activeTarget')?.queueItemId === previousCurrentQueueItemId);
  if (authorityChanged || playlistEmptied || removedCurrentOwner) {
    const reason = authorityChanged
      ? 'playlist-authority-rebased'
      : playlistEmptied
        ? 'playlist-emptied'
        : 'playlist-current-removed';
    if (authorityChanged) bus.emit('demo:authority-reset');
    stopAllMedia({ cancelInFlight: true, clearBuffer: true });
    // A successor can already be arriving through the independent preload
    // channel. Keep that live session intact while dropping the deleted
    // current media; a full reset here would strand PLAY_PRELOADED after the
    // snapshot. Only reset preload storage when its bytes belong to the
    // removed occurrence (or when the whole authority/queue is reset).
    if (authorityChanged || playlistEmptied || removedCurrentOwnsPreload) {
      clearPreloadState(authorityChanged);
    } else if (getState('preload.nextQueueItemId') === previousCurrentQueueItemId) {
      setState('preload.nextQueueItemId', null);
    }
    // Abort any in-flight main download — otherwise chunks already in the
    // data channel keep being written to storage to completion.
    cancelIncomingFileTransfer(reason);
    cancelRemoteShareWait(reason);
    if (authorityChanged) {
      resetIncomingTransferAuthority();
      resetRecoveryAuthority();
    }
    clearPreviousTrackState(reason);
    // clearPreviousTrackState doesn't touch player.currentTrackMeta.
    setPlaybackTrackMeta(null);
  }

  if (outcome === 'rebased') markQueueAuthorityReady(conn);
}

function handleTrackChange(data: Record<string, unknown>, conn: DataConnection): void {
  // Host handles OP request
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  if (!verifyOperator(conn, data)) {
    log.warn(`[Playlist] Rejected request-track-change from non-OP: ${conn?.peer}`);
    return;
  }

  const queueItemId = data.queueItemId;
  if (typeof queueItemId !== 'string' || !getQueueItemById(queueItemId)) {
    log.warn(`[Playlist] Invalid queue item ID: ${String(queueItemId)}`);
    return;
  }
  if (refuseOperatorRequestDuringShare(conn)) return;
  // Keep the requesting connection across the iframe seek wait so playback
  // authority is checked again before this becomes a host-local selection.
  if (
    deferStandardHostManualNavigation('operator track change', () => handleTrackChange(data, conn))
  ) {
    return;
  }
  observePlayTrack(
    playTrack(queueItemId, undefined, { explicitPlaybackIntent: true, requestedBy: conn }),
    'apply the operator track change',
  );
}

function handleRequestNextTrack(data: Record<string, unknown>, conn: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  if (!verifyOperator(conn, data)) {
    log.warn(`[Playlist] Rejected request-next-track from non-OP: ${conn?.peer}`);
    return;
  }
  if (!isTrackStepCurrent(data, conn)) {
    log.debug('[Playlist] Ignoring stale next-track request');
    return;
  }
  if (refuseOperatorRequestDuringShare(conn)) return;
  if (
    deferStandardHostManualNavigation('operator next track', () =>
      handleRequestNextTrack(data, conn),
    )
  ) {
    return;
  }
  playNextTrack({ requestedBy: conn });
  rememberTrackStep(data, conn);
}

function handleRequestPrevTrack(data: Record<string, unknown>, conn: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  if (!verifyOperator(conn, data)) {
    log.warn(`[Playlist] Rejected request-prev-track from non-OP: ${conn?.peer}`);
    return;
  }
  if (!isTrackStepCurrent(data, conn)) {
    log.debug('[Playlist] Ignoring stale previous-track request');
    return;
  }
  if (refuseOperatorRequestDuringShare(conn)) return;
  if (
    deferStandardHostManualNavigation('operator previous track', () =>
      handleRequestPrevTrack(data, conn),
    )
  ) {
    return;
  }
  playPrevTrack(conn);
  rememberTrackStep(data, conn);
}

/** The requester gets the same mode as everyone, named as the answer to its press. */
function announceRequestedQueueMode(
  frame: QueueModeFrame,
  requestId: unknown,
  conn: DataConnection,
): void {
  broadcastExcept(conn.peer, frame);
  safeSend(conn, typeof requestId === 'number' ? { ...frame, requestId } : frame);
}

function handleRequestSetting(data: Record<string, unknown>, conn: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (hostConn) return;

  if (!verifyOperator(conn, data, 'queue.mutate')) {
    log.warn(`[Playlist] Rejected request-setting from non-OP: ${conn?.peer}`);
    return;
  }

  // The validator admits only the queue modes; room effects travel as one
  // atomic settings snapshot (audio/effects.ts).
  switch (data.settingType) {
    case MSG.REPEAT_MODE: {
      const mode = Number(data.value) || 0;
      setRepeatMode(mode);
      announceRequestedQueueMode({ type: MSG.REPEAT_MODE, value: mode }, data.requestId, conn);
      break;
    }
    case MSG.SHUFFLE_MODE: {
      const enabled = !!data.value;
      setShuffle(enabled);
      announceRequestedQueueMode({ type: MSG.SHUFFLE_MODE, value: enabled }, data.requestId, conn);
      break;
    }
  }
}

// ─── Load Demo Media ──────────────────────────────────────────────

// ─── Handle Files Selected ────────────────────────────────────────

function broadcastPlaylistSnapshot(): void {
  broadcast({ type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot() });
}

// ─── Playlists (docs/design/multi-playlist-2026-10-21.md) ────────

function isStandardRoomHost(): boolean {
  return getRoomContext().kind === 'standard' && isCoordinator();
}

/** Standard host: publish every playlist's summary locally and to guests. */
function publishPlaylistSlots(): void {
  if (!isStandardRoomHost()) return;
  const summary = createPlaylistSlotsSummary();
  const previous = getState('playlist.slots');
  // Title refreshes and reorders keep every count and size; send nothing then.
  if (previous && JSON.stringify(previous) === JSON.stringify(summary)) return;
  setState('playlist.slots', summary);
  broadcast({
    type: MSG.PLAYLIST_SLOTS,
    activeSlot: summary.activeSlot,
    slots: [...summary.slots],
  });
}

function sendPlaylistSlots(conn: DataConnection): void {
  if (!isStandardRoomHost()) return;
  const summary = createPlaylistSlotsSummary();
  safeSend(conn, {
    type: MSG.PLAYLIST_SLOTS,
    activeSlot: summary.activeSlot,
    slots: [...summary.slots],
  });
}

function handlePlaylistSlots(
  data: { activeSlot: number; slots: { count: number; bytes: number | null }[] },
  conn: DataConnection,
): void {
  if (getState('network.hostConn') !== conn) return;
  setState('playlist.slots', { activeSlot: data.activeSlot, slots: data.slots });
}

/** Standard host: stop everything and make `slot` the active playlist. */
function switchActivePlaylistAsHost(slot: number): boolean {
  if (!isStandardRoomHost() || isSystemAudioHoldingPlayer()) return false;
  if (!isPlaylistSlot(slot) || slot === getActivePlaylistSlot()) return false;
  const currentQueueItemId = getCurrentQueueItemId();
  if (currentQueueItemId && isCurrentRemovalBlockedByManualOffset([currentQueueItemId])) {
    return false;
  }
  const incoming = swapActivePlaylist(slot, getState('playlist.items') || []);
  if (!incoming) return false;

  stopAllMedia({ cancelInFlight: true });
  clearPreloadState();
  cancelOutgoingFileTransfers();
  setCurrentAudioBuffer(null);
  setPlaybackTrackMeta(null);
  setState('files.current', null);
  setState('transfer.meta', null);
  setState('playback.pendingRecoveryTarget', null);
  setState('recovery.pending', false);
  bus.emit('ui:play-btn-state', false);

  commitPlaylistItems(incoming, { currentQueueItemId: null });
  resetShuffleOrder();
  resetPlaylistVideoOrder();
  endLaterRounds();
  if (getState('playlist.isShuffle')) generateShuffleOrder();
  // Guests hear of the switch before the new tracks, so a deletion they wait
  // for never takes the replaced list as its confirmation.
  publishPlaylistSlots();
  broadcastPlaylistSnapshot();
  return true;
}

/**
 * Why a transfer did nothing: a target is full, a system audio share locks the
 * list, the current track cannot leave while its manual sync is being applied,
 * or the playlist is not the one the tracks were picked from any more.
 */
type TrackTransferRefusal = 'full' | 'sharing' | 'held' | 'changed';

/**
 * Standard host: copy or move active-playlist tracks to the end of other
 * playlists, keeping the active order. Move removes them from the active
 * playlist exactly like a deletion. Returns how many tracks went.
 */
function transferTracksAsHost(
  queueItemIds: readonly QueueItemId[],
  targetSlots: readonly number[],
  mode: PlaylistTransferMode,
): number | TrackTransferRefusal {
  if (!isStandardRoomHost()) return 'changed';
  if (isSystemAudioHoldingPlayer()) return 'sharing';
  const requested = new Set(queueItemIds);
  const selected = (getState('playlist.items') || []).filter((item) =>
    requested.has(item.queueItemId),
  );
  if (selected.length === 0) return 'changed';
  if (mode === 'move' && isCurrentRemovalBlockedByManualOffset(queueItemIds)) return 'held';
  if (!targetSlots.every((slot) => canAppendToPlaylistSlot(slot, selected.length))) return 'full';
  if (!appendToInactivePlaylists(selected, targetSlots)) return 'changed';
  if (mode === 'move') removeQueueItems(selected.map((item) => item.queueItemId));
  publishPlaylistSlots();
  return selected.length;
}

function showTransferDone(mode: PlaylistTransferMode, count: number): void {
  showToast(t(mode === 'move' ? 'toast.moved_tracks' : 'toast.copied_tracks', { count }));
}

function canMutateRoomQueue(): boolean {
  if (hasRoomCapability('queue.mutate')) return true;
  showRoomCapabilityRequired('queue.mutate');
  return false;
}

/** The host's own press meets a manual sync still being applied: say so. */
function showHeldByManualOffset(): void {
  showToast(t('toast.sync_not_ready'));
}

/** Make another playlist the room's active one. Playback stops. */
export function switchPlaylist(slot: number): boolean {
  if (getRoomContext().kind === 'pro') {
    return canMutateRoomQueue() && handleProRoomPlaylistSwitch(slot);
  }
  if (getState('network.hostConn')) {
    return (
      canMutateRoomQueue() &&
      sendStandardQueueMutationRequest({
        type: MSG.REQUEST_PLAYLIST_SWITCH,
        requestId: createQueueItemId(),
        baseRevision: getState('playlist.revision'),
        slot,
      })
    );
  }
  if (isSystemAudioHoldingPlayer()) {
    showToast(t('system_audio.sharing'));
    return false;
  }
  const currentQueueItemId = getCurrentQueueItemId();
  if (
    slot !== getActivePlaylistSlot() &&
    currentQueueItemId &&
    isCurrentRemovalBlockedByManualOffset([currentQueueItemId])
  ) {
    showHeldByManualOffset();
    return false;
  }
  return switchActivePlaylistAsHost(slot);
}

/** Copy or move active-playlist tracks to other playlists. */
export function transferTracks(
  queueItemIds: readonly QueueItemId[],
  targetSlots: readonly number[],
  mode: PlaylistTransferMode,
): boolean {
  if (queueItemIds.length === 0 || targetSlots.length === 0) return false;
  if ((getRoomContext().kind === 'pro' || getState('network.hostConn')) && !canMutateRoomQueue()) {
    return false;
  }
  // Another device may have deleted some of the picked tracks meanwhile.
  const ids = [...new Set(queueItemIds)].filter((queueItemId) => getQueueItemById(queueItemId));
  const targets = [...new Set(targetSlots)];
  if (ids.length === 0) {
    showToast(t('playlist.mutation_retry'));
    return false;
  }
  if (getRoomContext().kind === 'pro') {
    return handleProRoomTrackTransfer(ids, targets, mode, (count) => showTransferDone(mode, count));
  }
  if (getState('network.hostConn')) {
    return sendStandardQueueMutationRequest(
      {
        type: MSG.REQUEST_PLAYLIST_TRANSFER,
        requestId: createQueueItemId(),
        baseRevision: getState('playlist.revision'),
        queueItemIds: ids,
        targetSlots: targets,
        mode,
      },
      { onApplied: () => showTransferDone(mode, ids.length) },
    );
  }
  const moved = transferTracksAsHost(ids, targets, mode);
  if (typeof moved === 'number') {
    showTransferDone(mode, moved);
    return true;
  }
  if (moved === 'held') showHeldByManualOffset();
  else if (moved === 'sharing') showToast(t('system_audio.sharing'));
  else showToast(t(moved === 'full' ? 'playlist.queue_full' : 'playlist.mutation_retry'));
  return false;
}

/**
 * During the demo an administrator may not change which room track or playlist
 * is chosen. Removing the chosen track plays the next one, and an emptied
 * playlist stops all media, so both would end the demo's sound on every device.
 */
function removalChangesSelection(queueItemIds: readonly QueueItemId[]): boolean {
  const removed = new Set(queueItemIds);
  const currentQueueItemId = getCurrentQueueItemId();
  return (
    (currentQueueItemId !== null && removed.has(currentQueueItemId)) ||
    (getState('playlist.items') || []).every((item) => removed.has(item.queueItemId))
  );
}

function handleRequestPlaylistSwitch(
  data: { requestId: string; baseRevision: number; slot: number },
  conn: DataConnection,
): void {
  const outcome = acceptStandardQueueMutationRequest({
    conn,
    requestId: data.requestId,
    requestName: MSG.REQUEST_PLAYLIST_SWITCH,
    fingerprint: JSON.stringify([MSG.REQUEST_PLAYLIST_SWITCH, data.baseRevision, data.slot]),
  });
  if (outcome !== 'accepted') return;
  // Switching to the playlist that is already active is already done.
  const refusedByDemo = getState('demo.active') && data.slot !== getActivePlaylistSlot();
  const applied =
    !refusedByDemo &&
    (data.slot === getActivePlaylistSlot() || switchActivePlaylistAsHost(data.slot));
  if (!applied) sendPlaylistSlots(conn);
  settleStandardQueueMutationRequest(
    conn,
    data.requestId,
    applied
      ? { outcome: 'applied' }
      : {
          outcome: 'rejected',
          code: refusedByDemo
            ? 'demo-active'
            : isSystemAudioHoldingPlayer()
              ? 'system-audio'
              : 'conflict',
        },
  );
}

function handleRequestPlaylistTransfer(
  data: {
    requestId: string;
    baseRevision: number;
    queueItemIds: QueueItemId[];
    targetSlots: number[];
    mode: PlaylistTransferMode;
  },
  conn: DataConnection,
): void {
  const outcome = acceptStandardQueueMutationRequest({
    conn,
    requestId: data.requestId,
    requestName: MSG.REQUEST_PLAYLIST_TRANSFER,
    fingerprint: JSON.stringify([
      MSG.REQUEST_PLAYLIST_TRANSFER,
      data.baseRevision,
      data.queueItemIds,
      data.targetSlots,
      data.mode,
    ]),
  });
  if (outcome !== 'accepted') return;
  const refusedByDemo =
    getState('demo.active') && data.mode === 'move' && removalChangesSelection(data.queueItemIds);
  let moved: number | TrackTransferRefusal = 'changed';
  try {
    if (!refusedByDemo) {
      moved = transferTracksAsHost(data.queueItemIds, data.targetSlots, data.mode);
    }
  } catch (error) {
    log.warn('[Playlist] Standard operator transfer failed:', error);
  }
  const applied = typeof moved === 'number';
  if (!applied) {
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    sendPlaylistSlots(conn);
  }
  settleStandardQueueMutationRequest(
    conn,
    data.requestId,
    applied
      ? { outcome: 'applied' }
      : {
          outcome: 'rejected',
          code: refusedByDemo
            ? 'demo-active'
            : moved === 'sharing'
              ? 'system-audio'
              : moved === 'full'
                ? 'queue-full'
                : 'conflict',
        },
  );
}

function isQueueItemIdInUse(queueItemId: QueueItemId): boolean {
  return (
    !!getQueueItemById(queueItemId) ||
    getInactivePlaylistItems().some((item) => item.queueItemId === queueItemId)
  );
}

/**
 * Add files on the host, from the first one as far as the playlist has room,
 * and say in one notice what was left out. An administrator's upload brings its own chat line and
 * its confirmation on the administrator's device, both once per batch.
 */
function appendStandardHostFiles(
  files: readonly File[],
  rejectedCount = 0,
  actorName = localQueueActorName(),
  targetSlot = getActivePlaylistSlot(),
  uploader?: DataConnection,
  uploadId?: string,
): boolean {
  if (
    files.length === 0 ||
    getState('network.appRole') !== 'host' ||
    getState('network.hostConn') ||
    getRoomContext().kind !== 'standard'
  ) {
    return false;
  }

  const fitting = files.slice(0, playlistSlotRoom(targetSlot));
  if (fitting.length === 0) {
    showToast(t('playlist.queue_full'));
    return false;
  }
  const overflowCount = files.length - fitting.length;

  const addedItems = fitting.map((file, index): PlaylistItem => ({
    // The upload names its queue item: the sender then knows its own file in it.
    queueItemId:
      index === 0 && isQueueItemId(uploadId) && !isQueueItemIdInUse(uploadId)
        ? uploadId
        : createQueueItemId(),
    type: 'file',
    file,
    name: file.name,
    title: stripRecognizedAudioFileExtension(file.name),
    videoId: null,
    playlistId: null,
  }));
  const addedMessage = t('toast.added_tracks', { count: addedItems.length });
  const leftOutMessage = [
    overflowCount > 0 && t('toast.tracks_left_out_full', { count: overflowCount }),
    rejectedCount > 0 && t('toast.unsupported_files_excluded', { count: rejectedCount }),
  ]
    .filter(Boolean)
    .join('\n');
  const announce = (): void => {
    if (uploader) return;
    broadcastTracksAdded(actorName, addedItems.length, addedItems[0]?.title);
    if (leftOutMessage) showToast(`${addedMessage}\n${leftOutMessage}`, { keepReadable: true });
    else showToast(addedMessage);
  };

  // The room switched playlists after these files were chosen. They still go
  // where they were meant to, and nothing starts playing from there.
  if (targetSlot !== getActivePlaylistSlot()) {
    if (!addToInactivePlaylist(targetSlot, addedItems)) return false;
    publishPlaylistSlots();
    announce();
    return true;
  }

  const playlist = [...(getState('playlist.items') || []), ...addedItems];
  const addedQueueItemIds = addedItems.map((item) => item.queueItemId);
  const firstAddedQueueItemId = addedQueueItemIds[0] ?? null;
  const previousCurrentQueueItemId = getCurrentQueueItemId();
  const shouldAutoPlay =
    firstAddedQueueItemId !== null && isQueueIdle() && previousCurrentQueueItemId === null;

  commitPlaylistItems(playlist, {
    currentQueueItemId: shouldAutoPlay ? firstAddedQueueItemId : previousCurrentQueueItemId,
  });
  broadcastPlaylistSnapshot();
  bus.emit('playlist:items-added', addedQueueItemIds);
  announce();

  if (shouldAutoPlay && firstAddedQueueItemId) {
    // Until something has played in this room, an added file waits for Play like
    // the first one, also when it replaces a first file that was removed.
    if (!getState('player.hasPlayed')) setState('player.isFirstTrackLoad', true);
    observePlayTrack(
      playTrack(firstAddedQueueItemId, undefined, {
        requestedBy: uploader,
        // The first track is ready at once, and its notice replaces the one above.
        leftOutNotice: overflowCount > 0 ? `${addedMessage}\n${leftOutMessage}` : leftOutMessage,
      }),
      'autoplay the first added track',
    );
  } else {
    schedulePreload(1000);
  }
  return true;
}

async function handleFilesSelected(selected: FileList | readonly File[] | null): Promise<void> {
  if (!selected || selected.length === 0) return;

  const resolved = resolveContainerLabels(selected);
  const files = resolved instanceof Promise ? await resolved : resolved;

  const hostConn = getState('network.hostConn');
  if ((getRoomContext().kind === 'pro' || hostConn) && !hasRoomCapability('asset.upload')) {
    showRoomCapabilityRequired('asset.upload');
    return;
  }

  // MUSIXQUARE is music-only — videos are served through the YouTube path.
  // The picker `accept` attribute is only a hint. This shared consumer is the
  // authoritative guard for picker overrides, drops, and future entry points.
  // Native decode still decides whether a candidate is actually playable.
  const { accepted, rejected } = partitionAudioFileCandidates(files);

  if (accepted.length === 0) {
    if (rejected.length > 0) showToast(t('toast.no_supported_audio_files'));
    return;
  }

  // A persistent PRO room owns upload, quota accounting, and authoritative
  // playlist publication. Standard rooms have no registered hook and retain
  // the original in-memory path below.
  if (getRoomContext().kind === 'pro') {
    if (handleProRoomFiles(accepted, rejected.length)) return;
    showToast(t('error.network_generic'));
    return;
  }

  if (hostConn && getRoomContext().kind === 'standard') {
    uploadStandardOperatorFiles(accepted, rejected.length).catch((error) => {
      log.warn('[Playlist] Standard-room operator upload failed', error);
    });
    return;
  }

  let targetSlot = getActivePlaylistSlot();
  // The bounded direct-file budget counts LAN guests only. Remote guests
  // already use R2 from the first recipient, so they must not make an
  // otherwise-small local fanout look like a nine-device local room.
  const connectedLocalGuestCount = getState('network.connectedPeers').filter(
    (peer) =>
      peer.status === 'connected' && peer.conn?.open === true && peer.connectionType === 'local',
  ).length;
  if (
    connectedLocalGuestCount >= WARN_WHEN_CONNECTED_LOCAL_GUESTS_AT_LEAST &&
    !hasFileShareWarned()
  ) {
    const sessionCode = getState('network.sessionCode');
    const res = await showDialog({
      title: t('dialog.large_room_file.title'),
      message: t('dialog.large_room_file.message'),
      buttonText: t('dialog.continue'),
      secondaryText: t('common.cancel'),
    });
    if (res.action !== 'ok') return;
    markFileShareWarned();
    // The question can stay open across a switch, or across a new session,
    // which has playlists of its own.
    if (getState('network.sessionCode') !== sessionCode) targetSlot = getActivePlaylistSlot();
  }

  appendStandardHostFiles(accepted, rejected.length, localQueueActorName(), targetSlot);
}

// ─── Init ──────────────────────────────────────────────────────────

function findSequentialRemovalSuccessor(
  previousItems: readonly PlaylistItem[],
  currentIndex: number,
  removedQueueItemIds: ReadonlySet<QueueItemId>,
): QueueItemId | null {
  for (let index = currentIndex + 1; index < previousItems.length; index++) {
    const candidate = previousItems[index];
    if (candidate && !removedQueueItemIds.has(candidate.queueItemId)) {
      return candidate.queueItemId;
    }
  }
  for (let index = currentIndex - 1; index >= 0; index--) {
    const candidate = previousItems[index];
    if (candidate && !removedQueueItemIds.has(candidate.queueItemId)) {
      return candidate.queueItemId;
    }
  }
  return null;
}

function findShuffleRemovalSuccessor(
  previousShuffleOrder: readonly QueueItemId[],
  currentQueueItemId: QueueItemId,
  removedQueueItemIds: ReadonlySet<QueueItemId>,
  canWrap: boolean,
): QueueItemId | null {
  const currentPosition = previousShuffleOrder.indexOf(currentQueueItemId);
  if (currentPosition < 0) return null;

  for (let index = currentPosition + 1; index < previousShuffleOrder.length; index++) {
    const candidate = previousShuffleOrder[index];
    if (candidate && !removedQueueItemIds.has(candidate)) return candidate;
  }
  if (!canWrap) return null;
  for (let index = 0; index < currentPosition; index++) {
    const candidate = previousShuffleOrder[index];
    if (candidate && !removedQueueItemIds.has(candidate)) return candidate;
  }
  return null;
}

function isCurrentRemovalBlockedByManualOffset(queueItemIds: readonly QueueItemId[]): boolean {
  const currentQueueItemId = getCurrentQueueItemId();
  return (
    currentQueueItemId !== null &&
    queueItemIds.includes(currentQueueItemId) &&
    isStandardHostManualOffsetTransactionPending()
  );
}

function handleRequestPlaylistRemove(
  data: {
    requestId: string;
    baseRevision: number;
    queueItemIds: QueueItemId[];
  },
  conn: DataConnection,
): void {
  const fingerprint = JSON.stringify([
    MSG.REQUEST_PLAYLIST_REMOVE,
    data.baseRevision,
    data.queueItemIds,
  ]);
  const outcome = acceptStandardQueueMutationRequest({
    conn,
    requestId: data.requestId,
    requestName: MSG.REQUEST_PLAYLIST_REMOVE,
    fingerprint,
  });
  if (outcome !== 'accepted') {
    if (outcome !== 'unauthorized') {
      safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    }
    return;
  }

  // Removal is stable-ID based and therefore safely rebases over unrelated
  // appends/reorders. Missing rows are already removed, so retain idempotency.
  const liveQueueItemIds = data.queueItemIds.filter((queueItemId) => getQueueItemById(queueItemId));
  if (liveQueueItemIds.length === 0) {
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    settleStandardQueueMutationRequest(conn, data.requestId, { outcome: 'applied' });
    return;
  }
  const refusedByDemo = getState('demo.active') && removalChangesSelection(liveQueueItemIds);
  // The list is locked during a share. Removing the selected track here would
  // also start its successor and end the share for everyone.
  const sharing = isSystemAudioHoldingPlayer();
  if (refusedByDemo || sharing || isCurrentRemovalBlockedByManualOffset(liveQueueItemIds)) {
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    settleStandardQueueMutationRequest(conn, data.requestId, {
      outcome: 'rejected',
      code: refusedByDemo ? 'demo-active' : sharing ? 'system-audio' : 'conflict',
    });
    return;
  }
  try {
    removeQueueItems(liveQueueItemIds);
    settleStandardQueueMutationRequest(conn, data.requestId, { outcome: 'applied' });
  } catch (error) {
    log.warn('[Playlist] Standard operator removal failed:', error);
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    settleStandardQueueMutationRequest(conn, data.requestId, {
      outcome: 'rejected',
      code: 'internal-error',
    });
  }
}

function handleRequestPlaylistReorder(
  data: {
    requestId: string;
    baseRevision: number;
    queueItemId: QueueItemId;
    beforeQueueItemId: QueueItemId | null;
  },
  conn: DataConnection,
): void {
  const fingerprint = JSON.stringify([
    MSG.REQUEST_PLAYLIST_REORDER,
    data.baseRevision,
    data.queueItemId,
    data.beforeQueueItemId,
  ]);
  const outcome = acceptStandardQueueMutationRequest({
    conn,
    requestId: data.requestId,
    requestName: MSG.REQUEST_PLAYLIST_REORDER,
    fingerprint,
  });
  if (outcome !== 'accepted') {
    if (outcome !== 'unauthorized') {
      safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    }
    return;
  }

  if (isSystemAudioHoldingPlayer()) {
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    settleStandardQueueMutationRequest(conn, data.requestId, {
      outcome: 'rejected',
      code: 'system-audio',
    });
    return;
  }

  // Rebase by stable identity when concurrent mutations leave both anchors
  // alive. A removed insertion anchor is ambiguous, so reject and converge.
  if (
    !getQueueItemById(data.queueItemId) ||
    (data.beforeQueueItemId !== null && !getQueueItemById(data.beforeQueueItemId))
  ) {
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    settleStandardQueueMutationRequest(conn, data.requestId, {
      outcome: 'rejected',
      code: 'invalid-target',
    });
    return;
  }
  if (!moveQueueItemBefore(data.queueItemId, data.beforeQueueItemId)) {
    // Already in the requested position is an idempotent success, not an
    // invalid target. Repaint the caller after its drag projection and settle
    // without incrementing the authoritative revision.
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    settleStandardQueueMutationRequest(conn, data.requestId, { outcome: 'applied' });
    return;
  }
  try {
    reorderQueueItem(data.queueItemId, data.beforeQueueItemId, getState('playlist.revision'));
    settleStandardQueueMutationRequest(conn, data.requestId, { outcome: 'applied' });
  } catch (error) {
    log.warn('[Playlist] Standard operator reorder failed:', error);
    safeSend(conn, { type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), refresh: true });
    settleStandardQueueMutationRequest(conn, data.requestId, {
      outcome: 'rejected',
      code: 'internal-error',
    });
  }
}

function removeQueueItems(queueItemIds: readonly QueueItemId[]): void {
  // The playlist view hides the rows of a deletion it sent until the room
  // answers; a refusal brings exactly those rows back.
  const refuse = (): void => {
    bus.emit('playlist:removal-refused', queueItemIds);
  };
  if (getRoomContext().kind === 'pro') {
    if (!hasRoomCapability('queue.mutate')) {
      showRoomCapabilityRequired('queue.mutate');
      refuse();
      return;
    }
    if (!handleProRoomTrackRemoval(queueItemIds)) {
      showToast(t('error.network_generic'));
      refuse();
    }
    return;
  }
  if (getState('network.hostConn')) {
    if (getRoomContext().kind === 'standard' && hasRoomCapability('queue.mutate')) {
      const sent = sendStandardQueueMutationRequest(
        {
          type: MSG.REQUEST_PLAYLIST_REMOVE,
          requestId: createQueueItemId(),
          baseRevision: getState('playlist.revision'),
          queueItemIds: [...new Set(queueItemIds)],
        },
        { onRejected: refuse },
      );
      if (!sent) refuse();
    }
    return;
  }

  const previousItems = getState('playlist.items') || [];
  const requestedIds = new Set(queueItemIds);
  if (requestedIds.size === 0) return;

  const currentQueueItemId = getCurrentQueueItemId();
  if (isCurrentRemovalBlockedByManualOffset(queueItemIds)) {
    showHeldByManualOffset();
    refuse();
    return;
  }

  const removedQueueItemIds = new Set<QueueItemId>();
  for (const item of previousItems) {
    if (requestedIds.has(item.queueItemId)) removedQueueItemIds.add(item.queueItemId);
  }
  if (removedQueueItemIds.size === 0) return;

  const currentIndex = findQueueItemIndex(currentQueueItemId, previousItems);
  const wasCurrent = !!currentQueueItemId && removedQueueItemIds.has(currentQueueItemId);
  const previousShuffleOrder = [..._shuffleOrder];
  const nextShuffleOrder = previousShuffleOrder.filter(
    (queueItemId) => !removedQueueItemIds.has(queueItemId),
  );
  const nextItems = previousItems.filter((item) => !removedQueueItemIds.has(item.queueItemId));

  let successorQueueItemId = currentQueueItemId;
  if (wasCurrent) {
    const sequentialSuccessor = findSequentialRemovalSuccessor(
      previousItems,
      currentIndex,
      removedQueueItemIds,
    );
    // The last track of a shuffled pass has no successor: the playlist ends.
    successorQueueItemId =
      getState('playlist.isShuffle') &&
      currentQueueItemId &&
      previousShuffleOrder.includes(currentQueueItemId)
        ? findShuffleRemovalSuccessor(
            previousShuffleOrder,
            currentQueueItemId,
            removedQueueItemIds,
            (getState('playlist.repeatMode') || 0) === 1,
          )
        : sequentialSuccessor;
  }
  const staysPlaying = wasCurrent && isCurrentTrackPlayingOrStarting();

  commitPlaylistItems(nextItems, { currentQueueItemId: successorQueueItemId });
  _shuffleOrder = nextShuffleOrder;
  if (_shuffleOrder.length === 0) {
    _shufflePosition = 0;
  } else {
    const shuffleAnchor = successorQueueItemId ? _shuffleOrder.indexOf(successorQueueItemId) : -1;
    _shufflePosition =
      shuffleAnchor >= 0 ? shuffleAnchor : Math.min(_shufflePosition, _shuffleOrder.length - 1);
  }

  const preloadOwnsRemovedItem =
    removedQueueItemIds.has(getState('preload.nextQueueItemId') ?? '') ||
    removedQueueItemIds.has(getState('preload.ready')?.queueItemId ?? '') ||
    removedQueueItemIds.has(getState('preload.activeTarget')?.queueItemId ?? '');
  if (preloadOwnsRemovedItem) clearPreloadState(false, !wasCurrent);

  const recoveryTarget = getState('playback.pendingRecoveryTarget');
  if (recoveryTarget?.queueItemId && removedQueueItemIds.has(recoveryTarget.queueItemId)) {
    setState('playback.pendingRecoveryTarget', null);
    setState('recovery.pending', false);
  }

  const connectedPeers = getState('network.connectedPeers') || [];
  if (
    connectedPeers.some((peer) =>
      [...removedQueueItemIds].some((queueItemId) => peer.preloadedQueueItemIds.has(queueItemId)),
    )
  ) {
    setState(
      'network.connectedPeers',
      connectedPeers.map((peer) => {
        const preloadedQueueItemIds = new Set(peer.preloadedQueueItemIds);
        let changed = false;
        for (const queueItemId of removedQueueItemIds) {
          changed = preloadedQueueItemIds.delete(queueItemId) || changed;
        }
        if (!changed) return peer;
        return { ...peer, preloadedQueueItemIds };
      }),
    );
  }

  if (nextItems.length === 0) {
    stopAllMedia({ cancelInFlight: true });
    clearPreloadState();
    cancelOutgoingFileTransfers();
    setCurrentAudioBuffer(null);
    setPlaybackTrackMeta(null);
    setState('files.current', null);
    setState('transfer.meta', null);
    bus.emit('ui:play-btn-state', false);
  }

  broadcastPlaylistSnapshot();

  if (wasCurrent && successorQueueItemId) {
    setCurrentAudioBuffer(null);
    setState('files.current', null);
    // The snapshot already selects the successor. Preserve its occurrence
    // boundary so a repeated video cannot take the current-row replay path.
    // Removing a track is no Play command: a paused room, or one that never
    // played, gets the successor ready without starting it.
    observePlayTrack(
      playTrack(successorQueueItemId, undefined, {
        forceNewYouTubeOccurrence: true,
        startPaused: !staysPlaying,
        queueStep: 'next',
      }),
      'load the successor after removal',
    );
  } else if (wasCurrent && nextItems.length > 0) {
    handleEndOfPlaylist('shuffle-end');
  } else if (preloadOwnsRemovedItem && nextItems.length > 0) {
    schedulePreload();
  }
}

function reorderQueueItem(
  queueItemId: QueueItemId,
  beforeQueueItemId: QueueItemId | null,
  baseRevision: number,
): void {
  if (getRoomContext().kind === 'pro') {
    if (!hasRoomCapability('queue.mutate')) {
      showRoomCapabilityRequired('queue.mutate');
      return;
    }
    if (!handleProRoomTrackReorder(queueItemId, beforeQueueItemId, baseRevision)) {
      showToast(t('error.network_generic'));
    }
    return;
  }
  if (getState('network.hostConn')) {
    if (getRoomContext().kind === 'standard' && hasRoomCapability('queue.mutate')) {
      sendStandardQueueMutationRequest({
        type: MSG.REQUEST_PLAYLIST_REORDER,
        requestId: createQueueItemId(),
        baseRevision,
        queueItemId,
        beforeQueueItemId,
      });
    }
    return;
  }
  if (baseRevision !== getState('playlist.revision')) {
    log.debug('[Playlist] Ignoring reorder from a stale playlist revision');
    return;
  }

  const reordered = moveQueueItemBefore(queueItemId, beforeQueueItemId);
  if (!reordered) return;

  commitPlaylistItems(reordered);
  broadcastPlaylistSnapshot();

  // Sequential order defines the speculative preload target. Re-evaluate it
  // after every reorder; schedulePreload coalesces rapid drags, while
  // preloadNextTrack preserves an already-ready resident when its stable
  // queue occurrence is still the intended target.
  schedulePreload();
}

function failedAuthorityPrepare(
  request: Readonly<ProPlaybackPrepareRequest>,
  reason: ProPlaybackPrepareFailureReason,
): ProPlaybackPrepareResult {
  return {
    status: 'failed',
    authority: request.authority,
    queueItemId: request.queueItemId,
    reason,
  };
}

function supersededAuthorityPrepare(
  request: Readonly<ProPlaybackPrepareRequest>,
): ProPlaybackPrepareResult {
  return {
    status: 'superseded',
    authority: request.authority,
    queueItemId: request.queueItemId,
    reason: 'superseded',
  };
}

async function prepareAuthoritativePlayback(
  request: Readonly<ProPlaybackPrepareRequest>,
): Promise<ProPlaybackPrepareResult> {
  const item = getQueueItemById(request.queueItemId);
  if (!item) return failedAuthorityPrepare(request, 'missing-track');
  if (getState('room.context').kind !== 'pro' || !isProPlaybackAuthorityToken(request.authority)) {
    return failedAuthorityPrepare(request, 'inactive-room');
  }
  // Failure belongs to this device and immutable queue occurrence, not a
  // playback revision. Heartbeats, seeks and resumes must not fetch/decode it
  // again, while a different occurrence remains eligible for preparation.
  if (item.type === 'file' && isTrackFailed(getTrackKeyFromItem(item))) {
    return failedAuthorityPrepare(request, 'device-unavailable');
  }

  const positionSeconds = Number.isFinite(request.positionSeconds)
    ? Math.max(0, request.positionSeconds)
    : 0;
  const subIndex = request.youtubeSubIndex ?? 0;
  const resolvedVideoId =
    item.type === 'youtube'
      ? request.youtubeVideoId || getPlaylistSubItems(item)?.ids?.[subIndex] || item.videoId || null
      : null;

  let reuseResidentYouTube = false;
  let keptLoadDeadlineAtMs: number | undefined;
  if (
    item.type === 'youtube' &&
    resolvedVideoId &&
    isYouTubeOwner() &&
    isYtPlayerReady() &&
    !isYtLoadInProgress()
  ) {
    try {
      reuseResidentYouTube =
        (getYouTubePlayer()?.getVideoData?.()?.video_id || '') === resolvedVideoId;
    } catch {
      reuseResidentYouTube = false;
    }
  } else if (
    request.missedReady &&
    resolvedVideoId &&
    isYouTubeOccurrenceStillLoading(request.queueItemId, resolvedVideoId)
  ) {
    // The COMMIT catch-up after this device's PREPARE of the occurrence missed
    // READY: that PREPARE's load of this video is still in flight (its iframe
    // still handshaking, or the IFrame API script still loading). Keep it
    // instead of loading again; the authority preparation below waits for it.
    reuseResidentYouTube = true;
    keptLoadDeadlineAtMs = request.missedReadyJoinAtMs;
  }

  try {
    if (item.type === 'youtube') {
      // A PRO late-join snapshot can arrive while the join gesture's silent
      // iOS prime bounce is still awaiting PLAYING. Let that exact gesture
      // finish before loadYouTubeVideo replaces the resident occurrence and
      // clears its bounce flag. The wait is bounded and a no-op elsewhere.
      await waitForPendingYouTubePrimeBounce();
      // The bounded wait deliberately happens before playTrack allocates a
      // load epoch. A newer PREPARE or server CANCEL can therefore supersede
      // this request without changing the epoch yet; consult the exact
      // authority-generation fence before the old request touches the iframe.
      if (request.isCurrent?.() === false) return supersededAuthorityPrepare(request);
    }
    if (
      request.prepareBudgetMs !== undefined &&
      isSystemAudioOwner() &&
      !isSystemAudioCaptureActive()
    ) {
      // The room chose this media over the share this device receives, and the
      // sharing device ends its share for this same PREPARE. End the reception
      // first: while the slot holds it, no other media can take over.
      bus.emit('system-audio:force-stop');
    }
    await playTrack(request.queueItemId, item.type === 'youtube' ? subIndex : undefined, {
      explicitPlaybackIntent: false,
      forceNewYouTubeOccurrence: item.type === 'youtube',
      proAuthority: request.authority,
      proAuthorityPreparation: {
        positionSeconds,
        youtubeSubIndex: item.type === 'youtube' ? subIndex : null,
        youtubeVideoId: resolvedVideoId,
        reuseResidentYouTube,
      },
      ...(item.type === 'file'
        ? {
            proFilePreparation: {
              queueItemId: request.queueItemId,
              positionSeconds,
            },
          }
        : {}),
    });

    if (request.isCurrent?.() === false) return supersededAuthorityPrepare(request);
    if (item.type === 'youtube') {
      if (!resolvedVideoId) return failedAuthorityPrepare(request, 'identity-mismatch');
      const prepared = await prepareYouTubeAuthorityOccurrence({
        authorityKey: getProPlaybackAuthorityKey(request.authority),
        queueItemId: request.queueItemId,
        videoId: resolvedVideoId,
        subIndex,
        positionSeconds,
        // Only a server PREPARE carries a READY budget. A restore, catch-up, or
        // participant-local rejoin may wait for a first player load instead of
        // failing and leaving the participant silent until the next heartbeat.
        ...(request.prepareBudgetMs === undefined
          ? { timeoutMs: PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS }
          : {}),
        keptLoadDeadlineAtMs,
        roomStart: request.roomStart,
      });
      if (
        keptLoadDeadlineAtMs !== undefined &&
        !prepared.ready &&
        prepared.reason === 'timeout' &&
        isYouTubeOccurrenceStillLoading(request.queueItemId, resolvedVideoId)
      ) {
        // The kept load has still not finished its handshake at the start this
        // catch-up plans: load the occurrence again, as without missedReady.
        return prepareAuthoritativePlayback({ ...request, missedReady: false });
      }
      if (!prepared.ready) return failedAuthorityPrepare(request, prepared.reason);
      return {
        status: 'ready',
        authority: request.authority,
        queueItemId: request.queueItemId,
        mediaKind: 'youtube',
        durationSeconds: prepared.durationSeconds,
        youtubeSubIndex: prepared.subIndex,
        youtubeVideoId: prepared.videoId,
      };
    }

    clearManagedTimer('decode-fail-advance');
    if (isTrackFailed(getTrackKeyFromItem(item))) {
      return failedAuthorityPrepare(request, 'device-unavailable');
    }
    const resident = getState('files.current');
    const buffer = getCurrentAudioBuffer();
    if (
      getCurrentQueueItemId() !== request.queueItemId ||
      resident?.queueItemId !== request.queueItemId ||
      !buffer
    ) {
      return failedAuthorityPrepare(request, 'decode-failed');
    }
    return {
      status: 'ready',
      authority: request.authority,
      queueItemId: request.queueItemId,
      mediaKind: 'file',
      durationSeconds:
        Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : null,
      youtubeSubIndex: null,
      youtubeVideoId: null,
    };
  } catch (error) {
    if (request.isCurrent?.() === false) return supersededAuthorityPrepare(request);
    clearManagedTimer('decode-fail-advance');
    log.warn('[PRO Playback] Participant preparation failed', error);
    return failedAuthorityPrepare(request, 'unknown');
  }
}

async function commitAuthoritativePlayback(
  request: Readonly<ProPlaybackCommitRequest>,
): Promise<ProPlaybackCommitResult> {
  if (request.state === 'idle') {
    const delayMs = Number.isFinite(request.scheduleDelayMs)
      ? Math.max(0, Math.min(30_000, request.scheduleDelayMs))
      : 0;
    if (delayMs > 0) await delay(delayMs);
    if (
      request.isCurrent?.() === false ||
      getState('room.context').kind !== 'pro' ||
      getState('room.context').roomId !== request.authority.roomId
    ) {
      return { status: 'superseded', authority: request.authority, reason: 'inactive-room' };
    }
    if (isSystemAudioHoldingPlayer()) {
      // The room lost its selection, and nothing was chosen instead: the share
      // goes on, with nothing left to return to at its end.
      setCurrentAudioBuffer(null);
      selectQueueItemById(null);
      setState('files.current', null);
      setState('player.pausedAt', 0);
      return { status: 'applied', authority: request.authority };
    }
    stopAllMedia({ cancelInFlight: true, silent: true });
    setCurrentAudioBuffer(null);
    setPlaybackTrackMeta(null);
    selectQueueItemById(null);
    setState('files.current', null);
    setState('player.pausedAt', 0);
    transition({ type: 'PAUSE', time: 0, queueItemId: null, endOfPlaylist: true });
    bus.emit('ui:seek-reset');
    return { status: 'applied', authority: request.authority };
  }

  const queueItemId = request.queueItemId;
  if (!queueItemId) {
    return { status: 'failed', authority: request.authority, reason: 'missing-track' };
  }
  const item = getQueueItemById(queueItemId);
  if (!item) return { status: 'failed', authority: request.authority, reason: 'missing-track' };
  if (item.type === 'file' && isTrackFailed(getTrackKeyFromItem(item))) {
    return { status: 'failed', authority: request.authority, reason: 'device-unavailable' };
  }

  // A silent checkpoint has nothing to change while a share holds the player.
  // It counts as applied: the share's end reads the room's checkpoint again for
  // a video, and leaves a file stopped until Play.
  if (request.state === 'paused' && isSystemAudioHoldingPlayer()) {
    return { status: 'applied', authority: request.authority };
  }

  const applied =
    item.type === 'youtube'
      ? await applyProPlaybackYouTubeCommit(request)
      : await applyProPlaybackFileCommit(request);
  // The same for a share that took the player while the pause waited. A failure
  // here would prepare the replaced media again, which ends the share.
  const leftToShare =
    request.state === 'paused' && request.isCurrent?.() !== false && isSystemAudioHoldingPlayer();
  return applied || leftToShare
    ? { status: 'applied', authority: request.authority }
    : { status: 'failed', authority: request.authority, reason: 'media-unavailable' };
}

async function invalidateUnavailableAuthoritativePlayback(
  request: Readonly<ProPlaybackCommitRequest>,
): Promise<void> {
  const initialItem = getQueueItemById(request.queueItemId);
  if (initialItem?.type !== 'file' || !isTrackFailed(getTrackKeyFromItem(initialItem))) return;
  const epoch = getCurrentLoadEpoch();
  const delayMs = Number.isFinite(request.scheduleDelayMs)
    ? Math.max(0, Math.min(30_000, request.scheduleDelayMs))
    : 0;
  if (delayMs > 0) await delay(delayMs);
  const context = getState('room.context');
  if (
    request.isCurrent?.() === false ||
    !isCurrentLoadEpoch(epoch) ||
    context.kind !== 'pro' ||
    context.roomId !== request.authority.roomId ||
    context.epoch !== request.authority.roomEpoch
  ) {
    return;
  }
  // Queue projection can update or remove this row while the scheduled COMMIT
  // waits, without starting a newer load. Apply only its current failed entry.
  const item = getQueueItemById(request.queueItemId);
  if (item?.type !== 'file' || !isTrackFailed(getTrackKeyFromItem(item))) return;
  // A rejected PREPARE leaves the outgoing renderer alone. Once the server
  // commits this unavailable occurrence, retire it locally so a healthy B
  // cannot keep playing when the room returns to previously failed A.
  if (
    getCurrentQueueItemId() === item.queueItemId &&
    !getCurrentAudioBuffer() &&
    !getState('files.current') &&
    !isFilePipelineBusyForPlay() &&
    !isExternalOwner() &&
    getState('playback.activity') === 'idle'
  ) {
    // Queue projection can select this occurrence from idle before COMMIT
    // publishes its title. Keep presentation current without another teardown.
    const selectionMeta = getPlaybackSelectionTrackMeta(item);
    if (getState('player.currentTrackMeta') !== selectionMeta) {
      setPlaybackTrackMeta(selectionMeta);
    }
    return;
  }
  stopAllMedia({ cancelInFlight: true });
  setCurrentAudioBuffer(null);
  setState('files.current', null);
  selectQueueItemById(item.queueItemId);
  setPlaybackTrackMeta(getPlaybackSelectionTrackMeta(item));
}

export function initPlaylist(): void {
  syncRepeatControl(getState('playlist.repeatMode') || 0);
  syncShuffleControl(!!getState('playlist.isShuffle'));
  bus.on('i18n:changed', () => {
    syncRepeatControl(getState('playlist.repeatMode') || 0);
    syncShuffleControl(!!getState('playlist.isShuffle'));
  });

  registerProPlaybackMediaEndpoint({
    prepare: prepareAuthoritativePlayback,
    commit: commitAuthoritativePlayback,
    isCheckpointReady: (request) => {
      if (
        getState('playback.activity') !== request.state ||
        getCurrentQueueItemId() !== request.queueItemId
      )
        return false;
      const item = request.queueItemId ? getQueueItemById(request.queueItemId) : null;
      if (item?.type === 'file') {
        return (
          !!getCurrentAudioBuffer() && getState('files.current')?.queueItemId === item.queueItemId
        );
      }
      if (item?.type !== 'youtube' || !isYouTubeOwner() || !isYtPlayerReady()) return false;
      try {
        return (
          (getYouTubePlayer()?.getVideoData?.()?.video_id || '') === request.youtubeVideoId &&
          (getState('youtube.currentSubIndex') ?? 0) === (request.youtubeSubIndex ?? 0)
        );
      } catch {
        return false;
      }
    },
    readRunningPosition: (media) => {
      if (!media.queueItemId) return null;
      return media.youtubeVideoId === null
        ? readRunningProFilePosition(media.queueItemId)
        : readProYouTubePosition(media, 'playing');
    },
    invalidateCommitted: invalidateUnavailableAuthoritativePlayback,
    cancel: () => {
      // Make slow R2/decode work lose ownership immediately. The explicit
      // authority generation in playback-authority-hooks fences any late
      // completion, while these existing cancellation seams release work.
      newLoadEpoch();
      cancelProRoomPlaylistFileResolution();
      clearManagedTimer('decode-fail-advance');
      cancelYouTubeAuthorityPreparation();
    },
  });
  // A new connection starts from the host's own bootstrap.
  forgetUnansweredQueueModes();
  bus.on('state:network.hostConn', forgetUnansweredQueueModes);
  const forgetTrackStep = (): void => {
    _lastTrackStep = null;
  };
  bus.on('state:playlist.currentQueueItemId', forgetTrackStep);
  bus.on('state:youtube.currentSubIndex', () => {
    if (getSelectedPlaylistVideoIndex() !== undefined) forgetTrackStep();
  });
  registerHandlers({
    [MSG.REPEAT_MODE]: handleRepeatMode,
    [MSG.SHUFFLE_MODE]: handleShuffleMode,
    [MSG.PLAYLIST_UPDATE]: handlePlaylistUpdate,
    [MSG.REQUEST_TRACK_CHANGE]: handleTrackChange,
    [MSG.REQUEST_NEXT_TRACK]: handleRequestNextTrack,
    [MSG.REQUEST_PREV_TRACK]: handleRequestPrevTrack,
    [MSG.REQUEST_SETTING]: handleRequestSetting,
    [MSG.REQUEST_PLAYLIST_REMOVE]: handleRequestPlaylistRemove,
    [MSG.REQUEST_PLAYLIST_REORDER]: handleRequestPlaylistReorder,
    [MSG.REQUEST_PLAYLIST_SWITCH]: handleRequestPlaylistSwitch,
    [MSG.REQUEST_PLAYLIST_TRANSFER]: handleRequestPlaylistTransfer,
    [MSG.PLAYLIST_SLOTS]: handlePlaylistSlots,
  });

  // Playlists belong to one room session. A guest learns them from its host;
  // a standard host announces them, and a new session (another room code, a
  // different role, or leaving) starts with one playlist and drops the old
  // inactive playlists and their files. Standard rooms carry no room ID, so
  // the session code names the room.
  let playlistSlotsOwner: string | null = null;
  resetPlaylistSlots();
  const syncPlaylistSlotsOwner = (): void => {
    const room = getRoomContext();
    const sessionCode = getState('network.sessionCode');
    const owner =
      room.kind === 'standard' && sessionCode
        ? `${sessionCode}:${isCoordinator() ? 'host' : 'guest'}`
        : null;
    if (owner !== playlistSlotsOwner) {
      playlistSlotsOwner = owner;
      resetPlaylistSlots();
      if (room.kind !== 'pro') setState('playlist.slots', null);
    }
    publishPlaylistSlots();
  };
  bus.on('state:room.context', syncPlaylistSlotsOwner);
  // Every commit of the active playlist changes its summary, whichever path
  // made it (file adds, YouTube adds, removals, title refreshes). One summary
  // per task covers a batch of commits.
  let slotsPublishQueued = false;
  bus.on('state:playlist.items', () => {
    if (slotsPublishQueued) return;
    slotsPublishQueued = true;
    queueMicrotask(() => {
      slotsPublishQueued = false;
      publishPlaylistSlots();
    });
  });
  bus.on('playlist:inactive-items-added', publishPlaylistSlots);
  bus.on('state:network.sessionCode', syncPlaylistSlotsOwner);
  bus.on('state:network.hostConn', (conn) => {
    // A new host connection announces its own playlists, if it has any.
    if (conn && getRoomContext().kind === 'standard') setState('playlist.slots', null);
  });
  bus.on('network:peer-connected', (conn) => sendPlaylistSlots(conn));

  bus.on('state:playback.activity', (activity) => {
    if (activity === 'playing' && !getState('demo.active')) setState('player.hasPlayed', true);
  });

  // Handle track ended auto-advance (guarded against double-fire from overlapping timers)
  // Mechanism M7b in docs/design/playback-concurrency-invariants.md — a
  // module-local generation counter DELIBERATELY separate from the player
  // load epoch (it guards only the two ended-advance timers below; folding it
  // into the global counter would let unrelated epoch bumps cancel a
  // legitimate ended-advance).
  let _endedAdvanceToken = 0;
  const armEndedAdvance = (): void => {
    const token = ++_endedAdvanceToken;
    const repeatMode = getState('playlist.repeatMode') || 0;

    if (repeatMode === 2) {
      log.debug('Repeat One: Replaying current track...');
      waitForEndedAdvance(
        'ended-advance-retry',
        () => {
          if (token !== _endedAdvanceToken) return;
          // Reuse in-memory audio buffer — skip file re-transfer to guests.
          // Same optimized path as playNextTrack() repeat-one branch.
          const replayLoadEpoch = runAutomaticLoad(() => newLoadEpoch());
          const queueItemId = getCurrentQueueItemId();
          if (!queueItemId || !getQueueItemById(queueItemId)) return;
          startLocalFileAndBroadcastPlay({
            time: 0,
            queueItemId,
            shouldApply: () => token === _endedAdvanceToken && isCurrentLoadEpoch(replayLoadEpoch),
            context: 'repeat-one replay',
          });
          // SharedClock handles sync
        },
        300,
      );
    } else {
      log.debug('Auto-advancing to next track...');
      waitForEndedAdvance(
        'ended-advance-next',
        () => {
          if (token === _endedAdvanceToken) runAutomaticLoad(playNextTrack);
        },
        500,
      );
    }
    // Between two tracks the player keeps the ended one, at its start, as the
    // participants do. Only the end of the playlist empties it.
    if (hasTrackAfterEnd() && isSelectedFileReady()) setPlaybackFilePaused();
    else setPlaybackIdle();
    bus.emit('player:ended-advance-changed');
  };
  bus.on('player:ended', () => {
    const hostConn = getState('network.hostConn');
    if (hostConn) return; // Only Host handles
    if (getState('demo.active')) return;

    // Lifecycle: host-local TRACK_ENDED. Drives host's
    // parallel-observed lifecycle to IDLE. Guests learn via the subsequent
    // PAUSE broadcast, which drives their own transition.
    transition({ type: 'TRACK_ENDED' });
    armEndedAdvance();
  });
  // Repeat was switched in the gap: the start that waits is another one now.
  bus.on('state:playlist.repeatMode', () => {
    if (cancelEndedAdvance()) armEndedAdvance();
  });

  // Place new rows in the shuffle order before a later selection moves the
  // current track.
  bus.on('playlist:items-added', () => {
    if (getState('playlist.isShuffle')) reconcileShuffleOrderForCurrentPlaylist();
  });

  // Handle MediaSession navigation requests
  bus.on('playlist:prev-track', () => playPrevTrack());
  bus.on('playlist:next-track', (options) => playNextTrack(options));
  bus.on('playlist:pass-failed-previous', (callback, options) =>
    callback(playPreviousPastFailure(options)),
  );
  // A repeating queue went once around without anything that plays.
  bus.on('playlist:nothing-playable', () => {
    clearFailedTracks();
    handleEndOfPlaylist('nothing-playable', 'error.all_tracks_failed');
  });

  // File selection
  bus.on('app:files-selected', (files) => {
    return handleFilesSelected(files);
  });

  // The operator uplink emits only after the host has received and verified
  // the complete File. Re-run the shared media candidate filter, then append
  // directly without a second large-room confirmation dialog.
  bus.on('standard-room:operator-file-received', (file, acknowledge, conn, uploadId, slot) => {
    let outcome: true | false | 'queue-full' = false;
    try {
      const { accepted } = partitionAudioFileCandidates([file]);
      const targetSlot = slot ?? getActivePlaylistSlot();
      if (accepted.length !== 1) {
        outcome = false;
      } else if (!canAppendToPlaylistSlot(targetSlot)) {
        outcome = 'queue-full';
      } else {
        const actorName = queueActorNameForConnection(conn);
        outcome = actorName
          ? appendStandardHostFiles(accepted, 0, actorName, targetSlot, conn, uploadId)
          : false;
      }
    } finally {
      acknowledge(outcome);
    }
  });

  bus.on('standard-room:operator-files-added', (sourceConnection, count, firstTitle) => {
    const actorName = queueActorNameForConnection(sourceConnection);
    if (actorName) broadcastTracksAdded(actorName, count, firstTitle);
  });

  // Play specific track from playlist view click
  bus.on('playlist:play-track', (queueItemId, subIndex, options) => {
    if (getQueueItemById(queueItemId)) return playTrack(queueItemId, subIndex, options);
  });

  // Host: Remove track from playlist
  bus.on('playlist:remove-tracks', (queueItemIds) => {
    removeQueueItems(queueItemIds);
  });

  bus.on('playlist:reorder-track', (queueItemId, beforeQueueItemId, baseRevision) => {
    reorderQueueItem(queueItemId, beforeQueueItemId, baseRevision);
  });

  // Host: send queue authority during the ordered pre-playback bootstrap phase.
  // The connection layer treats the synchronous acknowledgement as part of the
  // standard-room join boundary: playback/file bootstraps are not published
  // until all three authority frames have been accepted for this exact link.
  bus.on('network:peer-bootstrap', (conn, send, acknowledge) => {
    if (!conn?.open) {
      acknowledge(false);
      return;
    }

    // Only Host bootstraps guests
    const hostConn = getState('network.hostConn');
    if (hostConn) {
      acknowledge(false);
      return;
    }

    try {
      const sendFrame =
        typeof send === 'function'
          ? send
          : (frame: AnyProtocolMsg) => {
              conn.send(frame);
              return true;
            };
      // Full authoritative queue snapshot must be first after WELCOME. Every
      // qid/media frame on the guest is gated until this exact connection's
      // baseline has been applied.
      if (!sendFrame({ type: MSG.PLAYLIST_UPDATE, ...createPlaylistSnapshot(), bootstrap: true })) {
        acknowledge(false);
        return;
      }

      const repeatMode = getState('playlist.repeatMode') || 0;
      if (!sendFrame({ type: MSG.REPEAT_MODE, value: repeatMode, _bootstrap: true })) {
        acknowledge(false);
        return;
      }

      const isShuffle = getState('playlist.isShuffle');
      if (!sendFrame({ type: MSG.SHUFFLE_MODE, value: isShuffle, _bootstrap: true })) {
        acknowledge(false);
        return;
      }

      log.debug('[Playlist] Bootstrap: sent playlist state to new peer');
      acknowledge(true);
    } catch (error) {
      log.warn('[Playlist] Bootstrap send failed:', error);
      acknowledge(false);
    }
  });

  // Guest: apply exactly one ordered authority frame inside the join gate. The
  // caller advances only after this synchronous acknowledgement proves the
  // state mutation (including the queue/media authority reset) completed.
  bus.on('network:peer-bootstrap-apply', (frame, conn, acknowledge) => {
    let applied = false;
    try {
      if (!frame || typeof frame !== 'object' || Array.isArray(frame)) {
        acknowledge(false);
        return;
      }
      const data = frame as Record<string, unknown>;
      if (data.type === MSG.PLAYLIST_UPDATE && data.bootstrap === true) {
        if (hasQueueAuthority(conn)) {
          acknowledge(false);
          return;
        }
        handlePlaylistUpdate(data, conn);
        applied = hasQueueAuthority(conn);
      } else if (
        data.type === MSG.REPEAT_MODE &&
        data._bootstrap === true &&
        (data.value === 0 || data.value === 1 || data.value === 2)
      ) {
        handleRepeatMode(data, conn);
        applied = getState('playlist.repeatMode') === data.value;
      } else if (
        data.type === MSG.SHUFFLE_MODE &&
        data._bootstrap === true &&
        typeof data.value === 'boolean'
      ) {
        handleShuffleMode(data, conn);
        applied = getState('playlist.isShuffle') === data.value;
      }
    } catch (error) {
      log.warn('[Playlist] Bootstrap apply failed:', error);
    }
    acknowledge(applied);
  });

  log.info('[Playlist] Initialized');
}
