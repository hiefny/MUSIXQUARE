/**
 * Remote file sharing over temporary private object storage.
 *
 * This is intentionally a side path: LAN P2P transfer remains the primary
 * path, while remote/unknown guests receive a negotiated R2 descriptor.
 *
 * Foreground playback and speculative next-track delivery use separate lanes.
 * When the speculative object becomes current, its exact queue/session owner
 * is promoted in place so the already-running download never restarts.
 */

import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { batchSetState, getState, setState } from '../core/state.ts';
import { MSG, PLAYBACK_STATE, REMOTE_SHARE_MAX_BYTES } from '../core/constants.ts';
import { abortableDelay } from '../core/request-lifetime.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import { stripRecognizedAudioFileExtension } from '../media/audio-file.ts';
import { broadcastSystemMessage, sendSystemMessage } from '../chat/protocol.ts';
import { registerHandlers } from '../network/protocol.ts';
import { readUploadedOriginal } from '../network/operator-file-uplink-port.ts';
import { safeSend, sendToHost } from '../network/peer.ts';
import { getGuestFilePauseTime } from '../player/guest-file-pause.ts';
import { transition } from '../player/lifecycle.ts';
import { createFileTrackMeta, isExternalOwner, setPlaybackTrackMeta } from '../player/ownership.ts';
import {
  currentAudioBufferPcmBytes,
  getCurrentAudioBuffer,
  getPendingPlayTime,
  getPendingPlayTimeSetAt,
  getPendingPlayTimeMonotonicSetAt,
  getTrackKeyFromItem,
  isTrackFailed,
  liveAudioBufferPcmBytes,
  setPendingPlayTime,
  setPendingRecoveryTarget,
} from '../player/_state.ts';
import {
  isAudioDecodeAdmissionError,
  reserveRemoteTransportMemoryWithinBudget,
  resolveDecodeMemoryBudget,
  waitForInFlightMemoryReservationChange,
  type RemoteTransportMemoryReservation,
} from '../player/decode-admission.ts';
import {
  adoptExternalStoredFileAdmission,
  rebindResidentStoredFileAdmission,
} from '../storage/storage.ts';
import { showDialog } from '../ui/dialog.ts';
import { showLoader, showToast, updateLoader } from '../ui/toast.ts';
import { uploadRemoteFile } from './remote-upload.ts';
import { downloadRemoteFile } from './remote-download.ts';
import { isRemoteShareConfigured } from './r2-client.ts';
import { getRemoteShareServerNow } from './server-clock.ts';
import { isCapabilityChallengeCancelled } from '../core/capability.ts';
import type {
  AnyProtocolMsg,
  DataConnection,
  QueueItemId,
  RemoteFileSharePayload,
  ResidentFile,
} from '../types/index.ts';
import {
  findQueueItemIndex,
  getQueueItemById,
  selectQueueItemById,
} from '../player/queue-model.ts';
import { getInactivePlaylistItems } from '../player/playlist-slots.ts';
import { isPeerConnectionCurrent } from '../storage/chunk-pump.ts';
import {
  forgetHeldFile,
  isFileHeldByPeer,
  reportUnreadableFile,
} from '../storage/transfer-send.ts';
import { completeFileRequest } from '../network/file-request-authority.ts';
import {
  getR2FileTargets,
  hasR2Descriptor,
  isR2DeliveryRefused,
  markLateLocalPeerForR2,
  recordGuestFileDelivery,
  releaseFileDeliveryPeer,
  resetFileDeliveryPolicies,
  setR2DeliveryRefused,
  setR2DescriptorSent,
  shouldConnectionUseR2,
} from './file-delivery-policy.ts';
import {
  endLocalDirectFallback,
  filePrepareFrame,
  keepInLocalDirectLine,
  REMOTE_WAIT_RENEW_MS,
  startLocalDirectFallback,
} from './local-direct-fallback.ts';

const REMOTE_WAIT_TIMER = 'remote-share-wait-timeout';
const REMOTE_WAIT_MS = 5 * 60_000 + 15_000;
const UPLOAD_RETRY_DELAYS_MS = [2_000, 5_000, 15_000] as const;
const TRANSIENT_UPLOAD_ERROR_RE =
  /^REMOTE_SHARE_(?:PROTOCOL_UNAVAILABLE|UPLOAD_(?:NETWORK|STALLED)|(?:SESSION|COMPLETE)_(?:NETWORK|TIMEOUT|HTTP_5(?!00)\d\d)|DIRECT_UPLOAD_HTTP_(?:412|5\d\d)|UPLOAD_ASSERTION_(?:UNAVAILABLE|TIMEOUT|SOCKET_CLOSED|SOCKET_REPLACED))$/u;
/** Other faults of the connection or the server. No upload is repeated after these. */
const OTHER_UPLOAD_NETWORK_ERROR_RE =
  /^REMOTE_SHARE_(?:SESSION_CONFLICT|UPLOAD_ASSERTION_DESTROYED)$/u;
const DOWNLOAD_NETWORK_ERROR_RE = /^REMOTE_SHARE_DOWNLOAD_(?:NETWORK|STALLED|HTTP_5\d\d)$/u;
const DOWNLOAD_RETRY_DELAYS_MS = [1_000, 3_000, 8_000] as const;
const REMOTE_UPLOAD_LOADER = 'remote-share-upload';
// Treat a descriptor as expired if it would expire within this window —
// avoids handing out a 30-second-window URL to a guest who'd race the TTL.
const EXPIRY_SAFETY_MARGIN_MS = 30_000;
const REMOTE_DESCRIPTOR_EXPIRY_TIMER = 'remote-share-descriptor-expiry';
const MAX_RETAINED_REMOTE_DESCRIPTORS = 256;

/** One switch for disabling speculative R2 traffic without changing playback. */
const REMOTE_FILE_PRELOAD_ENABLED = true;

interface UploadEntry {
  /** Ends the pause before the next try: the room now waits for this file. */
  retryNow?: () => void;
  key: string;
  file: File;
  sessionId: number;
  queueItemId: QueueItemId;
  promise: Promise<RemoteFileSharePayload>;
  abort: AbortController;
  preload: boolean;
  progress: number;
  foregroundUiOwner: ForegroundUploadUiOwner | null;
  failureNotifiedTargets: Set<DataConnection>;
  /** Guests that wait for this upload, and when they last heard of it. */
  waitingTargets: Set<DataConnection>;
  announcedAt: number;
  /** Guests that gave up after an earlier refusal and have not heard of this upload yet. */
  refusedTargets: Set<DataConnection>;
}

interface ForegroundUploadUiOwner {
  key: string;
  file: File;
  sessionId: number;
  queueItemId: QueueItemId;
}

interface DownloadEntry {
  objectId: string;
  /** Latest playback context for this object. The bytes may stay the same while
   * queueItemId/sessionId advances, so completion publishes through this descriptor. */
  descriptor: RemoteFileSharePayload;
  abort: AbortController;
  intent: 'foreground' | 'preload';
  progress: number;
  downloadStarted: boolean;
}

// Upload tracking stays keyed by playback request. Navigating to another
// track does not cancel an upload by itself: completion-time gates suppress
// stale broadcasts, while the finished descriptor warms the cache and the shared
// promise remains available to recovery callers. It ends when the selected track
// needs the uplink for its own upload (once per file, see _uploadsEndedForUplink),
// when its queue occurrence is removed, when every remote target is lost, or when
// the host leaves the room.
const _activeUploads = new Map<string, UploadEntry>();
// Files whose upload was ended for the selected track and has not finished since.
// Their next upload is left to finish: when an upload takes longer than a track
// plays, ending it at every track change would never let a file reach the guests.
let _uploadsEndedForUplink = new WeakSet<File>();
// A foreground upload can outlive its track (see above). The singleton upload UI cannot share that
// lifetime: the most recent foreground request owns it by exact token
// identity, and callbacks from older requests become UI-silent.
let _foregroundUploadUiOwner: ForegroundUploadUiOwner | null = null;
// Completed descriptors are keyed by browser File object identity. Metadata
// such as name/size/lastModified is not content identity and may collide.
const _descriptorCache = new Map<string, RemoteFileSharePayload>();
// Guests whose last refusal was no passing fault, such as a full room quota.
const _finallyRefusedConns = new WeakSet<DataConnection>();
let _fileIds = new WeakMap<File, number>();
let _nextFileId = 1;

/** @internal Payload-free retention snapshot for lifecycle regression tests. */
export function getRemoteUploadRetentionForTests(): {
  activeUploads: number;
  cachedDescriptors: number;
} {
  return { activeUploads: _activeUploads.size, cachedDescriptors: _descriptorCache.size };
}

// Only one active (foreground) download at a time. A newer one supersedes
// the in-flight one via abort.
let _activeDownload: DownloadEntry | null = null;
// One independent speculative next-track download. Promotion transfers this
// exact entry to _activeDownload; its XHR/File-materialization promise continues untouched.
let _activePreloadDownload: DownloadEntry | null = null;
// A current-track GET has strict priority, but the host sends a preload
// descriptor only once. Keep the newest validated hint and start it as soon as
// the foreground reservation is released instead of silently dropping it.
let _deferredPreloadDescriptor: RemoteFileSharePayload | null = null;
// Deferred work is resumed from a microtask so foreground completion can hand
// its resident to the decoder before the next preload claims preload.ready.
let _remotePreloadDrainQueued = false;

/** @internal Focused ownership seam for remote-preload race tests. */
export function getRemotePreloadOwnershipForTests(): {
  foregroundQueueItemId: QueueItemId | null;
  preloadQueueItemId: QueueItemId | null;
  deferredQueueItemId: QueueItemId | null;
} {
  return {
    foregroundQueueItemId: _activeDownload?.descriptor.queueItemId ?? null,
    preloadQueueItemId: _activePreloadDownload?.descriptor.queueItemId ?? null,
    deferredQueueItemId: _deferredPreloadDescriptor?.queueItemId ?? null,
  };
}

// Last adopted playback context. This survives download completion so late
// control responses cannot rewind the active queue occurrence or trigger another fetch.
// It resets at every session boundary because sessionId ordering is per host.
let _lastAdoptedRemoteContext: {
  objectId: string;
  queueItemId: QueueItemId;
  sessionId: number;
} | null = null;
let _observedHostConn: DataConnection | null = null;

function transferOwnerSupersedesDescriptor(
  queueItemId: QueueItemId | null,
  sessionId: number,
  descriptor: RemoteFileSharePayload,
): boolean {
  return (
    sessionId > descriptor.sessionId ||
    (sessionId === descriptor.sessionId &&
      queueItemId !== null &&
      queueItemId !== descriptor.queueItemId)
  );
}

function adoptRemoteContext(descriptor: RemoteFileSharePayload): void {
  _lastAdoptedRemoteContext = {
    objectId: descriptor.objectId,
    queueItemId: descriptor.queueItemId,
    sessionId: descriptor.sessionId,
  };
}
let _lastUploadFailureMessageAt = 0;
let _lastStorageQuotaMessageAt = 0;
/** Host: who was told that the current track is over the size limit. */
let _oversizedNotice: {
  sessionId: number;
  queueItemId: QueueItemId;
  told: Set<DataConnection>;
} | null = null;
/** Host: the retry dialog for the current track. A declined one stays here, so it is not shown again. */
let _uploadRetryOffer: {
  file: File;
  sessionId: number;
  queueItemId: QueueItemId;
  abort: AbortController;
  declined: boolean;
} | null = null;
/** Guest: the file its host can never share, until the host selects it again. */
let _refusedRemoteFile: { queueItemId: QueueItemId; sessionId: number } | null = null;

function rawRemoteShareError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function clearStaleRemotePlayback(reason: string, queueItemId: QueueItemId): void {
  // The time on the screen is this track's from here on: its start, or where
  // the host has paused it. A PLAY to come keeps its own position below.
  const positionSeconds = getGuestFilePauseTime(queueItemId) ?? 0;
  const pendingTime = getPendingPlayTime();
  const pendingSetAt = getPendingPlayTimeSetAt();
  const pendingMonotonicSetAt = getPendingPlayTimeMonotonicSetAt();
  bus.emit('storage:clear-previous-track', reason);
  if (pendingTime !== undefined)
    setPendingPlayTime(pendingTime, pendingSetAt, pendingMonotonicSetAt);
  setState('player.pausedAt', positionSeconds);
}

function toRemoteShareMessage(descriptor: RemoteFileSharePayload, preload = false): AnyProtocolMsg {
  return {
    type: MSG.REMOTE_FILE_SHARE,
    ...descriptor,
    delivery: 'r2',
    ...(preload ? { preload: true as const } : {}),
  } as AnyProtocolMsg;
}

function toRemoteFileUnavailableMessage(
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  details: { limited: boolean; reason?: 'too-large' },
): AnyProtocolMsg {
  return {
    type: MSG.REMOTE_FILE_UNAVAILABLE,
    name: file.name,
    queueItemId,
    sessionId,
    ...details,
    delivery: 'r2',
  } as AnyProtocolMsg;
}

function hasR2Targets(sessionId: number): boolean {
  return getR2FileTargets(sessionId).length > 0;
}

/**
 * Whether the host may still hand out this uploaded file. A guest never asks:
 * only the server knows the time its file ends, and it refuses an expired one.
 */
function isDescriptorFresh(descriptor: RemoteFileSharePayload | null): boolean {
  if (!descriptor) return false;
  return descriptor.expiresAt - getRemoteShareServerNow() > EXPIRY_SAFETY_MARGIN_MS;
}

function fileIdentity(file: File): number {
  let id = _fileIds.get(file);
  if (id === undefined) {
    id = _nextFileId++;
    _fileIds.set(file, id);
  }
  return id;
}

function uploadRequestKey(file: File, sessionId: number, queueItemId: QueueItemId): string {
  return JSON.stringify([sessionId, queueItemId, fileIdentity(file)]);
}

function currentRemoteShareRoomId(): string {
  return getState('network.sessionCode') || getState('network.myId') || 'room';
}

function descriptorCacheKey(file: File, roomId: string): string {
  return JSON.stringify([roomId, fileIdentity(file)]);
}

function pruneRemoteDescriptorCache(liveKeys?: ReadonlySet<string>): void {
  clearManagedTimer(REMOTE_DESCRIPTOR_EXPIRY_TIMER);
  for (const [key, descriptor] of _descriptorCache) {
    if (!isDescriptorFresh(descriptor) || (liveKeys && !liveKeys.has(key))) {
      _descriptorCache.delete(key);
    }
  }
  while (_descriptorCache.size > MAX_RETAINED_REMOTE_DESCRIPTORS) {
    const oldestKey = _descriptorCache.keys().next().value;
    if (oldestKey === undefined) break;
    _descriptorCache.delete(oldestKey);
  }
  if (_descriptorCache.size === 0) return;

  const expiresAt = Math.min(...[..._descriptorCache.values()].map((item) => item.expiresAt));
  // A paused room may never request another descriptor. Release expired bearer
  // metadata on its own deadline instead of waiting for that exact File again.
  setManagedTimer(
    REMOTE_DESCRIPTOR_EXPIRY_TIMER,
    () => pruneRemoteDescriptorCache(),
    Math.max(
      1,
      Math.min(2_147_483_647, expiresAt - getRemoteShareServerNow() - EXPIRY_SAFETY_MARGIN_MS),
    ),
  );
}

function pruneRemovedRemoteDescriptors(): void {
  if (_descriptorCache.size === 0) return;
  const liveKeys = new Set<string>();
  const roomId = currentRemoteShareRoomId();
  const rememberFile = (file: File): void => {
    const id = _fileIds.get(file);
    if (id !== undefined) liveKeys.add(JSON.stringify([roomId, id]));
  };
  for (const item of [...getState('playlist.items'), ...getInactivePlaylistItems()]) {
    if (item.file instanceof File) rememberFile(item.file);
  }
  // Operator-provided files may be resident without a File on the queue row.
  // Only a still-live occurrence may keep that resident's descriptor reusable.
  for (const resident of [getState('files.current'), getState('preload.ready')]) {
    if (!resident || !(resident.blob instanceof File)) continue;
    const item = getQueueItemById(resident.queueItemId);
    if (item && (!item.file || item.file === resident.blob)) rememberFile(resident.blob);
  }
  pruneRemoteDescriptorCache(liveKeys);
}

function rememberRemoteDescriptor(key: string, descriptor: RemoteFileSharePayload): void {
  _descriptorCache.delete(key);
  _descriptorCache.set(key, descriptor);
  pruneRemoteDescriptorCache();
}

function withPlaybackContext(
  descriptor: RemoteFileSharePayload,
  sessionId: number,
  queueItemId: QueueItemId,
): RemoteFileSharePayload {
  if (descriptor.sessionId === sessionId && descriptor.queueItemId === queueItemId)
    return descriptor;
  return { ...descriptor, sessionId, queueItemId };
}

function isHostActiveFile(file: File, queueItemId: QueueItemId): boolean {
  if (getState('playlist.currentQueueItemId') !== queueItemId) return false;

  const resident = getState('files.current');
  if (resident?.queueItemId === queueItemId && resident.blob === file) return true;

  // A caller can begin while the selected playlist item is current but before
  // its blob publication becomes observable. Exact File identity on the same
  // queue occurrence is the only safe fallback.
  const item = getQueueItemById(queueItemId);
  return item?.file === file;
}

function findCurrentFileUpload(): UploadEntry | undefined {
  return [..._activeUploads.values()].find(
    ({ abort, file, queueItemId }) => !abort.signal.aborted && isHostActiveFile(file, queueItemId),
  );
}

/**
 * Guests wait for the selected track, so its upload does not share the uplink
 * with a track that the host has left. A skipped track uploads again when it is
 * selected again, and that upload may finish; one whose bytes are all sent takes
 * no uplink and finishes too.
 */
function endUploadsOfLeftTracks(selected: { key: string; sessionId: number }): void {
  for (const [key, entry] of _activeUploads) {
    const { file, queueItemId, sessionId } = entry;
    if (key === selected.key || entry.progress >= 1 || _uploadsEndedForUplink.has(file)) continue;
    const isWanted = isHostActiveFile(file, queueItemId)
      ? sessionId > selected.sessionId
      : entry.preload && isHostPreloadFile(file, queueItemId, sessionId);
    if (isWanted) continue;
    _uploadsEndedForUplink.add(file);
    _activeUploads.delete(key);
    entry.abort.abort();
  }
}

function isHostPreloadFile(file: File, queueItemId: QueueItemId, sessionId: number): boolean {
  const item = getQueueItemById(queueItemId);
  const ready = getState('preload.ready');
  const target = getState('preload.activeTarget');
  return (
    item?.file === file &&
    ready?.blob === file &&
    ready.queueItemId === queueItemId &&
    ready.sessionId === sessionId &&
    target?.queueItemId === queueItemId &&
    target.sessionId === sessionId
  );
}

function showUploadProgress(message: () => string, progress = 0): void {
  showLoader(true, message, REMOTE_UPLOAD_LOADER, { transferPercent: Math.round(progress * 100) });
}

/** The browser reports an upload whose file it cannot read any more as a network fault. */
async function resolveUploadFailure(file: File, error: unknown): Promise<unknown> {
  if (rawRemoteShareError(error) !== 'REMOTE_SHARE_UPLOAD_NETWORK') return error;
  try {
    await file.slice(0, 1).arrayBuffer();
    return error;
  } catch (cause) {
    return new Error('REMOTE_SHARE_SOURCE_UNREADABLE', { cause });
  }
}

function isSourceUnreadableError(error: unknown): boolean {
  return rawRemoteShareError(error) === 'REMOTE_SHARE_SOURCE_UNREADABLE';
}

function isFileTooLargeError(error: unknown): boolean {
  const raw = rawRemoteShareError(error);
  return (
    raw === 'REMOTE_SHARE_FILE_TOO_LARGE' ||
    raw === 'REMOTE_SHARE_DIRECT_UPLOAD_HTTP_413' ||
    raw === 'REMOTE_SHARE_COMPLETE_HTTP_413'
  );
}

/** Say what the host can know about a failed share. The internal code goes to the log only. */
function uploadErrorMessage(error: unknown): string {
  const raw = rawRemoteShareError(error);
  if (isFileTooLargeError(error)) return t('share.remote.too_large');
  if (isSourceUnreadableError(error)) return t('transfer.source_unreadable');
  if (TRANSIENT_UPLOAD_ERROR_RE.test(raw) || OTHER_UPLOAD_NETWORK_ERROR_RE.test(raw)) {
    return t('share.remote.network_error');
  }
  if (isUploadLimitError(error)) return t('share.remote.upload_limited');
  if (
    raw === 'REMOTE_SHARE_COMPLETE_HTTP_429' ||
    raw === 'REMOTE_SHARE_DIRECT_UPLOAD_HTTP_429' ||
    raw === 'REMOTE_SHARE_UPLOAD_ASSERTION_RATE_LIMITED'
  ) {
    return t('share.remote.rate_limited');
  }
  if (isStorageQuotaError(error)) return t('share.remote.quota_reached');
  return t('share.remote.unavailable');
}

/** Say what a guest can know about a file that did not arrive. */
function downloadErrorMessage(error: unknown): string {
  const raw = rawRemoteShareError(error);
  if (DOWNLOAD_NETWORK_ERROR_RE.test(raw)) return t('share.remote.download_network_error');
  // The Worker refuses a download whose time is over before it looks for the file.
  if (raw === 'REMOTE_SHARE_DOWNLOAD_HTTP_401' || raw === 'REMOTE_SHARE_DOWNLOAD_HTTP_404') {
    return t('share.remote.expired');
  }
  return t('transfer.recovery_failed');
}

/** The Worker counts upload sessions per hour. Every other 429 passes within moments. */
function isUploadLimitError(error: unknown): boolean {
  return rawRemoteShareError(error) === 'REMOTE_SHARE_SESSION_HTTP_429';
}

function isStorageQuotaError(error: unknown): boolean {
  const raw = rawRemoteShareError(error);
  return raw === 'REMOTE_SHARE_SESSION_HTTP_409' || raw === 'REMOTE_SHARE_COMPLETE_HTTP_409';
}

function getR2MessageTargets(sessionId: number, targetConn?: DataConnection): DataConnection[] {
  if (targetConn) {
    return targetConn.open && shouldConnectionUseR2(targetConn, sessionId) ? [targetConn] : [];
  }
  return getR2FileTargets(sessionId);
}

function maybeNotifyRemoteUploadFailure(
  error: unknown,
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  targetConn?: DataConnection,
  notifiedTargets = new Set<DataConnection>(),
): void {
  const now = Date.now();
  const targets = getR2MessageTargets(sessionId, targetConn).filter(
    (conn) => !notifiedTargets.has(conn) && !hasRemoteFile(conn, sessionId, queueItemId),
  );
  if (targets.length === 0) return;

  const quotaReached = isStorageQuotaError(error);
  const limited = quotaReached || isUploadLimitError(error);
  const unavailable = toRemoteFileUnavailableMessage(file, sessionId, queueItemId, { limited });
  const isPassing = TRANSIENT_UPLOAD_ERROR_RE.test(rawRemoteShareError(error));
  for (const conn of targets) {
    notifiedTargets.add(conn);
    if (isPassing) _finallyRefusedConns.delete(conn);
    else _finallyRefusedConns.add(conn);
    setR2DeliveryRefused(conn, sessionId, true);
    safeSend(conn, unavailable);
  }

  if (quotaReached) {
    if (now - _lastStorageQuotaMessageAt < 60_000) return;
    _lastStorageQuotaMessageAt = now;
    broadcastSystemMessage('chat.remote_storage_quota_system_message');
    return;
  }
  if (now - _lastUploadFailureMessageAt < 60_000) return;
  _lastUploadFailureMessageAt = now;
  const key = limited
    ? 'chat.remote_upload_limited_system_message'
    : 'chat.remote_upload_failed_system_message';
  for (const conn of targets) {
    sendSystemMessage(conn, key);
  }
}

/**
 * The upload will not come: send the file directly to the guests on this
 * network that need it. Returns them; the others need the failure notice.
 */
function sendDirectlyInstead(
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  targets: readonly DataConnection[],
): DataConnection[] {
  return startLocalDirectFallback(
    file,
    sessionId,
    queueItemId,
    targets.filter((conn) => !hasR2Descriptor(conn, sessionId)),
  );
}

function retireUploadRetryOffer(sessionId?: number): void {
  const offer = _uploadRetryOffer;
  if (!offer || (sessionId !== undefined && offer.sessionId !== sessionId)) return;
  _uploadRetryOffer = null;
  offer.abort.abort();
}

/** Ask the host once per track whether to upload again. False when it was already asked. */
function offerUploadRetry(file: File, sessionId: number, queueItemId: QueueItemId): boolean {
  if (_uploadRetryOffer?.sessionId === sessionId && _uploadRetryOffer.queueItemId === queueItemId) {
    return false;
  }
  retireUploadRetryOffer();
  const offer = {
    file,
    sessionId,
    queueItemId,
    abort: new AbortController(),
    declined: false,
  };
  _uploadRetryOffer = offer;
  const refusedTargets = (): DataConnection[] =>
    getR2FileTargets(sessionId).filter((conn) => isR2DeliveryRefused(conn, sessionId));
  const decline = (): void => {
    if (_uploadRetryOffer !== offer) return;
    offer.declined = true;
    sendDirectlyInstead(file, sessionId, queueItemId, refusedTargets());
  };
  showDialog({
    title: () => t('share.remote.network_error'),
    message: () => t('share.remote.retry_message'),
    buttonText: () => t('common.retry'),
    secondaryText: () => t('common.close'),
    defaultFocus: 'secondary',
    signal: offer.abort.signal,
  })
    .then(async ({ action }) => {
      if (action !== 'ok') return decline();
      if (_uploadRetryOffer !== offer) return;
      _uploadRetryOffer = null;
      // Guests that already play this file did not lose anything and are left alone.
      await Promise.all(
        refusedTargets().map((conn) =>
          shareRemoteFileIfNeeded(file, sessionId, conn, { queueItemId }),
        ),
      );
    })
    .catch((error: unknown) => {
      log.warn('[RemoteShare] Upload retry could not be offered:', error);
      decline();
    });
  return true;
}

/**
 * The size limit gives every try the same answer. Each guest hears it once for
 * a track, and the host sees one notice, however often the track is replayed.
 */
function refuseOversizedRemoteFile(
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  allTargets: readonly DataConnection[],
): void {
  if (!isHostActiveFile(file, queueItemId) || isExternalOwner()) return;
  const direct = sendDirectlyInstead(file, sessionId, queueItemId, allTargets);
  const targets = allTargets.filter((conn) => !direct.includes(conn));
  if (targets.length === 0) return;
  const firstNotice =
    _oversizedNotice?.sessionId !== sessionId || _oversizedNotice.queueItemId !== queueItemId;
  if (firstNotice) _oversizedNotice = { sessionId, queueItemId, told: new Set() };
  const told = _oversizedNotice!.told;
  const unavailable = toRemoteFileUnavailableMessage(file, sessionId, queueItemId, {
    limited: false,
    reason: 'too-large',
  });
  for (const conn of targets) {
    setR2DeliveryRefused(conn, sessionId, true);
    safeSend(conn, unavailable);
    if (told.has(conn)) continue;
    told.add(conn);
    sendSystemMessage(conn, 'chat.remote_file_too_large_system_message');
  }
  if (!firstNotice) return;
  const message = t('share.remote.too_large');
  setState('share.remote', {
    ...getState('share.remote'),
    upload: { status: 'error', progress: 0, objectId: null, expiresAt: null, error: message },
  });
  showToast(t('share.remote.upload_failed', { msg: message }));
}

/** True when a connected guest was told that this track is over the size limit. */
export function isTooLargeForSomeGuest(queueItemId: QueueItemId): boolean {
  return (
    _oversizedNotice?.queueItemId === queueItemId &&
    [..._oversizedNotice.told].some((conn) => conn.open)
  );
}

function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.message === 'REMOTE_SHARE_ABORTED') return true;
  // A user-cancelled capability challenge follows the silent abort path.
  return isCapabilityChallengeCancelled(error);
}

function resetRemoteDownloadState(message: string | null = null): void {
  const remote = getState('share.remote');
  setState('share.remote', {
    ...remote,
    download: {
      status: 'idle',
      progress: 0,
      error: message,
    },
  });
}

/**
 * Release the wait owned by a failed foreground download. A superseded
 * download may settle after its successor has installed a new watchdog, so
 * ownership is the AbortController identity rather than objectId alone.
 */
function releaseOwnedRemoteWaitAfterDownloadFailure(abort: AbortController): boolean {
  if (_activeDownload?.abort !== abort) return false;
  clearManagedTimer(REMOTE_WAIT_TIMER);
  if (getState('playback.lifecycle') === PLAYBACK_STATE.AWAITING_PRELOAD) {
    transition({ type: 'REMOTE_FILE_UNAVAILABLE' });
  }
  return true;
}

function ownsLiveRemoteWait(abort: AbortController): boolean {
  const active = _activeDownload;
  if (!active || active.abort !== abort || abort.signal.aborted) return false;

  const descriptor = active.descriptor;
  const recoveryTarget = getState('playback.pendingRecoveryTarget');
  const waitMeta = getState('preload.activeTarget');
  return (
    getState('playback.lifecycle') === PLAYBACK_STATE.AWAITING_PRELOAD &&
    recoveryTarget?.queueItemId === descriptor.queueItemId &&
    recoveryTarget.name === descriptor.name &&
    Number(waitMeta?.sessionId) === descriptor.sessionId &&
    waitMeta?.objectId === descriptor.objectId
  );
}

function resetRemoteUploadState(message: string | null = null): void {
  const remote = getState('share.remote');
  setState('share.remote', {
    ...remote,
    upload: {
      status: 'idle',
      progress: 0,
      objectId: null,
      expiresAt: null,
      error: message,
    },
  });
}

function claimForegroundUploadUi(
  key: string,
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
): ForegroundUploadUiOwner {
  const owner = { key, file, sessionId, queueItemId };
  _foregroundUploadUiOwner = owner;
  return owner;
}

function ownsForegroundUploadUi(owner: ForegroundUploadUiOwner | null): boolean {
  return owner !== null && _foregroundUploadUiOwner === owner;
}

function clearOwnedForegroundUploadUi(owner: ForegroundUploadUiOwner | null): boolean {
  if (!ownsForegroundUploadUi(owner)) return false;
  _foregroundUploadUiOwner = null;
  resetRemoteUploadState();
  showLoader(false, undefined, REMOTE_UPLOAD_LOADER);
  return true;
}

function isForegroundUploadUiPlaybackOwner(owner: ForegroundUploadUiOwner): boolean {
  if (isExternalOwner() || getState('playlist.currentQueueItemId') !== owner.queueItemId) {
    return false;
  }

  const resident = getState('files.current');
  if (resident?.queueItemId === owner.queueItemId) return resident.blob === owner.file;
  return getQueueItemById(owner.queueItemId)?.file === owner.file;
}

function revokeStaleForegroundUploadUi(): void {
  const offer = _uploadRetryOffer;
  if (offer && (!isHostActiveFile(offer.file, offer.queueItemId) || isExternalOwner())) {
    retireUploadRetryOffer();
  }
  const owner = _foregroundUploadUiOwner;
  if (!owner || isForegroundUploadUiPlaybackOwner(owner)) return;
  clearOwnedForegroundUploadUi(owner);
}

/**
 * Repeat an upload that a passing network or server fault ended. Quota, rate,
 * size, and authority refusals are final. The next track is repeated like the
 * current one, but without a word: nobody waits for it yet, and without its
 * file the guests would sit out the whole upload in silence at the change.
 */
async function uploadRemoteFileWithRetries(
  file: File,
  upload: () => Promise<RemoteFileSharePayload>,
  isStillWanted: () => boolean,
  pause: (retryDelayMs: number) => Promise<void>,
): Promise<RemoteFileSharePayload> {
  for (const retryDelayMs of UPLOAD_RETRY_DELAYS_MS) {
    try {
      return await upload();
    } catch (failure) {
      const error = await resolveUploadFailure(file, failure);
      if (!TRANSIENT_UPLOAD_ERROR_RE.test(rawRemoteShareError(error)) || !isStillWanted()) {
        throw error;
      }
      log.warn('[RemoteShare] Transient upload failure. Retrying:', error);
      await pause(retryDelayMs).catch((cause: unknown) => {
        throw new Error('REMOTE_SHARE_ABORTED', { cause });
      });
      if (!isStillWanted()) throw error;
    }
  }
  return upload();
}

/**
 * Repeat FILE_PREPARE for an upload that goes on. False while its track is not
 * the active one, or while the demo alone may sound.
 */
function announceUpload(entry: UploadEntry, targets: Iterable<DataConnection>): boolean {
  if (entry.preload) return false;
  if (!isHostActiveFile(entry.file, entry.queueItemId) || isExternalOwner()) return false;
  if (getState('demo.active')) return false;
  for (const conn of targets) {
    if (!conn.open || !shouldConnectionUseR2(conn, entry.sessionId)) continue;
    safeSend(conn, filePrepareFrame(entry.file, entry.sessionId, entry.queueItemId, true));
  }
  return true;
}

/**
 * A large file on a slow uplink takes longer than a guest waits. Repeating
 * FILE_PREPARE while the upload moves forward renews that wait, and starts it
 * again for a guest that had given up; a stalled or vanished host sends none,
 * so the wait still ends. Every try starts by reporting no progress, before the
 * server has accepted it, so refused guests hear nothing until bytes move.
 */
function renewGuestWaits(entry: UploadEntry): void {
  const isDue = Date.now() - entry.announcedAt >= REMOTE_WAIT_RENEW_MS;
  const isMoving = entry.progress > 0;
  const targets = [...(isDue ? entry.waitingTargets : entry.refusedTargets)];
  const ready = targets.filter((conn) => isMoving || !entry.refusedTargets.has(conn));
  if (!announceUpload(entry, ready)) return;
  if (isMoving) entry.refusedTargets.clear();
  if (isDue) entry.announcedAt = Date.now();
}

/**
 * A new upload after a refusal starts the wait of the refused guests again at
 * once. After a refusal that was no passing fault the server may refuse this
 * one too, so those guests hear of it when its bytes move.
 */
function resumeRefusedGuestWaits(entry: UploadEntry, refused: readonly DataConnection[]): void {
  const isAnnounced = announceUpload(
    entry,
    refused.filter((conn) => !_finallyRefusedConns.has(conn)),
  );
  for (const conn of refused) {
    if (!isAnnounced || _finallyRefusedConns.has(conn)) entry.refusedTargets.add(conn);
  }
}

function publishForegroundUploadProgress(entry: UploadEntry): void {
  if (!ownsForegroundUploadUi(entry.foregroundUiOwner)) return;
  if (
    !entry.foregroundUiOwner ||
    entry.foregroundUiOwner.file !== entry.file ||
    !isForegroundUploadUiPlaybackOwner(entry.foregroundUiOwner)
  ) {
    clearOwnedForegroundUploadUi(entry.foregroundUiOwner);
    return;
  }
  const remote = getState('share.remote');
  setState('share.remote', {
    ...remote,
    upload: {
      status: 'uploading',
      progress: entry.progress,
      objectId: null,
      expiresAt: null,
      error: null,
    },
  });
  showUploadProgress(() => t('share.remote.uploading'), entry.progress);
}

function publishForegroundUploadDone(
  descriptor: RemoteFileSharePayload,
  owner: ForegroundUploadUiOwner,
): void {
  if (!ownsForegroundUploadUi(owner)) return;
  const remote = getState('share.remote');
  setState('share.remote', {
    ...remote,
    upload: {
      status: 'done',
      progress: 1,
      objectId: descriptor.objectId,
      expiresAt: descriptor.expiresAt,
      error: null,
    },
  });
}

function abortActiveUploadsWithoutTargets(reason: string): void {
  if (getState('network.hostConn')) return;
  if (_activeUploads.size === 0) return;
  let anyAbortedForegroundUpload = false;
  let abortedForegroundUiOwner: ForegroundUploadUiOwner | null = null;

  for (const [key, entry] of _activeUploads) {
    if (hasR2Targets(entry.sessionId)) continue;
    if (!entry.preload) {
      anyAbortedForegroundUpload = true;
      if (ownsForegroundUploadUi(entry.foregroundUiOwner)) {
        abortedForegroundUiOwner = entry.foregroundUiOwner;
      }
    }
    entry.abort.abort();
    _activeUploads.delete(key);
  }

  // Once the exact UI owner is aborted, older UI-silent foreground uploads
  // must not keep its loader alive merely because their cache-warming work
  // survives under a different session/target set.
  clearOwnedForegroundUploadUi(abortedForegroundUiOwner);
  if (_activeUploads.size > 0) return;
  if (!anyAbortedForegroundUpload) resetRemoteUploadState();
  log.info(`[RemoteShare] Active upload cancelled (${reason})`);
}

function abortRemovedQueueUploads(): void {
  const parked = new Set(getInactivePlaylistItems().map((item) => item.queueItemId));
  for (const [key, entry] of _activeUploads) {
    if (getQueueItemById(entry.queueItemId) || parked.has(entry.queueItemId)) continue;
    _activeUploads.delete(key);
    // The transport's abort path performs authenticated R2 cleanup and releases
    // its memory reservation. Navigation among surviving rows keeps warming.
    entry.abort.abort();
    clearOwnedForegroundUploadUi(entry.foregroundUiOwner);
  }
}

export function cancelRemoteShareWait(reason: string): void {
  const hadActiveDownload = !!_activeDownload;

  // A deferred next-track descriptor is subordinate to the foreground wait
  // that kept it queued. Once that wait is explicitly cancelled, allowing its
  // finally block to drain the old descriptor could resurrect a track from a
  // superseded playlist/playback owner.
  const deferred = _deferredPreloadDescriptor;
  const authoritativeCurrentQueueItemId = getState('playlist.currentQueueItemId');
  const preservePromotedSuccessor =
    reason === 'playlist-current-removed' &&
    !!deferred &&
    deferred.queueItemId === authoritativeCurrentQueueItemId &&
    !!getQueueItemById(deferred.queueItemId);
  if (!preservePromotedSuccessor) _deferredPreloadDescriptor = null;

  if (_activeDownload) {
    _activeDownload.abort.abort();
    _activeDownload = null;
  }

  clearManagedTimer(REMOTE_WAIT_TIMER);
  if (hadActiveDownload || getState('playback.lifecycle') === PLAYBACK_STATE.AWAITING_PRELOAD) {
    resetRemoteDownloadState();
    showLoader(false);
  }

  if (hadActiveDownload) {
    log.info(`[RemoteShare] Active remote download cancelled (${reason})`);
  }
  if (preservePromotedSuccessor) scheduleDeferredRemotePreloadDrain();
}

/** Cancel only speculative R2 work; foreground remote playback is untouched. */
export function cancelRemoteFilePreload(reason: string, queueItemId?: QueueItemId): void {
  const active = _activePreloadDownload;
  let cancelledDownload = false;
  const deferred = _deferredPreloadDescriptor;
  const hadDeferred = !!deferred && (!queueItemId || deferred.queueItemId === queueItemId);
  if (hadDeferred) _deferredPreloadDescriptor = null;
  if (active && (!queueItemId || active.descriptor.queueItemId === queueItemId)) {
    active.abort.abort();
    _activePreloadDownload = null;
    clearOwnedRemotePreloadState(active);
    cancelledDownload = true;
  }

  // Host uploads use the same in-flight promise when a preloaded track is
  // promoted. A foreground caller flips entry.preload to false before waiting,
  // so cancellation only aborts uploads that still have speculative ownership.
  let cancelledUploads = 0;
  for (const [key, entry] of _activeUploads) {
    if (!entry.preload || (queueItemId && entry.queueItemId !== queueItemId)) continue;
    entry.abort.abort();
    _activeUploads.delete(key);
    cancelledUploads++;
  }

  if (cancelledDownload || hadDeferred || cancelledUploads > 0) {
    log.debug(
      `[RemoteShare] Background preload cancelled (${reason}; uploads=${cancelledUploads})`,
    );
  }
}

/**
 * Promote an in-flight speculative download as soon as PLAY_PRELOADED arrives.
 * Waiting for the follow-up descriptor would create a small race where the
 * background owner is cleared by the foreground wait before completion.
 */
export function promoteRemotePreloadWait(queueItemId: QueueItemId, name: string): boolean {
  const entry = _activePreloadDownload;
  if (entry) {
    if (
      entry.abort.signal.aborted ||
      entry.descriptor.queueItemId !== queueItemId ||
      (name && entry.descriptor.name !== name) ||
      !getQueueItemById(queueItemId)
    ) {
      return false;
    }

    _activePreloadDownload = null;
    _activeDownload?.abort.abort();
    _activeDownload = entry;
    entry.descriptor = { ...entry.descriptor, preload: undefined };
    adoptRemoteContext(entry.descriptor);
    enterForegroundRemoteDownload(entry, true);
    log.info(`[RemoteShare] PLAY_PRELOADED promoted remote preload (${queueItemId})`);
    return true;
  }

  // The hint may be queued behind the previous current-file GET. Selection
  // transfers priority immediately and consumes that already-authenticated
  // descriptor instead of waiting for a second host message.
  const deferred = _deferredPreloadDescriptor;
  if (
    !deferred ||
    deferred.queueItemId !== queueItemId ||
    (name && deferred.name !== name) ||
    !getQueueItemById(queueItemId)
  ) {
    return false;
  }
  _deferredPreloadDescriptor = null;
  _activeDownload?.abort.abort();
  const promoted: DownloadEntry = {
    objectId: deferred.objectId,
    descriptor: { ...deferred, preload: undefined },
    abort: new AbortController(),
    intent: 'foreground',
    progress: 0,
    downloadStarted: false,
  };
  _activeDownload = promoted;
  adoptRemoteContext(promoted.descriptor);
  enterForegroundRemoteDownload(promoted);
  runRemoteDownload(promoted).catch((error) => {
    log.error('[RemoteShare] Promoted preload download failed', error);
  });
  log.info(`[RemoteShare] PLAY_PRELOADED activated queued remote preload (${queueItemId})`);
  return true;
}

export function shouldWaitForRemoteShare(): boolean {
  return isRemoteShareConfigured();
}

interface ShareRemoteFileOptions {
  /** Stable queue occurrence that owns this upload. */
  queueItemId?: QueueItemId;
  /** Publish as a silent next-track descriptor rather than active playback. */
  preload?: boolean;
  /** The target asked for the file, so it does not have it, whatever it was sent before. */
  requested?: boolean;
}

/**
 * Speculatively upload the exact host preload owner for R2-routed guests.
 * This is deliberately a narrow wrapper so the policy can later be disabled
 * without touching the local P2P preload path.
 */
export async function preloadRemoteFileIfNeeded(
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  targetConn?: DataConnection,
): Promise<void> {
  if (!REMOTE_FILE_PRELOAD_ENABLED) return;
  await shareRemoteFileIfNeeded(file, sessionId, targetConn, { queueItemId, preload: true });
}

/** Whether this guest already holds the file of this session or its descriptor. */
function hasRemoteFile(conn: DataConnection, sessionId: number, queueItemId: QueueItemId): boolean {
  return hasR2Descriptor(conn, sessionId) || isFileHeldByPeer(conn, queueItemId, sessionId);
}

/** Whether repeating a descriptor would cost another upload of the whole file. */
function hasDescriptorOfExpiredObject(
  conn: DataConnection,
  file: File,
  sessionId: number,
): boolean {
  const key = descriptorCacheKey(file, currentRemoteShareRoomId());
  return hasR2Descriptor(conn, sessionId) && !isDescriptorFresh(_descriptorCache.get(key) ?? null);
}

/**
 * Host-side: upload the file in the format supported by every target and publish its descriptor to
 * remote guests. Completed uploads are reused for the same file while fresh,
 * rebasing the wire descriptor to the current queue occurrence and session.
 * In-flight uploads remain scoped to the original playback request so
 * cancellation stays narrow during rapid track switches.
 */
export async function shareRemoteFileIfNeeded(
  file: File,
  sessionId: number | null,
  targetConn?: DataConnection,
  options?: ShareRemoteFileOptions,
): Promise<void> {
  if (getState('network.hostConn')) return;
  // Persistent PRO media already lives in the private room bucket. Every
  // participant downloads that canonical object directly; uploading a second
  // transient copy would waste memory, storage, and uplink.
  if (getState('room.context').kind === 'pro') return;
  if (!isRemoteShareConfigured()) return;
  if (sessionId === null) return;
  if (!targetConn && !hasR2Targets(sessionId)) return;
  if (targetConn && !shouldConnectionUseR2(targetConn, sessionId)) return;

  const isPreload = options?.preload === true;
  if (isPreload && !REMOTE_FILE_PRELOAD_ENABLED) return;

  const currentResident = getState('files.current');
  const queueItemId =
    options?.queueItemId ??
    (currentResident?.blob === file ? currentResident.queueItemId : undefined);
  if (!queueItemId || !getQueueItemById(queueItemId)) return;

  const initialTargets = getR2MessageTargets(sessionId, targetConn);
  if (initialTargets.length === 0) return;
  if (targetConn && options?.requested) {
    setR2DescriptorSent(targetConn, sessionId, false);
    forgetHeldFile(targetConn, queueItemId, sessionId);
  }
  if (targetConn && keepInLocalDirectLine(targetConn, sessionId)) return;
  if (file.size > REMOTE_SHARE_MAX_BYTES) {
    if (!isPreload) refuseOversizedRemoteFile(file, sessionId, queueItemId, initialTargets);
    return;
  }
  const refusedTargets = initialTargets.filter(
    (conn) => isR2DeliveryRefused(conn, sessionId) && !hasRemoteFile(conn, sessionId, queueItemId),
  );
  for (const conn of initialTargets) setR2DeliveryRefused(conn, sessionId, false);
  const roomId = currentRemoteShareRoomId();
  const uploadKey = uploadRequestKey(file, sessionId, queueItemId);
  const cacheKey = descriptorCacheKey(file, roomId);
  let failureNotifiedTargets = new Set<DataConnection>();
  let uploadAbort: AbortController | null = null;
  const foregroundUiOwner =
    !isPreload && isHostActiveFile(file, queueItemId) && !isExternalOwner()
      ? claimForegroundUploadUi(uploadKey, file, sessionId, queueItemId)
      : null;
  let waitedForUpload = false;

  try {
    let descriptor: RemoteFileSharePayload;

    // Fast path: reuse a cached, still-fresh descriptor for this file.
    pruneRemoteDescriptorCache();
    const cached = _descriptorCache.get(cacheKey);
    if (cached && isDescriptorFresh(cached)) {
      descriptor = cached;
      // Recent use wins when a very large live queue reaches the metadata cap.
      _descriptorCache.delete(cacheKey);
      _descriptorCache.set(cacheKey, cached);
    } else {
      if (foregroundUiOwner) endUploadsOfLeftTracks({ key: uploadKey, sessionId });
      const inFlight = _activeUploads.get(uploadKey);
      if (inFlight) {
        failureNotifiedTargets = inFlight.failureNotifiedTargets;
        uploadAbort = inFlight.abort;
        for (const conn of initialTargets) inFlight.waitingTargets.add(conn);
        waitedForUpload = true;
        // Another caller already uploading the same file — share the result.
        // Once active playback joins this promise, speculative cancellation may
        // no longer abort it; completion still serves the current-track owner.
        if (!isPreload && inFlight.preload) {
          inFlight.preload = false;
          inFlight.retryNow?.();
        }
        if (foregroundUiOwner) {
          inFlight.foregroundUiOwner = foregroundUiOwner;
          publishForegroundUploadProgress(inFlight);
        }
        resumeRefusedGuestWaits(inFlight, refusedTargets);
        descriptor = await inFlight.promise;
        if (inFlight.abort.signal.aborted) return;
      } else {
        // The whole uplink first carries the file that the room waits for.
        const currentUpload = isPreload ? findCurrentFileUpload() : undefined;
        if (currentUpload) {
          await currentUpload.promise.catch(() => undefined);
          if (
            currentRemoteShareRoomId() !== roomId ||
            !isHostPreloadFile(file, queueItemId, sessionId)
          ) {
            return;
          }
          return await shareRemoteFileIfNeeded(file, sessionId, targetConn, options);
        }

        const abort = new AbortController();
        uploadAbort = abort;
        let currentProgress = 0;
        let entry: UploadEntry | null = null;
        const promise = uploadRemoteFileWithRetries(
          file,
          () =>
            uploadRemoteFile(file, sessionId, queueItemId, {
              signal: abort.signal,
              // remote-upload has no queue/request owner context. Keep all shared
              // state publication here, where callbacks can be fenced by the
              // exact foreground UI token.
              publishState: false,
              onUploadProgress: (progress) => {
                currentProgress = progress;
                if (!entry) return;
                entry.progress = progress;
                if (!entry.preload) publishForegroundUploadProgress(entry);
                renewGuestWaits(entry);
              },
            }),
          () =>
            !!entry &&
            currentRemoteShareRoomId() === roomId &&
            hasR2Targets(sessionId) &&
            (entry.preload
              ? isHostPreloadFile(file, queueItemId, sessionId)
              : isHostActiveFile(file, queueItemId) && !isExternalOwner()),
          (retryDelayMs) =>
            Promise.race([
              abortableDelay(retryDelayMs, abort.signal),
              new Promise<void>((resolve) => {
                if (entry) entry.retryNow = resolve;
              }),
            ]),
        );

        entry = {
          key: uploadKey,
          file,
          sessionId,
          queueItemId,
          promise,
          abort,
          preload: isPreload,
          progress: currentProgress,
          foregroundUiOwner,
          failureNotifiedTargets,
          waitingTargets: new Set(initialTargets),
          announcedAt: Date.now(),
          refusedTargets: new Set(),
        };
        _activeUploads.set(uploadKey, entry);
        waitedForUpload = true;
        resumeRefusedGuestWaits(entry, refusedTargets);

        if (foregroundUiOwner && ownsForegroundUploadUi(foregroundUiOwner)) {
          const progressMessage = t('share.remote.uploading');
          showToast(progressMessage, { givesWay: true });
          publishForegroundUploadProgress(entry);
        }

        try {
          descriptor = await promise;
          if (abort.signal.aborted) return;
          rememberRemoteDescriptor(cacheKey, descriptor);
          _uploadsEndedForUplink.delete(file);
        } finally {
          if (_activeUploads.get(uploadKey) === entry) _activeUploads.delete(uploadKey);
        }
      }
    }

    // Upload completion may resume long after either a room-wide publish or a
    // targeted late-join/recovery request began. Both paths obey the same
    // queue/file/playback authority: a unicast descriptor for an old track is
    // just as stale as a broadcast descriptor for that track.
    const stillOwned = isPreload
      ? isHostPreloadFile(file, queueItemId, sessionId)
      : isHostActiveFile(file, queueItemId);
    // The demo keeps the room's row selected, but only the demo may sound. A
    // guest asks for the file after it, and the cached descriptor answers.
    const demoOwner = !isPreload && getState('demo.active');
    const externalOwner = !isPreload && isExternalOwner();
    if (foregroundUiOwner && ownsForegroundUploadUi(foregroundUiOwner)) {
      if (stillOwned && !externalOwner && !demoOwner) {
        publishForegroundUploadDone(descriptor, foregroundUiOwner);
        showLoader(false, undefined, REMOTE_UPLOAD_LOADER);
      } else {
        // No successor R2 upload may exist to claim the singleton UI (for
        // example, a switch to YouTube or a local-only file). Retire only this
        // exact stale owner so its loader cannot remain stuck indefinitely.
        clearOwnedForegroundUploadUi(foregroundUiOwner);
      }
    }
    if (!stillOwned) {
      log.debug(
        `[RemoteShare] ${isPreload ? 'Preload' : 'Active'} upload completed for stale track; descriptor not published`,
      );
      return;
    }
    if (demoOwner) {
      log.debug('[RemoteShare] Upload completed during the demo; descriptor not published');
      return;
    }
    // Blob identity can remain current across an external-owner switch.
    // Require file ownership as well so completion cannot publish an inactive
    // file descriptor. Returning to file mode later may reuse the cached result.
    if (externalOwner) {
      log.debug(
        '[RemoteShare] Upload completed but external playback mode owns the room; descriptor not published',
      );
      return;
    }

    if (!targetConn && !hasR2Targets(sessionId)) {
      log.debug(
        '[RemoteShare] Upload completed but no remote targets remain; descriptor not broadcast',
      );
      return;
    }
    if (targetConn && (!targetConn.open || !isPeerConnectionCurrent(targetConn.peer, targetConn))) {
      log.debug(
        '[RemoteShare] Upload completed after target connection was superseded; descriptor not sent',
      );
      return;
    }

    const outboundDescriptor = withPlaybackContext(descriptor, sessionId, queueItemId);
    const msg = toRemoteShareMessage(outboundDescriptor, isPreload);
    // Whoever still waits for its turn to get the file directly takes this upload instead.
    const targets = new Set([
      ...getR2MessageTargets(sessionId, targetConn),
      ...(isPreload ? [] : endLocalDirectFallback(sessionId)),
    ]);
    if (targets.size === 0) return;
    for (const conn of targets) {
      if (safeSend(conn, msg)) setR2DescriptorSent(conn, sessionId, true);
    }
    if (!getR2FileTargets(sessionId).some((conn) => isR2DeliveryRefused(conn, sessionId))) {
      retireUploadRetryOffer(sessionId);
    }
    log.info(
      `[RemoteShare] Shared whole-object ${isPreload ? 'preload ' : ''}descriptor for ${outboundDescriptor.name}`,
    );
    // A file that was uploaded before is sent at once, so no wait ends here.
    if (waitedForUpload && foregroundUiOwner && ownsForegroundUploadUi(foregroundUiOwner)) {
      showToast(t('share.remote.upload_ready'), { givesWay: true });
    }
  } catch (error) {
    if (isAbortError(error) || uploadAbort?.signal.aborted) {
      log.debug('[RemoteShare] Upload superseded. Abort path is expected');
      return;
    }
    if (isPreload) {
      log.debug('[RemoteShare] Speculative preload upload failed silently:', error);
      return;
    }
    if (
      currentRemoteShareRoomId() !== roomId ||
      !isHostActiveFile(file, queueItemId) ||
      isExternalOwner() ||
      getState('demo.active')
    ) {
      clearOwnedForegroundUploadUi(foregroundUiOwner);
      log.debug('[RemoteShare] Stale foreground upload failed after playback moved on');
      return;
    }
    // The host is asked first where another try may help.
    const mayRetry = TRANSIENT_UPLOAD_ERROR_RE.test(rawRemoteShareError(error));
    if (!mayRetry || (_uploadRetryOffer?.sessionId === sessionId && _uploadRetryOffer.declined)) {
      const targets = getR2MessageTargets(sessionId, targetConn);
      for (const conn of sendDirectlyInstead(file, sessionId, queueItemId, targets)) {
        failureNotifiedTargets.add(conn);
      }
    }
    // Every caller owns its recipients even when a newcomer has claimed the
    // singleton progress UI. Shared upload waiters deduplicate by connection,
    // so a room-wide failure still releases existing guests exactly once.
    maybeNotifyRemoteUploadFailure(
      error,
      file,
      sessionId,
      queueItemId,
      targetConn,
      failureNotifiedTargets,
    );
    if (!ownsForegroundUploadUi(foregroundUiOwner)) return;
    log.warn('[RemoteShare] Upload/share failed:', error);
    // The host has nothing to do while everybody has the file or gets it directly.
    if (![...failureNotifiedTargets].some((conn) => isR2DeliveryRefused(conn, sessionId))) {
      clearOwnedForegroundUploadUi(foregroundUiOwner);
      return;
    }
    showLoader(false, undefined, REMOTE_UPLOAD_LOADER);
    const message = uploadErrorMessage(error);
    setState('share.remote', {
      ...getState('share.remote'),
      upload: {
        status: 'error',
        progress: 0,
        objectId: null,
        expiresAt: null,
        error: message,
      },
    });
    if (mayRetry && offerUploadRetry(file, sessionId, queueItemId)) return;
    if (isSourceUnreadableError(error)) return reportUnreadableFile(queueItemId);
    // Every other message is a sentence that already says what failed.
    showToast(
      isFileTooLargeError(error) ? t('share.remote.upload_failed', { msg: message }) : message,
    );
  }
}

function armRemoteWaitTimeout(
  queueItemId: QueueItemId,
  name: string,
  sessionId: number,
  objectId?: string,
): void {
  clearManagedTimer(REMOTE_WAIT_TIMER);
  setManagedTimer(
    REMOTE_WAIT_TIMER,
    () => {
      const waitMeta = getState('preload.activeTarget');
      const stillOwnsWait =
        waitMeta?.queueItemId === queueItemId &&
        Number(waitMeta.sessionId) === sessionId &&
        (!objectId || waitMeta.objectId === objectId);
      if (!stillOwnsWait) return;

      const ready = getState('preload.ready');
      if (
        ready?.queueItemId === queueItemId &&
        ready.sessionId === sessionId &&
        (!objectId || ready.objectId === objectId)
      ) {
        return;
      }
      log.warn('[RemoteShare] Wait timed out before descriptor/download completed');
      const active = _activeDownload;
      if (
        active &&
        active.descriptor.queueItemId === queueItemId &&
        active.descriptor.sessionId === sessionId &&
        active.descriptor.name === name &&
        (!objectId || active.objectId === objectId)
      ) {
        active.abort.abort();
        if (_activeDownload === active) _activeDownload = null;
      }
      // The timed-out foreground owner was the serialization barrier for any
      // deferred preload. Do not let its eventual promise settlement start a
      // descriptor that is no longer attached to live playback authority.
      _deferredPreloadDescriptor = null;
      showToast(t('share.remote.timeout'));
      showLoader(false);
      setState('share.remote', {
        ...getState('share.remote'),
        download: {
          status: 'error',
          progress: 0,
          error: t('share.remote.timeout'),
        },
      });
      // Release AWAITING_PRELOAD so later host playback can drive recovery.
      if (getState('playback.lifecycle') === PLAYBACK_STATE.AWAITING_PRELOAD) {
        transition({ type: 'REMOTE_FILE_UNAVAILABLE' });
      }
    },
    REMOTE_WAIT_MS,
  );
}

/** True while the host's selected file is one it said it can never share. */
export function isRemoteFileRefused(queueItemId: QueueItemId): boolean {
  return _refusedRemoteFile?.queueItemId === queueItemId;
}

export function prepareRemoteShareWait(
  queueItemId: QueueItemId,
  name: string,
  sessionId: number,
  objectId?: string,
): void {
  // PLAY_PRELOADED has no session field. A fresh remote guest may establish a
  // qid-only placeholder with 0 until REMOTE_FILE_SHARE supplies the positive
  // authoritative transfer session.
  if (!shouldWaitForRemoteShare() || !Number.isSafeInteger(sessionId) || sessionId < 0) {
    return;
  }
  const indexHint = findQueueItemIndex(queueItemId);
  if (indexHint < 0) return;

  if (_refusedRemoteFile?.queueItemId === queueItemId) {
    if (!objectId && sessionId <= _refusedRemoteFile.sessionId) return;
    _refusedRemoteFile = null;
  }

  // FILE_PREPARE and REMOTE_FILE_SHARE may both establish the same wait.
  // Session is part of transfer ownership even when qid/object bytes match.
  const lifecycle = getState('playback.lifecycle');
  const recoveryTarget = getState('playback.pendingRecoveryTarget');
  const currentWaitMeta = getState('preload.activeTarget');
  const sameWaitBytes =
    lifecycle === PLAYBACK_STATE.AWAITING_PRELOAD &&
    recoveryTarget?.queueItemId === queueItemId &&
    recoveryTarget.name === name &&
    currentWaitMeta?.queueItemId === queueItemId &&
    (!objectId || currentWaitMeta.objectId === objectId);
  const currentWaitSessionId = Number(currentWaitMeta?.sessionId) || 0;

  if (sameWaitBytes && currentWaitSessionId === sessionId) {
    // The host announces a file again while its upload moves forward. A running
    // download has its own stall watchdog and must not get this deadline back.
    if (!_activeDownload) armRemoteWaitTimeout(queueItemId, name, sessionId, objectId);
    log.debug('[RemoteShare] Exact wait owner already established');
    return;
  }

  if (sameWaitBytes && currentWaitSessionId > sessionId) {
    log.debug('[RemoteShare] Ignoring an older wait session for the same bytes');
    return;
  }

  if (sameWaitBytes && currentWaitSessionId < sessionId) {
    const effectiveObjectId = objectId ?? currentWaitMeta.objectId;
    const existingReady = getState('preload.ready');
    const readyHasExactBytes =
      !!effectiveObjectId &&
      existingReady?.queueItemId === queueItemId &&
      existingReady.sessionId === currentWaitSessionId &&
      existingReady.objectId === effectiveObjectId;
    const canRebindReady =
      readyHasExactBytes &&
      rebindResidentStoredFileAdmission({
        queueItemId,
        blob: existingReady.blob,
        filename: name,
        isPreload: true,
        sessionId,
      });
    const reboundMeta = {
      ...currentWaitMeta,
      queueItemId,
      indexHint,
      name,
      sessionId,
      ...(effectiveObjectId ? { objectId: effectiveObjectId } : {}),
    };
    const reboundReady = canRebindReady
      ? {
          ...existingReady,
          queueItemId,
          indexHint,
          name,
          sessionId,
          objectId: effectiveObjectId,
        }
      : null;

    setPendingRecoveryTarget({ queueItemId, indexHint, name });
    selectQueueItemById(queueItemId);
    batchSetState({
      'preload.activeTarget': reboundMeta,
      'preload.ready': reboundReady,
      'preload.nextQueueItemId': queueItemId,
      'transfer.meta': reboundMeta,
    });
    armRemoteWaitTimeout(queueItemId, name, sessionId, effectiveObjectId);
    log.debug('[RemoteShare] Rebound in-flight wait to a newer transfer session');
    return;
  }

  clearStaleRemotePlayback('remote-share-wait', queueItemId);
  setPendingRecoveryTarget({ queueItemId, indexHint, name });
  selectQueueItemById(queueItemId);
  const existingReady = getState('preload.ready');
  const existingPreloadMeta = getState('preload.activeTarget');
  const activePreload = _activePreloadDownload;
  const existingReadyMatches =
    !!existingReady &&
    !!existingPreloadMeta &&
    existingReady.queueItemId === queueItemId &&
    existingPreloadMeta.queueItemId === queueItemId &&
    existingReady.sessionId === sessionId &&
    existingPreloadMeta.sessionId === sessionId &&
    (!objectId ||
      (existingReady.objectId === objectId && existingPreloadMeta.objectId === objectId));
  // FILE_PREPARE intentionally arrives before PLAY_PRELOADED. If the exact
  // speculative GET is still running, preserve its object owner even though
  // preload.ready has not been published yet. Clearing objectId in this tiny
  // window makes completion look stale and throws away an almost-finished GET.
  const existingInFlightPreloadMatches =
    !!activePreload &&
    !activePreload.abort.signal.aborted &&
    !!existingPreloadMeta &&
    activePreload.descriptor.queueItemId === queueItemId &&
    activePreload.descriptor.sessionId === sessionId &&
    existingPreloadMeta.queueItemId === queueItemId &&
    existingPreloadMeta.sessionId === sessionId &&
    existingPreloadMeta.objectId === activePreload.objectId &&
    (!objectId || activePreload.objectId === objectId);
  const existingPreloadMatches = existingReadyMatches || existingInFlightPreloadMatches;
  const waitMeta = existingPreloadMatches
    ? {
        ...existingPreloadMeta,
        name,
        queueItemId,
        indexHint,
        sessionId,
        ...(objectId ? { objectId } : {}),
      }
    : {
        name,
        title: stripRecognizedAudioFileExtension(name),
        queueItemId,
        indexHint,
        size: 0,
        mime: '',
        sessionId,
        ...(objectId ? { objectId } : {}),
      };
  batchSetState({
    'preload.activeTarget': waitMeta,
    'preload.ready': existingReadyMatches ? existingReady : null,
    'preload.nextQueueItemId': queueItemId,
    'transfer.meta': waitMeta,
  });

  const playlist = getState('playlist.items') || [];
  if (playlist[indexHint]) {
    setPlaybackTrackMeta(playlist[indexHint]);
  } else {
    setPlaybackTrackMeta(createFileTrackMeta(name));
  }

  transition({ type: 'FILE_PREPARE', variant: 'preload-waiting', queueItemId, name });
  showLoader(true, () => t('share.remote.waiting'));
  armRemoteWaitTimeout(queueItemId, name, sessionId, objectId);
}

function isCurrentRemoteFileLoaded(descriptor: RemoteFileSharePayload): boolean {
  const current = getState('files.current');
  if (!current) return false;
  return (
    current.queueItemId === descriptor.queueItemId &&
    current.sessionId === descriptor.sessionId &&
    current.blob.size === descriptor.size &&
    // The host uploads the file of a transfer again once its object has expired.
    (current.objectId === descriptor.objectId || isCurrentFileDecodedOrDecoding())
  );
}

function isCurrentFileDecodedOrDecoding(): boolean {
  const lifecycle = getState('playback.lifecycle');
  if (lifecycle === PLAYBACK_STATE.DECODING) return true;
  return (
    !!getCurrentAudioBuffer() &&
    lifecycle !== PLAYBACK_STATE.FAILED &&
    lifecycle !== PLAYBACK_STATE.DOWNLOADING &&
    lifecycle !== PLAYBACK_STATE.AWAITING_PRELOAD
  );
}

function isCurrentRemoteObjectLoaded(descriptor: RemoteFileSharePayload): boolean {
  const current = getState('files.current');
  if (!current) return false;
  return (
    current.queueItemId === descriptor.queueItemId &&
    current.objectId === descriptor.objectId &&
    current.blob.size === descriptor.size
  );
}

function isPreloadedRemoteFile(
  descriptor: RemoteFileSharePayload,
  ready: Readonly<ResidentFile>,
): boolean {
  return (
    ready.blob.size === descriptor.size &&
    ready.queueItemId === descriptor.queueItemId &&
    ready.objectId === descriptor.objectId &&
    ready.sessionId === descriptor.sessionId
  );
}

function sameRemoteDownloadOwner(
  entry: DownloadEntry,
  descriptor: RemoteFileSharePayload,
): boolean {
  return (
    entry.objectId === descriptor.objectId &&
    entry.descriptor.queueItemId === descriptor.queueItemId &&
    entry.descriptor.sessionId === descriptor.sessionId
  );
}

function sameRemoteDescriptorBytes(
  left: RemoteFileSharePayload,
  right: RemoteFileSharePayload,
): boolean {
  if (
    left.roomId !== right.roomId ||
    left.objectId !== right.objectId ||
    left.size !== right.size
  ) {
    return false;
  }
  return left.storedSize === right.storedSize;
}

function reconcileDeferredPreloadForActiveDescriptor(descriptor: RemoteFileSharePayload): void {
  const deferred = _deferredPreloadDescriptor;
  if (!deferred) return;

  // The current descriptor normally has an older SID than its already-issued
  // next-track hint, which must survive. The same object consumes that hint;
  // a same/newer authoritative SID is a direct jump and supersedes it.
  if (
    sameRemoteDescriptorBytes(deferred, descriptor) ||
    descriptor.sessionId >= deferred.sessionId
  ) {
    _deferredPreloadDescriptor = null;
  }
}

function remotePreloadMeta(descriptor: RemoteFileSharePayload) {
  return {
    name: descriptor.name,
    title: stripRecognizedAudioFileExtension(descriptor.name),
    queueItemId: descriptor.queueItemId,
    indexHint: findQueueItemIndex(descriptor.queueItemId),
    size: descriptor.size,
    mime: descriptor.mime,
    sessionId: descriptor.sessionId,
    objectId: descriptor.objectId,
  };
}

function ownsRemotePreloadDownload(entry: DownloadEntry): boolean {
  if (_activePreloadDownload !== entry || entry.abort.signal.aborted) return false;
  if (getState('network.hostConn') !== _observedHostConn) return false;
  if (!getQueueItemById(entry.descriptor.queueItemId)) return false;
  const target = getState('preload.activeTarget');
  return (
    target?.queueItemId === entry.descriptor.queueItemId &&
    target.sessionId === entry.descriptor.sessionId &&
    target.objectId === entry.descriptor.objectId
  );
}

function publishForegroundDownloadProgress(entry: DownloadEntry): void {
  if (entry.intent !== 'foreground' || _activeDownload !== entry) return;
  updateLoader(Math.round(entry.progress * 100));
  const remote = getState('share.remote');
  setState('share.remote', {
    ...remote,
    download: {
      ...remote.download,
      status: 'fetching',
      progress: entry.progress,
      error: null,
    },
  });
}

function enterForegroundRemoteDownload(entry: DownloadEntry, alreadyStarted = false): void {
  entry.intent = 'foreground';
  setState('share.remote', {
    ...getState('share.remote'),
    download: {
      status: 'fetching',
      progress: entry.progress,
      error: null,
    },
  });
  prepareRemoteShareWait(
    entry.descriptor.queueItemId,
    entry.descriptor.name,
    entry.descriptor.sessionId,
    entry.descriptor.objectId,
  );
  showLoader(true, () => t('share.remote.downloading'), undefined, {
    transferPercent: Math.round(entry.progress * 100),
  });
  // The foreground wait timer protects descriptor/admission waiting. A
  // promoted speculative transfer is already making progress and owns its own
  // progress-aware XHR watchdog, so it must not inherit that absolute timer.
  if (alreadyStarted) clearManagedTimer(REMOTE_WAIT_TIMER);
}

function clearOwnedRemotePreloadState(entry: DownloadEntry): void {
  const target = getState('preload.activeTarget');
  const ready = getState('preload.ready');
  if (
    target?.queueItemId !== entry.descriptor.queueItemId ||
    target.sessionId !== entry.descriptor.sessionId ||
    target.objectId !== entry.descriptor.objectId ||
    ready
  ) {
    return;
  }
  batchSetState({
    'preload.activeTarget': null,
    'preload.nextQueueItemId': null,
  });
}

/**
 * Repeat a GET that a passing network or server fault ended. Policy, expiry,
 * rate-limit, and supersession failures are terminal for this descriptor. A
 * stall has already waited out the transport watchdog, so it gets one repeat.
 */
async function downloadRemoteFileWithRetries(
  descriptor: RemoteFileSharePayload,
  onProgress: (progress: number) => void,
  signal: AbortSignal,
): Promise<File> {
  const reading = readUploadedOriginal(descriptor.queueItemId, descriptor.name, descriptor.size);
  const original = reading && (await reading);
  if (original) {
    onProgress(1);
    return new File([original], descriptor.name, {
      type: descriptor.mime || 'application/octet-stream',
    });
  }
  let stalled = false;
  for (let attempt = 0; ; attempt++) {
    try {
      return await downloadRemoteFile(descriptor, onProgress, signal);
    } catch (error) {
      const raw = rawRemoteShareError(error);
      const stall = raw === 'REMOTE_SHARE_DOWNLOAD_STALLED';
      const retryDelayMs = DOWNLOAD_RETRY_DELAYS_MS[attempt];
      if (
        retryDelayMs === undefined ||
        !(stall ? !stalled : /^REMOTE_SHARE_DOWNLOAD_(?:NETWORK|HTTP_5\d\d)$/u.test(raw)) ||
        signal.aborted
      ) {
        throw error;
      }
      log.warn('[RemoteShare] Transient download failure. Retrying:', error);
      if (stall) {
        stalled = true;
        continue;
      }
      await abortableDelay(retryDelayMs, signal).catch((cause: unknown) => {
        throw new Error('REMOTE_SHARE_ABORTED', { cause });
      });
    }
  }
}

async function runRemoteDownload(entry: DownloadEntry): Promise<void> {
  const abort = entry.abort;
  // Object bytes and cryptographic material are immutable even if promotion
  // later rebinds the same object to a newer playback descriptor object.
  const downloadDescriptor = entry.descriptor;
  let transportReservation: RemoteTransportMemoryReservation | null = null;

  try {
    const memoryBudget = resolveDecodeMemoryBudget();
    for (;;) {
      try {
        transportReservation = reserveRemoteTransportMemoryWithinBudget(downloadDescriptor.size, {
          budget: memoryBudget,
          fileName: downloadDescriptor.name,
          retainedPcmBytes:
            memoryBudget.tier === 'ios' ? liveAudioBufferPcmBytes() : currentAudioBufferPcmBytes(),
        });
        break;
      } catch (error) {
        const foreground = entry.intent === 'foreground' && _activeDownload === entry;
        if (
          foreground &&
          isAudioDecodeAdmissionError(error) &&
          error.reason === 'transport-working-set' &&
          !abort.signal.aborted
        ) {
          const reservationChanged = await waitForInFlightMemoryReservationChange(abort.signal);
          if (!reservationChanged) {
            if (abort.signal.aborted || _activeDownload !== entry) return;
            throw error;
          }
          if (!ownsLiveRemoteWait(abort)) return;
          continue;
        }
        if (abort.signal.aborted) return;
        throw error;
      }
    }

    if (entry.intent === 'foreground' && _activeDownload === entry) {
      clearManagedTimer(REMOTE_WAIT_TIMER);
    }

    const onDownloadProgress = (progress: number): void => {
      if (abort.signal.aborted) return;
      entry.progress = progress;
      publishForegroundDownloadProgress(entry);
    };

    entry.downloadStarted = true;
    const file = await downloadRemoteFileWithRetries(
      downloadDescriptor,
      onDownloadProgress,
      abort.signal,
    );

    if (abort.signal.aborted) return;
    const foreground = entry.intent === 'foreground' && _activeDownload === entry;
    const preload = entry.intent === 'preload' && ownsRemotePreloadDownload(entry);
    if (!foreground && !preload) return;
    if (foreground && !ownsLiveRemoteWait(abort)) return;

    const publishDescriptor = entry.descriptor;
    if (!getQueueItemById(publishDescriptor.queueItemId)) return;
    const meta = remotePreloadMeta(publishDescriptor);
    const retainedReservation = transportReservation.handoffToRetainedEncoded(file, file.size);
    adoptExternalStoredFileAdmission({
      queueItemId: publishDescriptor.queueItemId,
      filename: publishDescriptor.name,
      isPreload: true,
      sessionId: publishDescriptor.sessionId,
      blob: file,
      reservation: retainedReservation,
    });

    const ready = { ...meta, blob: file };
    batchSetState({
      'preload.ready': ready,
      'preload.activeTarget': meta,
      'preload.nextQueueItemId': publishDescriptor.queueItemId,
    });

    if (!foreground) {
      log.debug(`[RemoteShare] Background preload ready: ${publishDescriptor.name}`);
      return;
    }

    setState('share.remote', {
      ...getState('share.remote'),
      download: {
        status: 'ready',
        progress: 1,
        error: null,
      },
    });
    clearManagedTimer(REMOTE_WAIT_TIMER);
    transition({ type: 'PRELOAD_FILE_READY', queueItemId: publishDescriptor.queueItemId });
    bus.emit(
      'storage:use-preloaded',
      publishDescriptor.queueItemId,
      publishDescriptor.name,
      publishDescriptor.sessionId,
    );
  } catch (error) {
    const foreground = entry.intent === 'foreground' && _activeDownload === entry;
    if (!foreground) {
      clearOwnedRemotePreloadState(entry);
      if (!isAbortError(error)) {
        log.debug('[RemoteShare] Background preload download skipped:', error);
      }
      return;
    }
    if (!releaseOwnedRemoteWaitAfterDownloadFailure(abort)) return;
    if (isAbortError(error)) return;
    if (isAudioDecodeAdmissionError(error)) {
      sendToHost({ type: MSG.GUEST_DECODE_FAILED, queueItemId: entry.descriptor.queueItemId });
    }
    const message = downloadErrorMessage(error);
    setState('share.remote', {
      ...getState('share.remote'),
      download: { status: 'error', progress: 0, error: message },
    });
    log.warn('[RemoteShare] Download failed:', error);
    showToast(message);
    showLoader(false);
  } finally {
    transportReservation?.release();
    const releasedForeground = _activeDownload === entry;
    if (releasedForeground) _activeDownload = null;
    if (_activePreloadDownload === entry) _activePreloadDownload = null;
    if (releasedForeground) scheduleDeferredRemotePreloadDrain();
  }
}

function deferRemotePreload(descriptor: RemoteFileSharePayload): void {
  const pending = _deferredPreloadDescriptor;
  if (!pending || descriptor.sessionId > pending.sessionId) {
    _deferredPreloadDescriptor = descriptor;
    return;
  }
  if (
    descriptor.sessionId === pending.sessionId &&
    descriptor.queueItemId === pending.queueItemId &&
    descriptor.objectId === pending.objectId
  ) {
    _deferredPreloadDescriptor = descriptor;
  }
}

function liveForegroundRemoteWaitQueueItemId(): QueueItemId | null {
  if (getState('playback.lifecycle') !== PLAYBACK_STATE.AWAITING_PRELOAD) return null;
  const recoveryTarget = getState('playback.pendingRecoveryTarget');
  const waitTarget = getState('preload.activeTarget');
  return recoveryTarget?.queueItemId &&
    recoveryTarget.queueItemId === waitTarget?.queueItemId &&
    !!getQueueItemById(recoveryTarget.queueItemId)
    ? recoveryTarget.queueItemId
    : null;
}

function scheduleDeferredRemotePreloadDrain(): void {
  if (_remotePreloadDrainQueued || !_deferredPreloadDescriptor) return;
  _remotePreloadDrainQueued = true;
  queueMicrotask(() => {
    _remotePreloadDrainQueued = false;
    drainDeferredRemotePreload().catch((error) => {
      log.warn('[RemoteShare] Deferred preload drain failed', error);
    });
  });
}

async function drainDeferredRemotePreload(): Promise<void> {
  if (
    _activeDownload ||
    _activePreloadDownload ||
    liveForegroundRemoteWaitQueueItemId() ||
    !REMOTE_FILE_PRELOAD_ENABLED
  ) {
    return;
  }
  const descriptor = _deferredPreloadDescriptor;
  if (!descriptor) return;

  // A completed foreground GET first lands in the shared preload slot. Let
  // storage atomically move those bytes into files.current before the next
  // speculative target is allowed to claim that slot.
  const ready = getState('preload.ready');
  const currentQueueItemId = getState('playlist.currentQueueItemId');
  const pendingQueueItemId = getState('playback.pendingRecoveryTarget')?.queueItemId;
  if (
    ready &&
    ready.queueItemId !== descriptor.queueItemId &&
    (ready.queueItemId === currentQueueItemId || ready.queueItemId === pendingQueueItemId)
  ) {
    return;
  }
  _deferredPreloadDescriptor = null;

  const expectedRoomId = getState('network.sessionCode') || getState('network.lastJoinCode');
  if (
    !getState('network.hostConn') ||
    !getQueueItemById(descriptor.queueItemId) ||
    (expectedRoomId && descriptor.roomId !== expectedRoomId)
  ) {
    return;
  }
  await handleRemotePreloadShare(descriptor);
}

async function handleRemotePreloadShare(descriptor: RemoteFileSharePayload): Promise<void> {
  if (!REMOTE_FILE_PRELOAD_ENABLED) return;

  // Older/newer mixed clients may still advertise repeat-one with a fresh
  // session id. The immutable object is already resident and replayable, so
  // downloading it into the next-track slot would only duplicate RAM.
  if (isCurrentRemoteObjectLoaded(descriptor)) {
    log.debug('[RemoteShare] Preload object is already the current resident; ignoring duplicate');
    return;
  }

  if (_activeDownload && sameRemoteDownloadOwner(_activeDownload, descriptor)) {
    log.debug('[RemoteShare] Foreground download already owns this preload descriptor');
    return;
  }

  const liveForegroundQueueItemId = liveForegroundRemoteWaitQueueItemId();
  if (liveForegroundQueueItemId === descriptor.queueItemId) {
    // FILE_PREPARE/PLAY_PRELOADED may select the row before the host finishes
    // uploading its speculative object. The late preload descriptor is now the
    // foreground answer; consume it immediately instead of waiting for a
    // redundant non-preload descriptor that may never be sent.
    if (
      _deferredPreloadDescriptor &&
      sameRemoteDescriptorBytes(_deferredPreloadDescriptor, descriptor)
    ) {
      _deferredPreloadDescriptor = null;
    }
    _activeDownload?.abort.abort();
    _activeDownload = null;
    _activePreloadDownload?.abort.abort();
    _activePreloadDownload = null;
    const foregroundDescriptor = { ...descriptor, preload: undefined };
    const entry: DownloadEntry = {
      objectId: descriptor.objectId,
      descriptor: foregroundDescriptor,
      abort: new AbortController(),
      intent: 'foreground',
      progress: 0,
      downloadStarted: false,
    };
    _activeDownload = entry;
    adoptRemoteContext(foregroundDescriptor);
    enterForegroundRemoteDownload(entry);
    await runRemoteDownload(entry);
    return;
  }

  // FILE_PREPARE can establish foreground ownership before its R2 descriptor
  // arrives. That descriptor-less wait is still the strict priority lane: a
  // next-track hint must remain queued instead of overwriting activeTarget and
  // then being discarded when the current descriptor finally appears.
  if (_activeDownload || liveForegroundQueueItemId) {
    deferRemotePreload(descriptor);
    log.debug('[RemoteShare] Preload queued behind the current-file wait/download');
    return;
  }

  const ready = getState('preload.ready');
  if (ready && isPreloadedRemoteFile(descriptor, ready)) return;

  if (_activePreloadDownload) {
    if (sameRemoteDownloadOwner(_activePreloadDownload, descriptor)) return;
    _activePreloadDownload.abort.abort();
  }

  const entry: DownloadEntry = {
    objectId: descriptor.objectId,
    descriptor,
    abort: new AbortController(),
    intent: 'preload',
    progress: 0,
    downloadStarted: false,
  };
  _activePreloadDownload = entry;
  const meta = remotePreloadMeta(descriptor);
  batchSetState({
    'preload.ready': null,
    'preload.activeTarget': meta,
    'preload.nextQueueItemId': descriptor.queueItemId,
  });
  await runRemoteDownload(entry);
}

async function handleRemoteFileShare(
  descriptor: RemoteFileSharePayload,
  conn?: DataConnection,
): Promise<void> {
  if (getState('room.context').kind === 'pro') return;
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;
  if (
    !Number.isSafeInteger(descriptor.sessionId) ||
    descriptor.sessionId <= 0 ||
    !descriptor.queueItemId ||
    !getQueueItemById(descriptor.queueItemId)
  ) {
    return;
  }
  const expectedRoomId = getState('network.sessionCode') || getState('network.lastJoinCode');
  if (expectedRoomId && descriptor.roomId !== expectedRoomId) {
    log.warn('[RemoteShare] Ignoring descriptor issued for a different room');
    return;
  }
  const transferMeta = getState('transfer.meta');
  if (
    transferOwnerSupersedesDescriptor(
      transferMeta?.queueItemId ?? null,
      Number(transferMeta?.sessionId) || 0,
      descriptor,
    )
  ) {
    log.debug('[RemoteShare] Descriptor superseded by a newer transfer owner');
    return;
  }

  if (isTrackFailed(getTrackKeyFromItem(getQueueItemById(descriptor.queueItemId)))) {
    // Speculative bytes have no authority over current playback. A foreground
    // revisit does, but must pass the same adopted-context fence as a download.
    if (descriptor.preload === true || isExternalOwner()) return;
    const last = _lastAdoptedRemoteContext;
    if (
      descriptor.sessionId < getState('transfer.localSessionId') ||
      (last && transferOwnerSupersedesDescriptor(last.queueItemId, last.sessionId, descriptor))
    )
      return;
    adoptRemoteContext(descriptor);
    completeFileRequest(conn, descriptor.queueItemId, descriptor.sessionId);
    bus.emit('player:unavailable-file-selected', descriptor.queueItemId, descriptor.sessionId);
    return;
  }

  recordGuestFileDelivery(descriptor.queueItemId, descriptor.sessionId, 'r2');

  if (descriptor.preload === true) {
    await handleRemotePreloadShare(descriptor);
    return;
  }

  if (isCurrentRemoteFileLoaded(descriptor)) {
    reconcileDeferredPreloadForActiveDescriptor(descriptor);
    log.debug('[RemoteShare] Active descriptor already loaded, ignoring duplicate');
    clearManagedTimer(REMOTE_WAIT_TIMER);
    completeFileRequest(conn, descriptor.queueItemId, descriptor.sessionId);
    return;
  }

  // Fast-path: an active descriptor for a track we already have in the
  // preload slot. Skip the redundant download and promote the existing blob.
  const preReady = getState('preload.ready');
  if (preReady && isPreloadedRemoteFile(descriptor, preReady)) {
    reconcileDeferredPreloadForActiveDescriptor(descriptor);
    log.info(
      `[RemoteShare] Active descriptor matches preloaded blob (${descriptor.queueItemId}); promoting`,
    );

    adoptRemoteContext(descriptor);
    const indexHint = findQueueItemIndex(descriptor.queueItemId);
    const preservedMeta = {
      ...preReady,
      name: descriptor.name,
      title: stripRecognizedAudioFileExtension(descriptor.name),
      queueItemId: descriptor.queueItemId,
      indexHint,
      size: preReady.blob.size,
      mime: preReady.mime || descriptor.mime,
      sessionId: descriptor.sessionId,
      objectId: descriptor.objectId,
    };
    rebindResidentStoredFileAdmission({
      queueItemId: descriptor.queueItemId,
      blob: preReady.blob,
      filename: descriptor.name,
      isPreload: true,
      sessionId: descriptor.sessionId,
    });
    clearStaleRemotePlayback('remote-share-preload-promote', descriptor.queueItemId);
    setPendingRecoveryTarget({
      queueItemId: descriptor.queueItemId,
      indexHint,
      name: descriptor.name,
    });
    selectQueueItemById(descriptor.queueItemId);
    setState('preload.activeTarget', preservedMeta);
    setState('preload.ready', preservedMeta);
    setState('preload.nextQueueItemId', descriptor.queueItemId);
    setState('transfer.meta', preservedMeta);
    const playlist = getState('playlist.items') || [];
    if (playlist[indexHint]) {
      setPlaybackTrackMeta(playlist[indexHint]);
    } else {
      setPlaybackTrackMeta(createFileTrackMeta(descriptor.name));
    }
    clearManagedTimer(REMOTE_WAIT_TIMER);
    transition({
      type: 'FILE_PREPARE',
      variant: 'preload-match',
      queueItemId: descriptor.queueItemId,
      name: descriptor.name,
    });
    completeFileRequest(conn, descriptor.queueItemId, descriptor.sessionId);
    bus.emit(
      'storage:use-preloaded',
      descriptor.queueItemId,
      descriptor.name,
      descriptor.sessionId,
    );
    return;
  }

  // Reject a different queue occurrence from the same or an older session even after the
  // previous download completed. The identical context remains retryable.
  if (_lastAdoptedRemoteContext) {
    const last = _lastAdoptedRemoteContext;
    const incomingSid = Number(descriptor.sessionId);
    const isNewerContext = Number.isFinite(incomingSid) && incomingSid > last.sessionId;
    // Context identity is queueItemId + sessionId, not objectId. Recovery may upload
    // the same track as a new object without advancing the playback context.
    const isSameContextResend =
      descriptor.queueItemId === last.queueItemId && incomingSid === last.sessionId;
    if (!isNewerContext && !isSameContextResend) {
      log.debug(
        `[RemoteShare] Stale descriptor context ignored (${descriptor.queueItemId}, sid ${descriptor.sessionId} ≤ adopted ${last.sessionId})`,
      );
      return;
    }
  }

  reconcileDeferredPreloadForActiveDescriptor(descriptor);

  // The descriptor has survived connection, queue, and adopted-context gates.
  // Only now may it settle a request; stale same-queue descriptors must not
  // clear an unscoped successor before being rejected above.
  completeFileRequest(conn, descriptor.queueItemId, descriptor.sessionId);

  // The same speculative object is already arriving. Transfer ownership from
  // the background lane to foreground playback without aborting the XHR or
  // allocating a second transport reservation.
  if (_activePreloadDownload && sameRemoteDownloadOwner(_activePreloadDownload, descriptor)) {
    const promoted = _activePreloadDownload;
    _activePreloadDownload = null;
    _activeDownload?.abort.abort();
    _activeDownload = promoted;
    promoted.descriptor = descriptor;
    adoptRemoteContext(descriptor);
    enterForegroundRemoteDownload(promoted, true);
    log.info(`[RemoteShare] Promoted in-flight remote preload (${descriptor.queueItemId})`);
    return;
  }

  // An unrelated speculative object must yield to active playback. This is a
  // narrow owner cancellation; a matching owner took the promotion path above.
  if (_activePreloadDownload) {
    _activePreloadDownload.abort.abort();
    _activePreloadDownload = null;
  }

  // Active descriptor: supersede any in-flight active download for a
  // DIFFERENT object (newer track wins). Same-object dedup keeps the
  // in-flight download but must adopt the NEW playback context.
  if (_activeDownload) {
    if (_activeDownload.objectId === descriptor.objectId) {
      // Keep the in-flight bytes and move their publish context only when the
      // session advances. Equal-session targeted responses may name an older
      // queue occurrence and therefore must not re-point the wait.
      const trackedSid = Number(_activeDownload.descriptor.sessionId);
      const incomingSid = Number(descriptor.sessionId);
      const isNewerContext =
        Number.isFinite(incomingSid) && (!Number.isFinite(trackedSid) || incomingSid > trackedSid);
      if (isNewerContext) {
        const active = _activeDownload;
        active.descriptor = descriptor;
        adoptRemoteContext(descriptor);
        prepareRemoteShareWait(
          descriptor.queueItemId,
          descriptor.name,
          descriptor.sessionId,
          descriptor.objectId,
        );
        // Rebinding keeps the existing GET and its progress-aware watchdog.
        // Only descriptor/admission waits still need the absolute room timer.
        if (_activeDownload === active && active.downloadStarted) {
          clearManagedTimer(REMOTE_WAIT_TIMER);
        }
        log.debug('[RemoteShare] Duplicate active descriptor. Download kept, context re-pointed');
      } else {
        log.debug('[RemoteShare] Duplicate active descriptor (same/older context), ignoring');
      }
      return;
    }
    log.info(
      `[RemoteShare] Newer active descriptor (${descriptor.queueItemId}) supersedes in-flight (${_activeDownload.descriptor.queueItemId})`,
    );
    _activeDownload.abort.abort();
  }

  const abort = new AbortController();
  _activeDownload = {
    objectId: descriptor.objectId,
    descriptor,
    abort,
    intent: 'foreground',
    progress: 0,
    downloadStarted: false,
  };
  adoptRemoteContext(descriptor);
  let transportReservation: RemoteTransportMemoryReservation | null = null;

  try {
    setState('share.remote', {
      ...getState('share.remote'),
      download: {
        status: 'fetching',
        progress: 0,
        error: null,
      },
    });

    prepareRemoteShareWait(
      descriptor.queueItemId,
      descriptor.name,
      descriptor.sessionId,
      descriptor.objectId,
    );
    showLoader(true, () => t('share.remote.downloading'), undefined, { transferPercent: 0 });

    // Whole-file XHR allocations happen before decode admission and can overlap
    // the retained source/response bytes. Reject an unsafe transport peak before
    // the browser receives the first stored byte.
    const memoryBudget = resolveDecodeMemoryBudget();
    for (;;) {
      try {
        transportReservation = reserveRemoteTransportMemoryWithinBudget(descriptor.size, {
          budget: memoryBudget,
          fileName: descriptor.name,
          retainedPcmBytes:
            memoryBudget.tier === 'ios' ? liveAudioBufferPcmBytes() : currentAudioBufferPcmBytes(),
        });
        break;
      } catch (error) {
        if (
          isAudioDecodeAdmissionError(error) &&
          error.reason === 'transport-working-set' &&
          _activeDownload?.abort === abort &&
          !abort.signal.aborted
        ) {
          const reservationChanged = await waitForInFlightMemoryReservationChange(abort.signal);
          if (!reservationChanged) {
            if (abort.signal.aborted || _activeDownload?.abort !== abort) return;
            throw error;
          }
          if (!ownsLiveRemoteWait(abort)) return;
          // An older uncancellable native decode or remote transport still
          // owns RAM. Re-admit only after the shared ledger changes, without
          // starting XHR or treating the current track as permanently failed.
          continue;
        }
        if (abort.signal.aborted || _activeDownload?.abort !== abort) return;
        throw error;
      }
    }

    // The room-level timer covers descriptor/admission waiting only. Once RAM
    // is reserved and XHR is about to start, remote-download's progress-aware
    // stall watchdog owns liveness; a healthy slow 200 MiB transfer must not
    // inherit an absolute five-minute cutoff.
    clearManagedTimer(REMOTE_WAIT_TIMER);

    const onDownloadProgress = (progress: number): void => {
      if (abort.signal.aborted) return;
      updateLoader(Math.round(progress * 100));
      const remote = getState('share.remote');
      setState('share.remote', {
        ...remote,
        download: {
          ...remote.download,
          status: 'fetching',
          progress,
        },
      });
    };

    if (_activeDownload?.abort === abort) _activeDownload.downloadStarted = true;
    const file = await downloadRemoteFileWithRetries(descriptor, onDownloadProgress, abort.signal);

    if (abort.signal.aborted) {
      log.debug('[RemoteShare] Active download finished but was superseded; discarding');
      return;
    }

    // Do not create an object URL here; playback consumes the File through the
    // preload/decode path, which owns any URL lifecycle. Publish with the
    // latest context because a same-object descriptor may advance it while the
    // download is running.
    const publishDescriptor =
      _activeDownload?.objectId === descriptor.objectId ? _activeDownload.descriptor : descriptor;

    if (
      _activeDownload?.abort !== abort ||
      abort.signal.aborted ||
      !ownsLiveRemoteWait(abort) ||
      !getQueueItemById(publishDescriptor.queueItemId)
    ) {
      return;
    }

    const indexHint = findQueueItemIndex(publishDescriptor.queueItemId);

    const meta = {
      name: publishDescriptor.name,
      title: stripRecognizedAudioFileExtension(publishDescriptor.name),
      queueItemId: publishDescriptor.queueItemId,
      indexHint,
      size: file.size,
      mime: publishDescriptor.mime,
      sessionId: publishDescriptor.sessionId,
      objectId: publishDescriptor.objectId,
    };

    const retainedReservation = transportReservation.handoffToRetainedEncoded(file, file.size);
    adoptExternalStoredFileAdmission({
      queueItemId: publishDescriptor.queueItemId,
      filename: publishDescriptor.name,
      isPreload: true,
      sessionId: publishDescriptor.sessionId,
      blob: file,
      reservation: retainedReservation,
    });

    const ready = { ...meta, blob: file };
    setState('preload.ready', ready);
    setState('preload.activeTarget', meta);
    setState('preload.nextQueueItemId', publishDescriptor.queueItemId);
    setState('share.remote', {
      ...getState('share.remote'),
      download: {
        status: 'ready',
        progress: 1,
        error: null,
      },
    });

    clearManagedTimer(REMOTE_WAIT_TIMER);
    transition({ type: 'PRELOAD_FILE_READY', queueItemId: publishDescriptor.queueItemId });
    bus.emit(
      'storage:use-preloaded',
      publishDescriptor.queueItemId,
      publishDescriptor.name,
      publishDescriptor.sessionId,
    );
  } catch (error) {
    // Admission can throw synchronously after prepareRemoteShareWait() armed
    // the five-minute watchdog. Later network/download failures own the same
    // cleanup contract, but a stale predecessor must not clear its successor.
    if (!releaseOwnedRemoteWaitAfterDownloadFailure(abort)) {
      log.debug('[RemoteShare] Stale download failure ignored after supersession');
      return;
    }
    if (isAbortError(error)) {
      log.debug('[RemoteShare] Active download superseded. Abort is expected');
      return;
    }
    if (isAudioDecodeAdmissionError(error)) {
      sendToHost({ type: MSG.GUEST_DECODE_FAILED, queueItemId: descriptor.queueItemId });
    }
    const message = downloadErrorMessage(error);
    setState('share.remote', {
      ...getState('share.remote'),
      download: {
        status: 'error',
        progress: 0,
        error: message,
      },
    });
    log.warn('[RemoteShare] Download failed:', error);
    showToast(message);
    showLoader(false);
  } finally {
    transportReservation?.release();
    const releasedForeground = _activeDownload?.abort === abort;
    if (releasedForeground) {
      _activeDownload = null;
      scheduleDeferredRemotePreloadDrain();
    }
  }
}

function handleRemoteFileUnavailable(data: Record<string, unknown>, conn?: DataConnection): void {
  const hostConn = getState('network.hostConn');
  if (!hostConn || conn !== hostConn) return;
  recordGuestFileDelivery(data.queueItemId as QueueItemId, Number(data.sessionId), 'r2');

  const queueItemId = data.queueItemId;
  const sessionId = data.sessionId;
  const name = (data.name as string) || '';
  if (
    typeof queueItemId !== 'string' ||
    !queueItemId ||
    !Number.isSafeInteger(sessionId) ||
    (sessionId as number) <= 0 ||
    !name
  )
    return;
  const safeQueueItemId = queueItemId as QueueItemId;
  const safeSessionId = sessionId as number;

  const pendingTarget = getState('playback.pendingRecoveryTarget');
  const transferMeta = getState('transfer.meta');
  const activeSessionId = Number(transferMeta?.sessionId) || 0;
  const matchesPending = pendingTarget?.queueItemId === safeQueueItemId;
  // PLAY and PLAY_PRELOADED carry no session, so a wait they opened may still hold
  // the previous track's older one. Only an older failure is stale.
  const matchesSession = safeSessionId >= activeSessionId;
  const shouldAct =
    matchesPending &&
    matchesSession &&
    getState('playback.lifecycle') === PLAYBACK_STATE.AWAITING_PRELOAD;
  if (!shouldAct) return;
  if (data.reason === 'too-large') {
    _refusedRemoteFile = { queueItemId: safeQueueItemId, sessionId: safeSessionId };
  }
  completeFileRequest(conn, safeQueueItemId, safeSessionId);

  const activeDownload = _activeDownload;
  if (activeDownload?.descriptor.queueItemId === safeQueueItemId) {
    activeDownload.abort.abort();
    _activeDownload = null;
  }

  const message = t(
    data.reason === 'too-large'
      ? 'chat.remote_file_too_large_system_message'
      : data.limited
        ? 'chat.remote_upload_limited_system_message'
        : 'chat.remote_upload_failed_system_message',
  );
  clearManagedTimer(REMOTE_WAIT_TIMER);
  showLoader(false);
  showToast(message);
  setState('share.remote', {
    ...getState('share.remote'),
    download: {
      status: 'error',
      progress: 0,
      error: message,
    },
  });
  transition({ type: 'REMOTE_FILE_UNAVAILABLE' });
}

function resetRemoteShareAuthorityBoundary(): void {
  _lastAdoptedRemoteContext = null;
  endLocalDirectFallback();
  resetFileDeliveryPolicies();

  for (const entry of _activeUploads.values()) entry.abort.abort();
  _activeUploads.clear();
  _uploadsEndedForUplink = new WeakSet<File>();
  _foregroundUploadUiOwner = null;
  // Release only Remote Share's named foreground holder. Other subsystems may
  // still own the shared loader across the room/host transition.
  showLoader(false, undefined, REMOTE_UPLOAD_LOADER);
  _descriptorCache.clear();
  clearManagedTimer(REMOTE_DESCRIPTOR_EXPIRY_TIMER);
  _fileIds = new WeakMap<File, number>();
  _lastUploadFailureMessageAt = 0;
  _lastStorageQuotaMessageAt = 0;
  _oversizedNotice = null;
  _refusedRemoteFile = null;
  retireUploadRetryOffer();

  _activeDownload?.abort.abort();
  _activeDownload = null;
  _activePreloadDownload?.abort.abort();
  _activePreloadDownload = null;
  _deferredPreloadDescriptor = null;
  _remotePreloadDrainQueued = false;
  clearManagedTimer(REMOTE_WAIT_TIMER);
  setState('share.remote', {
    upload: {
      status: 'idle',
      progress: 0,
      objectId: null,
      expiresAt: null,
      error: null,
    },
    download: {
      status: 'idle',
      progress: 0,
      error: null,
    },
  });
}

export function initRemoteShare(): void {
  registerHandlers({
    [MSG.REMOTE_FILE_SHARE]: handleRemoteFileShare,
    [MSG.REMOTE_FILE_UNAVAILABLE]: handleRemoteFileUnavailable,
  });

  _observedHostConn = getState('network.hostConn');

  // Foreground storage adoption is asynchronous. These transitions retry a
  // deferred R2 preload only after the shared resident slot is released, and
  // also cover a local/P2P current transfer followed by an R2-only next track.
  bus.on('state:preload.ready', scheduleDeferredRemotePreloadDrain);
  bus.on('state:files.current', () => {
    revokeStaleForegroundUploadUi();
    scheduleDeferredRemotePreloadDrain();
  });
  bus.on('state:playlist.currentQueueItemId', revokeStaleForegroundUploadUi);
  bus.on('state:playback.mode', revokeStaleForegroundUploadUi);
  bus.on('state:playback.lifecycle', scheduleDeferredRemotePreloadDrain);
  bus.on('state:playlist.items', () => {
    abortRemovedQueueUploads();
    pruneRemovedRemoteDescriptors();
    const activeQueueItemId = _activePreloadDownload?.descriptor.queueItemId;
    if (activeQueueItemId && !getQueueItemById(activeQueueItemId)) {
      cancelRemoteFilePreload('playlist-item-removed', activeQueueItemId);
    }
    const deferredQueueItemId = _deferredPreloadDescriptor?.queueItemId;
    if (deferredQueueItemId && !getQueueItemById(deferredQueueItemId)) {
      cancelRemoteFilePreload('playlist-item-removed', deferredQueueItemId);
    }
    scheduleDeferredRemotePreloadDrain();
  });

  const warmLateR2Peer = async (peerId: string): Promise<void> => {
    const hostConn = getState('network.hostConn');
    if (hostConn || !isRemoteShareConfigured()) return;

    markLateLocalPeerForR2(peerId);
    const peers = getState('network.connectedPeers') || [];
    const peer = peers.find((item) => item.id === peerId);
    if (!peer?.conn?.open) return;

    const current = getState('files.current');
    const currentBlob = current?.blob;
    let replayedCurrentOwner: { queueItemId: QueueItemId; sessionId: number } | null = null;
    if (
      currentBlob instanceof File &&
      current?.queueItemId &&
      getState('playlist.currentQueueItemId') === current.queueItemId &&
      current.sessionId &&
      shouldConnectionUseR2(peer.conn, current.sessionId)
    ) {
      replayedCurrentOwner = {
        queueItemId: current.queueItemId,
        sessionId: current.sessionId,
      };
      if (!hasDescriptorOfExpiredObject(peer.conn, currentBlob, current.sessionId)) {
        await shareRemoteFileIfNeeded(currentBlob, current.sessionId, peer.conn, {
          queueItemId: current.queueItemId,
        });
      }
    }

    // Give a late R2 participant the same warm next-track resident that a late
    // LAN participant receives through unicastPreload. The completed object is
    // normally cached, so this targets only a small descriptor and one GET.
    if (
      getState('network.hostConn') ||
      !peer.conn.open ||
      !isPeerConnectionCurrent(peer.conn.peer, peer.conn)
    ) {
      return;
    }
    const preload = getState('preload.ready');
    const preloadTarget = getState('preload.activeTarget');
    if (
      REMOTE_FILE_PRELOAD_ENABLED &&
      preload?.blob instanceof File &&
      preload.queueItemId === preloadTarget?.queueItemId &&
      preload.sessionId === preloadTarget.sessionId &&
      (replayedCurrentOwner?.queueItemId !== preload.queueItemId ||
        replayedCurrentOwner.sessionId !== preload.sessionId) &&
      shouldConnectionUseR2(peer.conn, preload.sessionId) &&
      !hasDescriptorOfExpiredObject(peer.conn, preload.blob, preload.sessionId)
    ) {
      await preloadRemoteFileIfNeeded(
        preload.blob,
        preload.sessionId,
        preload.queueItemId,
        peer.conn,
      );
    }
  };
  // peer-joined may precede ICE classification; the later events retry the
  // same idempotent cached descriptors once R2 routing/data eligibility is
  // known, so no late participant misses the one-shot warm hint.
  bus.on('orchestrator:peer-joined', warmLateR2Peer);
  bus.on('orchestrator:peer-data-target-ready', warmLateR2Peer);

  bus.on('orchestrator:peer-evaluated', (peerId: string) => {
    warmLateR2Peer(peerId).catch((error) => {
      log.warn(`[RemoteShare] Failed to warm late R2 peer ${peerId}`, error);
    });
    abortActiveUploadsWithoutTargets('no-r2-targets');
  });

  bus.on('network:peer-disconnected', (peerId: string) => {
    if (getState('network.appRole') !== 'host') return;
    releaseFileDeliveryPeer(peerId);
    abortActiveUploadsWithoutTargets('peer-disconnected');
  });

  bus.on('network:peer-connection-replaced', (peerId: string) => {
    if (getState('network.appRole') !== 'host') return;
    releaseFileDeliveryPeer(peerId);
    abortActiveUploadsWithoutTargets('peer-connection-replaced');
  });

  bus.on('state:network.hostConn', (value) => {
    const hostConn = (value as DataConnection | null) ?? null;
    const previousHostConn = _observedHostConn;
    _observedHostConn = hostConn;
    if (hostConn === previousHostConn) return;
    if (!hostConn && !previousHostConn) return;

    // The exact host connection authenticates every guest-side transfer. A
    // reconnect can replace it without changing the room code, so old route
    // markers and an in-flight R2 download must not survive this boundary.
    resetRemoteShareAuthorityBoundary();
  });

  bus.on('state:network.sessionCode', () => {
    // A new host owns a new sessionId ordering, including truthy-to-truthy
    // session-code changes, so reset the adopted-context gate unconditionally.
    // Room changes are security boundaries even when both codes are truthy.
    // Never carry remote objects, cached descriptors, or download
    // ownership from room A into room B.
    resetRemoteShareAuthorityBoundary();
  });

  log.info('[RemoteShare] Handlers registered');
}
