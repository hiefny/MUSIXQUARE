/**
 * MUSIXQUARE — File Loading & Decoding
 *
 * Manages: loadAndBroadcastFile (host), loadPreloadedTrack (guest),
 * finalizeGuestFile, clearPreviousTrackState.
 */

import { log } from '../core/log.ts';
import { getFileDisplayName } from './track-display.ts';
import { t } from '../i18n/index.ts';
import { bus } from '../core/events.ts';
import { batchSetState, getState, setState } from '../core/state.ts';
import { CHUNK_SIZE, MSG, TRANSFER_STATE } from '../core/constants.ts';
import { clearManagedTimer, setManagedTimer, delay } from '../core/timers.ts';
import { initAudio } from '../audio/engine.ts';
import {
  getPlaybackModeActivity,
  isExternalOwner,
  isPlaybackNonIdleFile,
  setPlaybackIdle,
  setPlaybackTransferState,
  setPlaybackTrackMeta,
} from './ownership.ts';
import { setEngineMode } from './video.ts';
import {
  cleanupStoredFile,
  discardResidentStoredFileAdmission,
  postCommand,
  promoteStoredFileAdmission,
  retainStoredFileAdmission,
} from '../storage/storage.ts';
import { broadcastFileDebounced } from '../storage/transfer.ts';
import { isFileHeldByEveryPeer } from '../storage/transfer-send.ts';
import { shareRemoteFileIfNeeded } from '../share/remote-share.ts';
import type {
  AnyProtocolMsg,
  DataConnection,
  FileMeta,
  QueueItemId,
  ResidentFile,
  TrackMeta,
} from '../types/index.ts';
import { schedulePreload } from '../storage/preload.ts';
import { endPreloadReceiveLoader } from '../storage/preload-watchdog.ts';
import { releaseUnreadableProRoomPlaylistFile } from '../pro-room/media-hooks.ts';
import { safeSend } from '../network/peer.ts';
import { beginFileRequest, sendFileRequest } from '../network/file-request-authority.ts';
import { registerHandlers } from '../network/protocol.ts';
import { sendRecoveryRequest } from '../storage/recovery.ts';
import { isSystemAudioCaptureActive } from '../audio/system-audio-policy.ts';
import { findQueueItemIndex, getCurrentQueueItemId, getQueueItemById } from './queue-model.ts';

import {
  getCurrentAudioBuffer,
  setCurrentAudioBuffer,
  getCurrentLoadEpoch,
  isCurrentLoadEpoch,
  getActiveLoadSessionId,
  getTrackKeyFromItem,
  incrementLoadSessionId,
  isTrackRetried,
  markTrackFormatRefused,
  forgetTrackFailure,
  markTrackFailed,
  getPendingPlayTime,
  setPendingPlayTime,
  setPendingRecoveryTarget,
  getPendingPlayTimeSetAt,
  getPendingPlayTimeMonotonicSetAt,
  setPlayPreloadedInProgress,
  getLastClearedQueueItemId,
  setLastClearedQueueItemId,
  liveAudioBufferPcmBytes,
  trackDecodedAudioBufferForAdmission,
} from './_state.ts';

import { isFilePipelineBusyForPlay, play, stopAllMedia, stopPlayerNode } from './transport.ts';
import { GUEST_START_SYNC_PING_DELAY_MS, resolveFilePlayTiming } from './file-play-timing.ts';

import { getAudioContext, ensureRunning } from '../audio/context.ts';
import { showToast, showLoader } from '../ui/toast.ts';
import { transition } from './lifecycle.ts';
import { hasRoomCapability } from '../rooms/authority.ts';
import {
  announceLargeTrackPlayback,
  maybeAnnounceLargeLocalTrackWarning,
} from './large-local-track-warning.ts';
import { shouldUseLargeFileEngine } from './large-file-policy.ts';
import {
  initFailedTrackRetry,
  markDeviceTrackUnavailable,
  markFailedAndAdvance,
} from './device-track-failure.ts';
import { isLargeAudioFormatError } from './large-audio/format-error.ts';
import { isAudioDecoderStartupError, loadAudioDecoderModule } from './large-audio/startup-error.ts';
import { isLazyFeatureLoadError } from '../core/lazy-feature-failure.ts';
import {
  releaseFilePlaybackResource,
  retainFilePlaybackResource,
  type FilePlaybackResource,
} from './file-playback-resource.ts';
import {
  assertBlobCanDecodeToAudioBuffer,
  assertDecodedAudioBufferWithinBudget,
  encodedReceiveReservationIdForBlob,
  isAudioDecodeAdmissionError,
  reserveDecodeMemoryWithinBudget,
  resolveDecodeMemoryBudget,
  waitForInFlightMemoryReservationChange,
} from './decode-admission.ts';

// ─── Decode Accounting & Ownership ─────────────────────────────────
// decodeAudioData has no cancellation API. Racing it against a timer only
// abandons the Promise while native decoder work and its allocation continue,
// which is especially harmful on iOS. Playback therefore awaits the
// native decoder without an arbitrary deadline and checks caller ownership at
// every cancellable boundary. Memory reservations are accounting only under the
// production unbounded policy; they do not pre-reject normal files.

// How long a decode runs before the user hears that the audio is being
// prepared. A track that is ready sooner just plays.
const PREPARING_NOTICE_DELAY_MS = 500;
/** Once shown, the notice stays this long, so it never just flashes. */
const PREPARING_NOTICE_MIN_MS = 700;
const PREPARING_LOADER_ID = 'preparing-notice';

class DecodeSupersededError extends Error {
  constructor(readonly label: string) {
    super(`Decode superseded: ${label}`);
    this.name = 'DecodeSupersededError';
  }
}

function isDecodeSupersededError(error: unknown): error is DecodeSupersededError {
  return error instanceof DecodeSupersededError;
}

interface DecodeAdmissionLease {
  readonly audioBuffer: FilePlaybackResource;
  release(): void;
}

async function waitForMemoryReservationChangeWhileCurrent(
  isCurrent: () => boolean,
  excludeEncodedReceiveReservationId?: number,
): Promise<boolean> {
  if (!isCurrent()) return false;
  const abort = new AbortController();
  const ownerPoll = globalThis.setInterval(() => {
    if (!isCurrent()) abort.abort();
  }, 100);
  try {
    return await waitForInFlightMemoryReservationChange(abort.signal, {
      excludeEncodedReceiveReservationId,
    });
  } finally {
    globalThis.clearInterval(ownerPoll);
  }
}

async function decodeBlobToAudioBuffer(
  blob: Blob,
  label: string,
  fileName: string,
  queueItemId: QueueItemId | null,
  isCurrent: () => boolean,
): Promise<DecodeAdmissionLease> {
  if (!isCurrent()) throw new DecodeSupersededError(label);

  const budget = resolveDecodeMemoryBudget();
  const sourceEncodedReceiveReservationId = encodedReceiveReservationIdForBlob(blob);
  // Only the iOS tier counts WeakRef survivors. Other tiers still release the
  // app-owned current buffer before entry, while avoiding nondeterministic GC
  // accounting on browsers that do not exhibit the long-session WebKit issue.
  let retainedPcmBytes = budget.tier === 'ios' ? liveAudioBufferPcmBytes() : 0;
  let admission: Awaited<ReturnType<typeof assertBlobCanDecodeToAudioBuffer>>;
  let reservation: ReturnType<typeof reserveDecodeMemoryWithinBudget>;
  for (;;) {
    try {
      if (budget.tier === 'ios') retainedPcmBytes = liveAudioBufferPcmBytes();
      admission = await assertBlobCanDecodeToAudioBuffer(blob, {
        budget,
        fileName,
        retainedPcmBytes,
        outputSampleRate: getAudioContext().sampleRate,
      });

      if (!isCurrent()) throw new DecodeSupersededError(label);
      if (shouldUseLargeFileEngine(admission, blob.size)) {
        const { openLargeAudioTrack } = await loadAudioDecoderModule(
          () => import('./large-audio/index.ts'),
        );
        if (!isCurrent()) throw new DecodeSupersededError(label);
        const audioBuffer = await openLargeAudioTrack(blob, { isCurrent });
        retainFilePlaybackResource(audioBuffer);
        let released = false;
        const release = (): void => {
          if (released) return;
          released = true;
          releaseFilePlaybackResource(audioBuffer);
        };
        const prepareAbort = new AbortController();
        const ownerPoll = globalThis.setInterval(() => {
          if (!isCurrent()) prepareAbort.abort();
        }, 100);
        try {
          if (!isCurrent()) throw new DecodeSupersededError(label);
          await audioBuffer.prepare(0, prepareAbort.signal);
          if (!isCurrent()) throw new DecodeSupersededError(label);
          try {
            announceLargeTrackPlayback(queueItemId ?? blob);
          } catch (warningError) {
            log.warn('[LargeFile] Could not announce playback mode', warningError);
          }
          return { audioBuffer, release };
        } catch (error) {
          release();
          if (!isCurrent()) throw new DecodeSupersededError(label);
          throw error;
        } finally {
          globalThis.clearInterval(ownerPoll);
        }
      }
      try {
        if (
          queueItemId &&
          (!admission.hasReliableMetadata || admission.probedChannelCount === null)
        ) {
          // Metadata/header support is best-effort. Preserve the established
          // encoded-size warning if the partial estimate was inconclusive.
          maybeAnnounceLargeLocalTrackWarning(queueItemId, blob.size);
        }
      } catch (warningError) {
        // Advisory UI must never turn a playable file into a decode failure.
        log.warn('[LargeLocalTrackWarning] Could not announce file size warning', warningError);
      }
      // Reserve synchronously after the async accounting boundary so ownership
      // and diagnostics cannot omit overlapping native decodes. Production
      // policy does not use this ledger as a finite admission ceiling.
      reservation = reserveDecodeMemoryWithinBudget(admission.ownDecodeFootprintBytes, {
        budget: admission.budget,
        fileName,
        retainedPcmBytes: budget.tier === 'ios' ? liveAudioBufferPcmBytes() : retainedPcmBytes,
        excludeEncodedReceiveReservationId: admission.sourceEncodedReceiveReservationId,
      });
      break;
    } catch (error) {
      if (isAudioDecodeAdmissionError(error) && error.reason === 'working-set') {
        if (!isCurrent()) throw new DecodeSupersededError(label);
        const changed = await waitForMemoryReservationChangeWhileCurrent(
          isCurrent,
          sourceEncodedReceiveReservationId,
        );
        if (changed) {
          // The file fits by itself but an older uncancellable decode or remote
          // transport still owns RAM. Retry only after the live ledger changes.
          continue;
        }
        if (!isCurrent()) throw new DecodeSupersededError(label);
      }
      throw error;
    }
  }
  try {
    const arrayBuffer = await blob.arrayBuffer();
    if (!isCurrent()) throw new DecodeSupersededError(label);

    // Intentionally no timeout: the browser cannot cancel decodeAudioData, so
    // a timeout would create an invisible native decode that can overlap
    // retries. The reservation remains until this native Promise settles even
    // when a newer load supersedes the caller.
    const audioBuffer = await getAudioContext().decodeAudioData(arrayBuffer);
    // WebKit may retain native PCM even when ownership changed. Track it before
    // the ownership check; publication later deduplicates the same object.
    trackDecodedAudioBufferForAdmission(audioBuffer);
    if (!isCurrent()) throw new DecodeSupersededError(label);

    const actualFootprint = assertDecodedAudioBufferWithinBudget(audioBuffer, blob.size, {
      budget: admission.budget,
      fileName,
      retainedPcmBytes:
        budget.tier === 'ios' ? liveAudioBufferPcmBytes(audioBuffer) : retainedPcmBytes,
      // Replace this lease's estimate with the browser-reported footprint;
      // every other live decode lease is read from the global ledger once.
      excludeDecodeReservationId: reservation.id,
      excludeEncodedReceiveReservationId: admission.sourceEncodedReceiveReservationId,
    });
    reservation.update(actualFootprint);
    return { audioBuffer, release: reservation.release };
  } catch (error) {
    reservation.release();
    throw error;
  }
}

// Preload-activation owner handle (M4 in the playback concurrency design).
// A superseded activation must not clear the flag owned by its successor, so
// finish compares handle identity rather than epoch equality. The epoch keeps
// each owner attributable to its logical run and detects callers that skipped
// entry-point allocation. stopAllMedia may also clear the flag; finish remains
// idempotent after that teardown.
interface PreloadActivation {
  /** The load epoch (M1) that owned the pipeline when this activation began. */
  readonly epoch: number;
  readonly queueItemId: QueueItemId;
  readonly sessionId: number;
  readonly blob: Blob;
}

let _activePreloadActivation: PreloadActivation | null = null;

function beginPreloadActivation(
  epoch: number,
  queueItemId: QueueItemId,
  sessionId: number,
  blob: Blob,
): PreloadActivation {
  if (_activePreloadActivation && _activePreloadActivation.epoch === epoch) {
    log.warn(
      '[Preload] Two activations share one load epoch. A caller skipped its entry-point epoch allocation',
    );
  }
  const owner: PreloadActivation = { epoch, queueItemId, sessionId, blob };
  _activePreloadActivation = owner;
  setPlayPreloadedInProgress(true);
  return owner;
}

function isCurrentPreloadActivation(owner: PreloadActivation): boolean {
  return _activePreloadActivation === owner;
}

function finishPreloadActivation(owner: PreloadActivation): void {
  if (!isCurrentPreloadActivation(owner)) return;
  _activePreloadActivation = null;
  setPlayPreloadedInProgress(false);
}

/** Takes away the notice that outlasts its decode; null when none does. */
let endHeldNotice: (() => void) | null = null;

/**
 * Leave a notice that has only just come up for the rest of its shortest time.
 * The track is ready and plays meanwhile. Another decode, another track or a
 * failure ends the notice at once.
 */
function holdPreparingNotice(ms: number, ended: AbortController, headerText?: string): void {
  // A holder of its own: the load clears the shared one when it ends (RO-47).
  if (headerText !== undefined) showLoader(true, headerText, PREPARING_LOADER_ID);
  const end = (): void => {
    if (ended.signal.aborted) return;
    endHeldNotice = null;
    stopWatching();
    ended.abort();
    showLoader(false, undefined, PREPARING_LOADER_ID);
  };
  const stopWatching = bus.on('state:playlist.currentQueueItemId', end);
  endHeldNotice = end;
  delay(ms).then(end, end);
}

/**
 * Decode the current track. Both paths that do, loadAndBroadcastFile and
 * loadPreloadedTrack, tell the user the same plain way: one "preparing audio"
 * toast, only when the decode takes a while, and gone once it ends, or a moment
 * later when it had only just come up. `onSlow` shows its text in the header
 * as well and returns it.
 */
async function decodeWithPreparingNotice(
  blob: Blob,
  label: string,
  fileName: string,
  queueItemId: QueueItemId,
  isCurrent: () => boolean,
  onSlow?: () => string,
): Promise<DecodeAdmissionLease> {
  endHeldNotice?.();
  const ended = new AbortController();
  let shownUntil = 0;
  let headerText: string | undefined;
  const noticeTimer = globalThis.setTimeout(() => {
    if (!isCurrent()) return;
    shownUntil = performance.now() + PREPARING_NOTICE_MIN_MS;
    headerText = onSlow?.();
    showToast(t('toast.hprecision_sync'), {
      signal: ended.signal,
      skipOverScreensaver: true,
      yields: true,
    });
  }, PREPARING_NOTICE_DELAY_MS);
  try {
    const decoded = await decodeBlobToAudioBuffer(blob, label, fileName, queueItemId, isCurrent);
    const leftMs = isCurrent() ? shownUntil - performance.now() : 0;
    if (leftMs > 0) holdPreparingNotice(leftMs, ended, headerText);
    else ended.abort();
    return decoded;
  } catch (error) {
    ended.abort();
    throw error;
  } finally {
    globalThis.clearTimeout(noticeTimer);
  }
}

/** The row whose missing decoder file a PRO participant already reported. */
let _reportedMissingDecoderFor: QueueItemId | null = null;

/**
 * Report a load that failed before the file was read. Play loads the row again
 * on the host. PRO participants also retry on their own, so they hear about one
 * row once; a guest gives the row up (retireGuestStartupFailure).
 */
function reportLoadStartupFailure(queueItemId: QueueItemId, error: unknown): void {
  if (!isLazyFeatureLoadError(error)) {
    showToast(t('error.audio_engine_prepare'));
    return;
  }
  if (getState('room.context').kind === 'pro') {
    if (_reportedMissingDecoderFor === queueItemId) return;
    _reportedMissingDecoderFor = queueItemId;
  }
  bus.emit('app:lazy-feature-load-failed', 'large-audio', error);
}

// ─── Load And Publish File (Local Authority) ───────────────────────

export async function loadAndBroadcastFile(
  file: File,
  queueItemId: QueueItemId,
  sessionId: number,
  loadEpoch?: number,
  prepareMsg?: AnyProtocolMsg,
): Promise<boolean> {
  const myLoadId = incrementLoadSessionId();
  const myEpoch = loadEpoch ?? getCurrentLoadEpoch();
  const isCurrentOwner = (): boolean =>
    myLoadId === getActiveLoadSessionId() &&
    getCurrentQueueItemId() === queueItemId &&
    getQueueItemById(queueItemId)?.file === file &&
    (loadEpoch === undefined || isCurrentLoadEpoch(myEpoch)) &&
    !isExternalOwner();

  if (!Number.isSafeInteger(sessionId) || sessionId <= 0 || !isCurrentOwner()) return false;

  // A PRO resume or seek prepares the file this device already plays. That is
  // no new track, so the header names it only once the decode takes a while.
  const loaded = getState('files.current');
  const isResidentAgain = loaded?.queueItemId === queueItemId && loaded.blob === file;
  const showPreparingLoader = (): string => {
    const text = t('toast.preparing', { name: getFileDisplayName(file.name) });
    showLoader(true, text);
    return text;
  };
  if (!isResidentAgain) showPreparingLoader();
  // playTrack's own stop has left the position it holds, or 0.
  stopAllMedia({ silent: true, heldPositionSeconds: getState('player.pausedAt') });
  if (!isCurrentOwner()) return false;

  // Lifecycle: host has the file locally (no download phase). Transition
  // straight into DECODING so the subsequent transition(DECODE_SUCCESS)
  // after decode completes lands cleanly on READY rather than being
  // rejected from IDLE/PLAYING. The `preload-match` variant captures
  // "blob is ready, promote to decoding" which matches host semantics.
  transition({
    type: 'FILE_PREPARE',
    variant: 'preload-match',
    queueItemId,
    name: file.name,
  });

  let decoding = false;
  try {
    // Ask for output here, while a press that chose this track still counts as
    // its gesture. Output that cannot run now (a call, another app's sound) says
    // nothing about the file: decode it anyway and let play() own the recovery.
    try {
      if (!isSystemAudioCaptureActive()) {
        // Don't let audio initialization block the whole activation if it hangs (e.g. autoplay blocked)
        await Promise.race([initAudio(), delay(2000)]);
      }
      if (isCurrentOwner() && getAudioContext().state !== 'running') await ensureRunning();
    } catch (error) {
      if (getAudioContext().state === 'running') throw error;
      log.warn('[Load] Audio output is held. Decoding without it.', error);
    }
    if (!isCurrentOwner()) return false;

    log.debug('[BufferMode] Decoding audio for high-precision sync...');
    // The previous track is already stopped. Drop the app-owned PCM reference
    // before admission so the next decode does not guarantee a two-buffer peak.
    if (getCurrentAudioBuffer()) setCurrentAudioBuffer(null);
    decoding = true;
    const decoded = await decodeWithPreparingNotice(
      file,
      'host-load',
      file.name,
      queueItemId,
      isCurrentOwner,
      isResidentAgain ? showPreparingLoader : undefined,
    );
    decoding = false;
    const audioBuffer = decoded.audioBuffer;
    try {
      // Re-verify after async decode. The native decode reservation remains
      // live until this result is either published or discarded.
      if (!isCurrentOwner()) {
        if (myLoadId === getActiveLoadSessionId()) {
          log.warn('[Load] Queue owner or load epoch changed after decode. Aborting stale load.');
          showLoader(false);
        }
        return false;
      }

      // Publishing transfers accounting from the in-flight reservation to the
      // current-buffer state; release immediately afterward in finally.
      setCurrentAudioBuffer(audioBuffer);
      forgetTrackFailure(getTrackKeyFromItem(getQueueItemById(queueItemId)));
    } finally {
      decoded.release();
    }
    log.debug(`[BufferMode] Loaded ${audioBuffer.duration.toFixed(2)}s into RAM.`);

    // Lifecycle: host-side decode completed → READY.
    // Host is also a guest-of-itself for this machine; transition() is a
    // no-op in non-audio modes (guards inside the helper).
    transition({ type: 'DECODE_SUCCESS' });

    // Emit duration immediately from decoded buffer (primary source)
    if (audioBuffer.duration && Number.isFinite(audioBuffer.duration)) {
      bus.emit('ui:duration-update', audioBuffer.duration);
    }

    const indexHint = findQueueItemIndex(queueItemId);
    if (indexHint < 0 || !isCurrentOwner()) return false;
    // Atomic publish: meta first, then blob — both in the same synchronous
    // tick so any subscriber (e.g. recovery.ts findMatchingBlob) always
    // sees them in sync. Order is meta→blob so a reader that checks blob
    // first and then meta can never observe "blob set, meta still stale".
    const mime = file.type || 'application/octet-stream';
    const total = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const meta: FileMeta = {
      name: file.name,
      type: mime,
      queueItemId,
      indexHint,
      size: file.size,
      mime,
      sessionId,
      total,
    };
    const resident: ResidentFile = { ...meta, blob: file };
    batchSetState({ 'transfer.meta': meta, 'files.current': resident });

    // Enable play button
    const hostConn = getState('network.hostConn');
    bus.emit('ui:play-btn-state', !hostConn || hasRoomCapability('playback.control'));

    // Publish bytes only after decode succeeds. Repeat the exact-session
    // PREPARE for peers that joined or resolved their route during preparation;
    // guests retain any receive/decode work they already own for this session.
    const connectedPeers = getState('network.connectedPeers') || [];
    if (connectedPeers.length > 0) {
      if (!isFileHeldByEveryPeer(queueItemId, sessionId)) {
        showToast(t('transfer.file_sending'), { givesWay: true });
      }
      broadcastFileDebounced(file, queueItemId, sessionId, prepareMsg);
      // Queue files are user media regardless of filename. Bundled demo audio
      // has its own DEMO_* protocol and never enters this queue pipeline.
      shareRemoteFileIfNeeded(file, sessionId, undefined, { queueItemId }).catch((error) => {
        log.warn('[Load] Remote Share publication failed outside its transfer boundary', error);
      });
    }

    if (!hostConn) {
      schedulePreload();
    }
    return true;
  } catch (err: unknown) {
    if (isDecodeSupersededError(err)) {
      log.debug(`[Load] ${err.message}`);
      return false;
    }
    log.error(err);

    // Failure side effects target shared state for the current track. A stale
    // load must not clear, fail, or auto-advance its successor.
    if (!isCurrentOwner()) {
      log.debug('[Load] Decode failed for a superseded load. Skipping failure side effects.');
      return false;
    }
    endHeldNotice?.();

    // Clear corrupt/stale blob so recovery doesn't re-serve it to guests
    const currentResident = getState('files.current');
    if (currentResident?.queueItemId === queueItemId && currentResident.blob === file) {
      setState('files.current', null);
    }

    // The uploader plays its own file from disk. When that file is gone, the
    // track is fine: playTrack() continues with the room's copy.
    if (
      decoding &&
      getState('room.context').kind === 'pro' &&
      (await releaseUnreadableProRoomPlaylistFile(queueItemId, file))
    ) {
      return false;
    }
    if (!isCurrentOwner()) return false;

    const memoryLimited = isAudioDecodeAdmissionError(err);
    if (memoryLimited) log.warn('[Decode] RAM admission rejected the file', err);
    // Admission and native decoder failures share the FAILED lifecycle; the
    // recovery policy below still distinguishes host from guest ownership.
    transition({ type: 'DECODE_ERROR' });

    // Only decoder/admission failures say something about the file. Graph init
    // and decoder module/worker startup must remain retryable: the row stays
    // selected, and Play or the next PRO checkpoint loads it again.
    if (!decoding || isAudioDecoderStartupError(err)) {
      reportLoadStartupFailure(queueItemId, err);
      return false;
    }
    noteRefusedFormat(queueItemId, err);
    showDecodeFailure(err);

    // PRO's legacy media projection has no hostConn even on an ordinary member.
    const hostConn = getState('network.hostConn');
    if (getState('room.context').kind === 'pro') {
      markDeviceTrackUnavailable(queueItemId);
    } else if (!hostConn) {
      markFailedAndAdvance(queueItemId, stopAllMedia);
    }
    return false;
  } finally {
    if (myLoadId === getActiveLoadSessionId()) {
      showLoader(false);
      setState('player.pausedAt', 0);
    }

    // Only the current load owns the play-button state.
    if (isCurrentOwner()) {
      const hostConn = getState('network.hostConn');
      bus.emit('ui:play-btn-state', !hostConn || hasRoomCapability('playback.control'));
    }
  }
}

// ─── Local-Authority Auto-Advance on Decode Failure ────────────────
//
// Standard-room guests and all PRO participants keep decoder failures
// device-local. Only standard/local playback authority walks to the next
// playable track via preloaded → shuffle → sequential priority. If no playable
// track remains, that local player returns to IDLE rather than leaving the UI stuck.
//
// Caller must already own local playback authority.
export async function loadDemoFile(file: File, meta: TrackMeta, loadEpoch?: number): Promise<void> {
  const myLoadId = incrementLoadSessionId();
  const myEpoch = loadEpoch ?? getCurrentLoadEpoch();
  const isCurrentOwner = (): boolean =>
    myLoadId === getActiveLoadSessionId() &&
    (loadEpoch === undefined || isCurrentLoadEpoch(myEpoch)) &&
    !isExternalOwner();

  showLoader(true, t('transfer.demo_loading_short'));
  stopAllMedia({ silent: true });
  setPlaybackTrackMeta(meta);

  transition({
    type: 'FILE_PREPARE',
    variant: 'preload-match',
    queueItemId: null,
    name: file.name,
  });

  try {
    // Decoding needs a context, not running output. A locked context must leave
    // the valid demo bytes available for PLAY's trusted-gesture recovery.
    if (!isSystemAudioCaptureActive() && getAudioContext().state === 'running') {
      await Promise.race([initAudio(), delay(2000)]);
    }
    if (!isCurrentOwner()) return;

    if (getCurrentAudioBuffer()) setCurrentAudioBuffer(null);
    const decoded = await decodeBlobToAudioBuffer(
      file,
      'demo-load',
      file.name,
      null,
      isCurrentOwner,
    );
    const audioBuffer = decoded.audioBuffer;
    try {
      if (loadEpoch !== undefined && !isCurrentLoadEpoch(myEpoch)) {
        if (myLoadId === getActiveLoadSessionId()) showLoader(false);
        return;
      }

      if (isExternalOwner()) {
        log.debug('[Demo] Aborted - external playback mode took ownership after decode');
        return;
      }

      if (myLoadId !== getActiveLoadSessionId()) return;

      setCurrentAudioBuffer(audioBuffer);
    } finally {
      decoded.release();
    }
    transition({ type: 'DECODE_SUCCESS' });
    if (audioBuffer.duration && Number.isFinite(audioBuffer.duration)) {
      bus.emit('ui:duration-update', audioBuffer.duration);
    }

    // Demo tracks are addressed by demo.currentTrackIndex, never by a fake
    // queue occurrence. They therefore do not publish a ResidentFile owner.
    batchSetState({ 'transfer.meta': null, 'files.current': null });
    setPlaybackTrackMeta(meta);
    bus.emit('ui:play-btn-state', true);
  } catch (err: unknown) {
    if (isDecodeSupersededError(err)) {
      log.debug(`[Demo] ${err.message}`);
      return;
    }
    log.error('[Demo] Load failed', err);
    // Same supersession guard as loadAndBroadcastFile's catch: a superseded
    // demo load's failure must not null the successor's published blob or
    // knock the successor's FSM to FAILED. Rethrow either way — the caller's
    // catch owns demo-level recovery.
    if (
      (loadEpoch !== undefined && !isCurrentLoadEpoch(myEpoch)) ||
      myLoadId !== getActiveLoadSessionId()
    ) {
      throw err;
    }
    setState('files.current', null);
    transition({ type: 'DECODE_ERROR' });
    throw err;
  } finally {
    if (myLoadId === getActiveLoadSessionId()) {
      showLoader(false);
      setState('player.pausedAt', 0);
    }
  }
}

function recordGuestDecodeFailure(queueItemId: QueueItemId): number {
  // Descriptor-only remote delivery can bypass FILE_PREPARE/START. Keep
  // retries tied to the occurrence even after failed preload cleanup has
  // cleared transfer.meta, and never charge its failures to the next track.
  const previousCount =
    getState('player.decodeFailureQueueItemId') === queueItemId
      ? getState('player.decodeFailureCount')
      : 0;
  // The later try of a failed row is one try, without a second transfer.
  const isLastTry = isTrackRetried(getTrackKeyFromItem(getQueueItemById(queueItemId)));
  const failureCount = Math.max(previousCount + 1, isLastTry ? 2 : 0);
  batchSetState({
    'player.decodeFailureQueueItemId': queueItemId,
    'player.decodeFailureCount': failureCount,
  });
  return failureCount;
}

/** The browser and the admission word their failures for developers, in English. */
function showDecodeFailure(error: unknown): void {
  showToast(
    t(isLargeAudioFormatError(error) ? 'error.long_file_format' : 'error.track_unplayable'),
  );
}

/**
 * A format that the engine for long files does not open stays closed. New bytes
 * or a later visit would only fetch the whole file again for the same answer.
 */
function noteRefusedFormat(queueItemId: QueueItemId, error: unknown): boolean {
  if (!isLargeAudioFormatError(error)) return false;
  markTrackFormatRefused(getTrackKeyFromItem(getQueueItemById(queueItemId)));
  return true;
}

/**
 * New bytes cannot bring back a missing app file. A decoder that did not start
 * gets the same single fresh transfer as a rejected file.
 */
function gaveUpGuestStartup(error: unknown, failureCount: number): boolean {
  return failureCount >= 2 || isLazyFeatureLoadError(error);
}

/**
 * The received bytes are gone, and every later PLAY of the row would fetch them
 * again for the same answer. Suppress the row like a rejected file until the
 * room moves on from it, but do not blame the file in the chat or to the host.
 */
function retireGuestStartupFailure(queueItemId: QueueItemId, error: unknown): void {
  markTrackFailed(getTrackKeyFromItem(getQueueItemById(queueItemId)));
  setPendingPlayTime(undefined);
  setPendingRecoveryTarget(null);
  reportLoadStartupFailure(queueItemId, error);
}

// Guest decoders can reject a track the host can play. That is a device-local
// capability failure, not room-wide skip authority: reports inform the host and
// operators, while the affected device waits for the next track. Only a decode
// failure on the authoritative host itself advances the room.
const _reportedDecodeFailures = new Map<QueueItemId, Set<string>>();

function getConnectedDecodeReporter(peerId: string) {
  return getState('network.connectedPeers').find(
    (peer) => peer.id === peerId && peer.status === 'connected',
  );
}

function rememberDecodeFailureReport(peerId: string, queueItemId: QueueItemId): Set<string> {
  let reports = _reportedDecodeFailures.get(queueItemId);
  if (!reports) {
    reports = new Set<string>();
    _reportedDecodeFailures.set(queueItemId, reports);
  }
  reports.add(peerId);
  return reports;
}

function notifyOperatorsOfDeviceDecodeFailure(): void {
  const text = t('toast.remote_decode_device_wait');
  showToast(text);
  for (const peer of getState('network.connectedPeers')) {
    if (peer.status !== 'connected' || !peer.isOp) continue;
    safeSend(peer.conn, {
      type: MSG.OPERATOR_TOAST,
      i18nKey: 'toast.remote_decode_device_wait',
    });
  }
}

function handleGuestDecodeFailed(data: Record<string, unknown>, conn: DataConnection): void {
  if (getState('network.hostConn')) return;

  const peerId = conn?.peer;
  if (!peerId) return;
  const peer = getConnectedDecodeReporter(peerId);
  if (!peer) return;

  const queueItemId = data.queueItemId;
  if (
    typeof queueItemId !== 'string' ||
    queueItemId !== getCurrentQueueItemId() ||
    !getQueueItemById(queueItemId)
  ) {
    log.debug('[Decode] Ignored stale GUEST_DECODE_FAILED queue occurrence');
    return;
  }

  const existingReports = _reportedDecodeFailures.get(queueItemId);
  if (existingReports?.has(peerId)) {
    log.debug(`[Decode] Duplicate decode-failed from ${peerId} for ${queueItemId}`);
    return;
  }
  const reports = rememberDecodeFailureReport(peerId, queueItemId);
  log.warn(
    `[Decode] ${peer.isOp ? 'Operator' : 'Guest'} ${peerId} cannot decode ${queueItemId}; room playback continues`,
  );
  if (reports.size === 1) notifyOperatorsOfDeviceDecodeFailure();
}

export function initDecodeHandlers(): void {
  registerHandlers({
    [MSG.GUEST_DECODE_FAILED]: handleGuestDecodeFailed,
  });

  bus.on('state:playlist.currentQueueItemId', () => {
    _reportedDecodeFailures.clear();
  });
  initFailedTrackRetry();
}

// ─── Load Preloaded Track ───────────────────────────────────────────

/** Keep an explicit retry attached to the exact still-pending encoded owner. */
export function getPreloadActivationResident(
  queueItemId: QueueItemId,
): Readonly<ResidentFile> | null {
  const ready = getState('preload.ready');
  if (ready?.queueItemId === queueItemId) return ready;
  const current = getState('files.current');
  const active = _activePreloadActivation;
  return current?.queueItemId === queueItemId &&
    active?.queueItemId === queueItemId &&
    current.sessionId === active.sessionId &&
    current.blob === active.blob
    ? current
    : null;
}

function exactPreloadIdentity(
  ready: Readonly<ResidentFile>,
  targetQueueItemId: QueueItemId,
  isAwaitedHandoff = false,
): boolean {
  if (
    ready.queueItemId !== targetQueueItemId ||
    !Number.isSafeInteger(ready.sessionId) ||
    ready.sessionId <= 0
  ) {
    return false;
  }
  if (!isAwaitedHandoff) {
    if (getState('preload.ready') !== ready) return false;
    if (getState('preload.nextQueueItemId') !== targetQueueItemId) return false;
  }

  const activeTarget = getState('preload.activeTarget');
  if (
    activeTarget &&
    (activeTarget.queueItemId === targetQueueItemId
      ? activeTarget.sessionId !== ready.sessionId
      : !isAwaitedHandoff)
  ) {
    return false;
  }

  return matchesPreloadQueueItem(ready, targetQueueItemId);
}

function matchesPreloadQueueItem(
  ready: Readonly<ResidentFile>,
  targetQueueItemId: QueueItemId,
): boolean {
  const playlistItem = getQueueItemById(targetQueueItemId);
  if (!playlistItem) return false;
  if (playlistItem.file && playlistItem.file !== ready.blob) return false;
  if (playlistItem.name && playlistItem.name !== ready.name) return false;
  return true;
}

function rejectMismatchedPreload(
  ready: Readonly<ResidentFile>,
  targetQueueItemId: QueueItemId,
): void {
  log.warn(
    `[Preload] Cached blob identity does not match queue item ${targetQueueItemId}; requesting fresh bytes`,
  );

  if (getState('preload.ready') === ready) {
    setState('preload.ready', null);
    const activeTarget = getState('preload.activeTarget');
    if (
      activeTarget?.queueItemId === ready.queueItemId &&
      activeTarget.sessionId === ready.sessionId
    ) {
      setState('preload.activeTarget', null);
    }
    if (getState('preload.nextQueueItemId') === ready.queueItemId) {
      setState('preload.nextQueueItemId', null);
    }
    discardResidentStoredFileAdmission(ready.blob);
  }

  const hostConn = getState('network.hostConn');
  const item = getQueueItemById(targetQueueItemId);
  const indexHint = findQueueItemIndex(targetQueueItemId);
  if (!hostConn?.open || !item || indexHint < 0) return;

  setPendingRecoveryTarget({
    queueItemId: targetQueueItemId,
    indexHint,
    name: item.name,
  });
  const owner = beginFileRequest(hostConn, targetQueueItemId);
  sendFileRequest(owner, {
    type: MSG.REQUEST_CURRENT_FILE,
    name: item.name,
    reason: 'preload_identity_mismatch',
  });
}

function requestFreshQueueItem(queueItemId: QueueItemId, reason: string): void {
  const hostConn = getState('network.hostConn');
  const item = getQueueItemById(queueItemId);
  const indexHint = findQueueItemIndex(queueItemId);
  if (!hostConn?.open || !item || indexHint < 0) return;
  setPendingRecoveryTarget({ queueItemId, indexHint, name: item.name });
  const owner = beginFileRequest(hostConn, queueItemId);
  sendFileRequest(owner, {
    type: MSG.REQUEST_CURRENT_FILE,
    name: item.name,
    reason,
  });
}

/**
 * Activate the preloaded blob (decode → swap into the live buffer).
 *
 * Returns `true` only when the activation fully succeeded (buffer swapped,
 * lifecycle at READY). Every abort/supersede/failure path returns `false` so
 * callers that follow up with play()+broadcast can avoid announcing audio the
 * host did not load. This mirrors loadAndBroadcastFile's boolean contract.
 */
export async function loadPreloadedTrack(
  queueItemId: QueueItemId,
  loadEpoch?: number,
  awaitedResident?: Readonly<ResidentFile>,
): Promise<boolean> {
  // An older exact awaited receive can finish behind a future preload. Its
  // synchronous internal handoff must not replace that speculative cache.
  const ready = awaitedResident ?? getPreloadActivationResident(queueItemId);
  const myEpoch = loadEpoch ?? getCurrentLoadEpoch();

  if (!ready || ready.queueItemId !== queueItemId) {
    log.warn('[Preload] No matching preloaded resident found');
    if (getCurrentQueueItemId() === queueItemId) {
      requestFreshQueueItem(queueItemId, 'preload_resident_missing');
    }
    return false;
  }
  if (getCurrentQueueItemId() !== queueItemId || !getQueueItemById(queueItemId)) {
    return false;
  }
  const alreadyPromoted = getState('files.current') === ready;
  if (
    !(alreadyPromoted
      ? matchesPreloadQueueItem(ready, queueItemId)
      : exactPreloadIdentity(ready, queueItemId, !!awaitedResident))
  ) {
    rejectMismatchedPreload(ready, queueItemId);
    return false;
  }

  const localBlob = ready.blob;
  let promotedResident: ResidentFile | null = null;
  const ownsPublishedTarget = (): boolean => {
    const resident = getState('files.current');
    const activeTarget = getState('preload.activeTarget');
    return (
      resident?.queueItemId === queueItemId &&
      resident.sessionId === ready.sessionId &&
      resident.blob === localBlob &&
      getCurrentQueueItemId() === queueItemId &&
      matchesPreloadQueueItem(ready, queueItemId) &&
      (activeTarget?.queueItemId !== queueItemId || activeTarget.sessionId === ready.sessionId) &&
      (loadEpoch === undefined || isCurrentLoadEpoch(myEpoch)) &&
      !isExternalOwner()
    );
  };
  const activationOwner = beginPreloadActivation(myEpoch, queueItemId, ready.sessionId, localBlob);
  let published = false;
  let decoding = false;
  const ownsTarget = (): boolean =>
    isCurrentPreloadActivation(activationOwner) &&
    activationOwner.queueItemId === queueItemId &&
    activationOwner.sessionId === ready.sessionId &&
    (promotedResident
      ? ownsPublishedTarget()
      : getCurrentQueueItemId() === queueItemId &&
        !!getQueueItemById(queueItemId) &&
        (loadEpoch === undefined || isCurrentLoadEpoch(myEpoch)) &&
        exactPreloadIdentity(ready, queueItemId, !!awaitedResident) &&
        !isExternalOwner());

  try {
    if (getCurrentAudioBuffer()) setCurrentAudioBuffer(null);

    const priorResident = getState('files.current');
    if (priorResident && priorResident.blob !== localBlob) {
      if (getState('files.current') === priorResident) setState('files.current', null);
      discardResidentStoredFileAdmission(priorResident.blob);
    }

    const indexHint = findQueueItemIndex(queueItemId);
    const item = getQueueItemById(queueItemId);
    if (indexHint < 0 || !item) return false;

    if (
      priorResident &&
      (priorResident.queueItemId !== queueItemId || priorResident.sessionId !== ready.sessionId)
    ) {
      cleanupStoredFile(
        priorResident.queueItemId,
        priorResident.name,
        false,
        priorResident.sessionId,
      );
    }

    const isAdmissionBoundPreload = encodedReceiveReservationIdForBlob(localBlob) !== undefined;
    const promoted =
      alreadyPromoted ||
      promoteStoredFileAdmission(queueItemId, ready.name, ready.sessionId, localBlob);
    if (isAdmissionBoundPreload && !promoted) {
      throw new Error('PRELOAD_RESIDENT_PROMOTION_FAILED');
    }

    const mime = ready.mime || localBlob.type || 'application/octet-stream';
    const size = ready.size || localBlob.size;
    const activeTarget = getState('preload.activeTarget');
    const total =
      activeTarget?.queueItemId === queueItemId &&
      Number.isSafeInteger(activeTarget.total) &&
      Number(activeTarget.total) > 0
        ? Number(activeTarget.total)
        : Math.max(1, Math.ceil(size / CHUNK_SIZE));
    const resident: ResidentFile = {
      queueItemId,
      indexHint,
      name: ready.name,
      sessionId: ready.sessionId,
      blob: localBlob,
      mime,
      size,
      ...(ready.objectId ? { objectId: ready.objectId } : {}),
    };
    const meta: FileMeta = {
      queueItemId,
      indexHint,
      name: ready.name,
      sessionId: ready.sessionId,
      type: mime,
      mime,
      size,
      total,
      ...(ready.objectId ? { objectId: ready.objectId } : {}),
    };

    // Promotion is one state publication: consumers never observe the blob
    // under preload and current ownership simultaneously.
    batchSetState({
      'files.current': resident,
      'transfer.meta': meta,
      ...(!alreadyPromoted && !awaitedResident
        ? {
            'preload.ready': null,
            'preload.activeTarget': null,
            'preload.nextQueueItemId': null,
            'preload.isPreloading': false,
          }
        : {}),
    });
    promotedResident = resident;

    // The selected encoded file owns current storage before any native await.
    // A faster host may already send the next preload while this device decodes.
    // Decoding does not require audible output. A suspended iPhone context
    // may need a gesture to resume; treating that as a decode failure throws
    // away good downloaded bytes and can blacklist the file. Warm the graph
    // only while running, then let play() own output recovery after decode.
    if (!isSystemAudioCaptureActive() && getAudioContext().state === 'running') {
      await Promise.race([initAudio(), delay(2000)]);
    }

    if (!ownsTarget()) {
      finishPreloadActivation(activationOwner);
      if (isExternalOwner()) {
        setPendingPlayTime(undefined);
        showLoader(false);
      }
      return false;
    }

    log.debug('[Preload] Decoding audio for Buffer Mode...');

    decoding = true;
    const decoded = await decodeWithPreparingNotice(
      localBlob,
      'preload',
      ready.name,
      queueItemId,
      ownsTarget,
    );
    decoding = false;
    const audioBuffer = decoded.audioBuffer;
    try {
      if (!ownsTarget()) {
        log.debug('[Preload] Queue/session/epoch owner changed during decode');
        return false;
      }
      setCurrentAudioBuffer(audioBuffer);
      forgetTrackFailure(getTrackKeyFromItem(getQueueItemById(queueItemId)));
      setPlaybackTrackMeta(getQueueItemById(queueItemId)!);
      published = true;
    } finally {
      decoded.release();
    }

    finishPreloadActivation(activationOwner);
    transition({ type: 'DECODE_SUCCESS' });
    setEngineMode('buffer');

    if (Number.isFinite(audioBuffer.duration)) {
      bus.emit('ui:duration-update', audioBuffer.duration);
    }

    setPlaybackTransferState(TRANSFER_STATE.READY);
    clearManagedTimer('prepareWatchdog');
    clearManagedTimer('chunkWatchdog');
    clearManagedTimer('preloadRecoveryWatchdog');
    if (!getState('preload.activeTarget')) endPreloadReceiveLoader();

    const hostConn = getState('network.hostConn');
    // Like the other loaders: Play may be unavailable from before this track,
    // for example after a demo that ended with nothing loaded.
    if (ownsPublishedTarget()) {
      bus.emit('ui:play-btn-state', !hostConn || hasRoomCapability('playback.control'));
    }
    if (hostConn?.open) {
      setManagedTimer(
        'playback-preload-auto-sync',
        () => {
          if (!ownsPublishedTarget()) return;
          log.debug('[Guest] Post-preload auto-sync');
          // This is a new file on the same live room clock. Keep its low-RTT
          // samples while the host may already be transferring the successor.
          bus.emit('sync:force-resync', { preserveClock: true });
        },
        500,
      );
    }

    const pendingTime = getPendingPlayTime();
    if (hostConn && pendingTime !== undefined && ownsPublishedTarget()) {
      const timing = resolveFilePlayTiming(
        pendingTime,
        getPendingPlayTimeSetAt(),
        getPendingPlayTimeMonotonicSetAt(),
      );
      log.info(`[Preload] Activating playback at ${timing.offset.toFixed(1)}s`);
      let recoveredStartFinalized = false;
      const finalizeRecoveredStart = (): void => {
        if (
          recoveredStartFinalized ||
          !ownsPublishedTarget() ||
          getState('playback.activity') !== 'playing'
        ) {
          return;
        }
        recoveredStartFinalized = true;
        setPendingPlayTime(undefined);
        bus.emit('sync:arm-initial');
        setManagedTimer(
          'playback-preload-host-sync',
          () => {
            if (ownsPublishedTarget()) {
              bus.emit('sync:request-immediate-ping');
            }
          },
          GUEST_START_SYNC_PING_DELAY_MS,
        );
      };
      const started = await play(
        timing.offset,
        timing.scheduleDelay,
        timing.scheduleDeadlineMs,
        ownsPublishedTarget,
        {
          timing: 'catch-up',
          // A Standard guest starts the PLAY that waited for this preload with
          // its screen off, on a clock that kept running (RO-01, App 9.0.851).
          hiddenStart: 'continuous-clock',
          onRecoveredStarted: finalizeRecoveredStart,
        },
      );
      if (started) finalizeRecoveredStart();
    } else if (ownsPublishedTarget()) {
      bus.emit('sync:request-immediate-ping');
    }

    if (ownsPublishedTarget()) showLoader(false);
    return true;
  } catch (error: unknown) {
    if (published) {
      log.warn('[Preload] Post-publication side effect failed; resident remains active', error);
      if (ownsPublishedTarget()) showLoader(false);
      return true;
    }
    if (!isCurrentPreloadActivation(activationOwner)) {
      log.debug('[Preload] Stale activation failed after supersession; ignoring', error);
      return false;
    }
    endHeldNotice?.();
    if (!ownsTarget()) {
      finishPreloadActivation(activationOwner);
      if (isExternalOwner()) {
        setPendingPlayTime(undefined);
        showLoader(false);
      }
      return false;
    }
    if (isDecodeSupersededError(error)) {
      log.debug(`[Preload] ${error.message}`);
      finishPreloadActivation(activationOwner);
      return false;
    }

    finishPreloadActivation(activationOwner);
    setPendingPlayTime(undefined);
    log.error('[Preload] Activation failed:', error);
    showLoader(false);
    transition({ type: 'DECODE_ERROR' });

    if (getState('preload.ready') === ready) {
      batchSetState({
        'preload.ready': null,
        'preload.activeTarget': null,
        'preload.nextQueueItemId': null,
        'preload.isPreloading': false,
      });
      discardResidentStoredFileAdmission(localBlob);
    }
    clearManagedTimer('preloadRecoveryWatchdog');
    if (!getState('preload.activeTarget')) endPreloadReceiveLoader();

    const hostConn = getState('network.hostConn');
    const startupFailure = !decoding || isAudioDecoderStartupError(error);
    const formatRefused = noteRefusedFormat(queueItemId, error);
    if (getState('room.context').kind === 'pro') {
      if (startupFailure) reportLoadStartupFailure(queueItemId, error);
      else markDeviceTrackUnavailable(queueItemId);
      return false;
    }
    if (!hostConn && startupFailure) {
      reportLoadStartupFailure(queueItemId, error);
      return false;
    }
    if (!hostConn) {
      showDecodeFailure(error);
      markFailedAndAdvance(queueItemId, stopAllMedia);
      return false;
    }

    const memoryLimited = isAudioDecodeAdmissionError(error);
    if (memoryLimited || formatRefused) {
      markDeviceTrackUnavailable(queueItemId);
      return false;
    }

    const failureCount = recordGuestDecodeFailure(queueItemId);
    if (isAudioDecoderStartupError(error) && gaveUpGuestStartup(error, failureCount)) {
      retireGuestStartupFailure(queueItemId, error);
      return false;
    }
    if (failureCount >= 2) {
      log.warn('[Preload] Activation failed twice for the same queue item');
      markDeviceTrackUnavailable(queueItemId);
      return false;
    }

    showToast(t('transfer.preload_fail'));
    requestFreshQueueItem(queueItemId, 'preload_activation_failed');
    return false;
  } finally {
    finishPreloadActivation(activationOwner);
    if (!published && promotedResident && getState('files.current') === promotedResident) {
      batchSetState({ 'files.current': null, 'transfer.meta': null });
      discardResidentStoredFileAdmission(localBlob);
    }
  }
}

// ─── Clear Previous Track State ─────────────────────────────────────

// ─── Clear Previous Track State ────────────────────────────────────

export function clearPreviousTrackState(reason = ''): void {
  log.debug(`[State Clear] Clearing previous track state. Reason: ${reason}`);

  const currentResident = getState('files.current');
  const transferMeta = getState('transfer.meta');
  const ownedQueueItemId =
    currentResident?.queueItemId ?? transferMeta?.queueItemId ?? getCurrentQueueItemId();
  if (
    reason === 'redundant-sync' &&
    ownedQueueItemId &&
    getLastClearedQueueItemId() === ownedQueueItemId
  ) {
    log.debug(`[State Clear] Skipping redundant clear for: ${ownedQueueItemId}`);
    return;
  }
  setLastClearedQueueItemId(ownedQueueItemId);

  clearManagedTimer('chunkWatchdog');
  clearManagedTimer('prepareWatchdog');
  if (reason === 'redundant-sync') return;

  batchSetState({
    'transfer.receivedCount': 0,
    'transfer.meta': null,
    'files.current': null,
  });

  if (getCurrentAudioBuffer()) {
    log.debug('[State Clear] Clearing currentAudioBuffer');
    setCurrentAudioBuffer(null);
  }
  stopPlayerNode();

  if (reason !== 'new-session-start') {
    setPendingPlayTime(undefined);
  }

  const playback = getPlaybackModeActivity();
  if (isPlaybackNonIdleFile(playback) && !isFilePipelineBusyForPlay()) {
    setPlaybackIdle();
  }

  setState('preload.ackSent', new Map());

  if (currentResident) {
    const ready = getState('preload.ready');
    const residentIsAlsoPreload =
      ready?.blob === currentResident.blob &&
      ready.queueItemId === currentResident.queueItemId &&
      ready.sessionId === currentResident.sessionId;
    if (!residentIsAlsoPreload) {
      postCommand({
        command: 'STORAGE_RESET',
        queueItemId: currentResident.queueItemId,
        sessionId: currentResident.sessionId,
        isPreload: false,
      });
      cleanupStoredFile(
        currentResident.queueItemId,
        currentResident.name,
        false,
        currentResident.sessionId,
      );
    }
  }
}

// ─── Finalize Guest File (after download) ───────────────────────────

// ─── Finalize Guest File (after download) ─────────────────────────

export async function finalizeGuestFile(
  file: File | Blob,
  queueItemId: QueueItemId,
  sessionId: number,
): Promise<void> {
  const itemAtEntry = getQueueItemById(queueItemId);
  const metaAtEntry = getState('transfer.meta');
  if (
    !itemAtEntry ||
    getCurrentQueueItemId() !== queueItemId ||
    !Number.isSafeInteger(sessionId) ||
    sessionId <= 0 ||
    metaAtEntry?.queueItemId !== queueItemId ||
    metaAtEntry.sessionId !== sessionId
  ) {
    log.debug('[Guest] Ignored finalize for stale queue/session owner');
    return;
  }

  if (isExternalOwner()) {
    log.debug('[Guest] finalizeGuestFile aborted - external playback mode active');
    setPlaybackTransferState(TRANSFER_STATE.IDLE);
    postCommand({ command: 'STORAGE_RESET', queueItemId, sessionId, isPreload: false });
    showLoader(false);
    return;
  }

  log.debug('[Guest] Finalizing with Buffer Mode...');
  const myLoadId = incrementLoadSessionId();
  const myTransferSid = sessionId;
  const isAdmissionBoundFile = encodedReceiveReservationIdForBlob(file) !== undefined;
  const detachedPreviousBuffer = getCurrentAudioBuffer();
  retainFilePlaybackResource(detachedPreviousBuffer);
  const detachedPreviousResident = getState('files.current');
  const ownsTarget = (): boolean => {
    const liveMeta = getState('transfer.meta');
    return (
      getActiveLoadSessionId() === myLoadId &&
      getState('transfer.localSessionId') === myTransferSid &&
      getCurrentQueueItemId() === queueItemId &&
      !!getQueueItemById(queueItemId) &&
      liveMeta?.queueItemId === queueItemId &&
      liveMeta.sessionId === myTransferSid &&
      !isExternalOwner()
    );
  };

  showLoader(true, t('toast.hprecision_sync'));

  try {
    // Keep a valid incoming file when output still needs a user gesture.
    // play() handles resume failures against the decoded buffer, without
    // retrying its download or consuming the codec-failure allowance.
    if (getAudioContext().state === 'running') await initAudio();

    if (!ownsTarget()) {
      log.debug('[Guest] Stale finalize before decode');
      return;
    }

    if (detachedPreviousBuffer) setCurrentAudioBuffer(null);
    const liveMeta = getState('transfer.meta');
    const fileName =
      (typeof File !== 'undefined' && file instanceof File ? file.name : '') ||
      liveMeta?.name ||
      itemAtEntry.name;

    const decoded = await decodeBlobToAudioBuffer(
      file,
      'guest-finalize',
      fileName,
      queueItemId,
      ownsTarget,
    );
    const audioBuffer = decoded.audioBuffer;
    try {
      if (!ownsTarget()) {
        log.debug('[Guest] Stale finalize after decode');
        return;
      }

      const indexHint = findQueueItemIndex(queueItemId);
      const item = getQueueItemById(queueItemId);
      const meta = getState('transfer.meta');
      if (
        indexHint < 0 ||
        !item ||
        meta?.queueItemId !== queueItemId ||
        meta.sessionId !== myTransferSid
      ) {
        return;
      }

      const retained = retainStoredFileAdmission(queueItemId, fileName, false, myTransferSid, file);
      if (isAdmissionBoundFile && !retained) {
        throw new Error('CURRENT_RESIDENT_ADMISSION_FAILED');
      }
      if (!retained) {
        log.warn(
          `[Guest] Finalized file has no matching resident admission: ${queueItemId} (SID ${myTransferSid})`,
        );
      }

      const mime = meta.mime || file.type || 'application/octet-stream';
      const size = file.size;
      const metaTotal = Number(meta.total);
      const publishedMeta: FileMeta = {
        ...meta,
        queueItemId,
        indexHint,
        name: fileName,
        sessionId: myTransferSid,
        type: meta.type || mime,
        mime,
        size,
        total:
          Number.isSafeInteger(metaTotal) && metaTotal > 0
            ? metaTotal
            : Math.max(1, Math.ceil(size / CHUNK_SIZE)),
      };
      const resident: ResidentFile = {
        queueItemId,
        indexHint,
        name: fileName,
        sessionId: myTransferSid,
        blob: file,
        mime,
        size,
        ...(meta.objectId ? { objectId: meta.objectId } : {}),
      };
      batchSetState({ 'transfer.meta': publishedMeta, 'files.current': resident });
      setCurrentAudioBuffer(audioBuffer);
      setPlaybackTrackMeta(item);
    } finally {
      decoded.release();
    }

    transition({ type: 'DECODE_SUCCESS' });
    setEngineMode('buffer');

    if (Number.isFinite(audioBuffer.duration)) {
      bus.emit('ui:duration-update', audioBuffer.duration);
    }
    setPlaybackTransferState(TRANSFER_STATE.READY);
    clearManagedTimer('prepareWatchdog');
    clearManagedTimer('chunkWatchdog');

    const hostConn = getState('network.hostConn');
    const pendingTime = getPendingPlayTime();
    if (hostConn && pendingTime !== undefined && ownsTarget()) {
      const timing = resolveFilePlayTiming(
        pendingTime,
        getPendingPlayTimeSetAt(),
        getPendingPlayTimeMonotonicSetAt(),
      );
      log.debug(`[Guest] Pending play at ${timing.offset.toFixed(1)}s`);
      let recoveredStartFinalized = false;
      const finalizeRecoveredStart = (): void => {
        if (
          recoveredStartFinalized ||
          !ownsTarget() ||
          getState('playback.activity') !== 'playing'
        ) {
          return;
        }
        recoveredStartFinalized = true;
        setPendingPlayTime(undefined);
        bus.emit('sync:arm-initial');
        setManagedTimer(
          'playback-finalize-host-sync',
          () => {
            if (ownsTarget()) {
              bus.emit('sync:request-immediate-ping');
            }
          },
          GUEST_START_SYNC_PING_DELAY_MS,
        );
      };
      const started = await play(
        timing.offset,
        timing.scheduleDelay,
        timing.scheduleDeadlineMs,
        ownsTarget,
        {
          timing: 'catch-up',
          // A Standard guest starts the PLAY that waited for this file with its
          // screen off, on a clock that kept running (RO-01, App 9.0.851).
          hiddenStart: 'continuous-clock',
          onRecoveredStarted: finalizeRecoveredStart,
        },
      );
      if (started) finalizeRecoveredStart();
    }

    if (ownsTarget()) {
      bus.emit('ui:play-btn-state', !hostConn || hasRoomCapability('playback.control'));
    }
  } catch (error: unknown) {
    if (!ownsTarget()) {
      log.debug('[Guest] Decode failed for a superseded queue/session owner');
      return;
    }
    if (isDecodeSupersededError(error)) {
      log.debug(`[Guest] ${error.message}`);
      return;
    }

    log.error('[Guest] Decoding failed', error);
    const memoryLimited = isAudioDecodeAdmissionError(error);
    transition({ type: 'DECODE_ERROR' });
    setPlaybackTransferState(TRANSFER_STATE.IDLE);
    setState('transfer.receivedCount', 0);

    const failureCount = recordGuestDecodeFailure(queueItemId);
    if (isAudioDecoderStartupError(error) && gaveUpGuestStartup(error, failureCount)) {
      postCommand({ command: 'STORAGE_RESET', isPreload: false });
      retireGuestStartupFailure(queueItemId, error);
      return;
    }

    if (noteRefusedFormat(queueItemId, error) || memoryLimited || failureCount >= 2) {
      // The Blob and its encoded-byte admission are no longer useful on this
      // device. Release them before waiting for the next room track so a large
      // incompatible file does not prolong the same memory pressure.
      postCommand({ command: 'STORAGE_RESET', isPreload: false });
      markDeviceTrackUnavailable(queueItemId);
      return;
    }

    showToast(t('error.audio_decode_fail'));
    const indexHint = findQueueItemIndex(queueItemId);
    const item = getQueueItemById(queueItemId);
    if (indexHint >= 0 && item) {
      setPendingRecoveryTarget({ queueItemId, indexHint, name: item.name });
    }
    sendRecoveryRequest(0);
  } finally {
    if (
      detachedPreviousBuffer &&
      !getCurrentAudioBuffer() &&
      detachedPreviousResident?.queueItemId === queueItemId &&
      detachedPreviousResident.sessionId === myTransferSid &&
      ownsTarget()
    ) {
      setCurrentAudioBuffer(detachedPreviousBuffer);
    }
    releaseFilePlaybackResource(detachedPreviousBuffer);
    // Native decode cannot be cancelled. A replacement PREPARE/START may
    // already own the default loader before it starts another finalizer (M2),
    // so fence cleanup by the exact queue/transfer owner as well. ownsTarget
    // intentionally ignores load-epoch bumps: they do not cancel this pipeline.
    if (ownsTarget()) showLoader(false);
  }
}
